//! DeepSeek Harness（`dsh`）会话：`<DSH_HOME>/sessions/--<工作目录>--/<会话 id>/` 下的
//! `session.v4.jsonl.zstd`。
//!
//! 每个会话一个只追加的日志：首行是会话头（`type: "session"`，带 id、工作目录、创建时间与
//! 父会话），之后每行一个事件 `{ type, seq, time, data }`。默认用 zstd 压缩，头一行单独一个帧，
//! 之后每批追加一个帧；`compression: none` 时是同名不带 `.zstd` 的纯文本。一个目录里可能留着
//! 历代格式的文件（`session.jsonl`、`session.v3.jsonl.zstd`…），只读版本号最高的一份。
//!
//! 读到的事件：`user/message`（`source.kind` 为 `user` 的是用户输入，其余是注入的上下文）、
//! `assistant/message`（一次模型调用的回复、推理、工具调用与 `usage`）、`tool/result`、
//! `assistant/attempt` 与 `llm/retry-started`（重试前那次调用的用量）、`request/context` 与
//! `request/header`（当前模型与推理档位）、`session/end-seed`（继承来的历史到此为止）。

use crate::codex_parser::nonempty_string;
use crate::models::{
    Agent, ChatMessage, ContentBlock, ConversationDetail, MessageUsage, NormalizedUsage,
    SessionUsage, UsageBreakdown,
};
use crate::parser::{
    self, clip_to, BlockLimit, ConvFileResult, RawPrompt, SubagentInfo, UsageEntry,
    DISPLAY_BLOCK_LIMIT,
};
use crate::state::DeepSeekDataPaths;
use ruzstd::decoding::errors::{FrameDecoderError, ReadFrameHeaderError};
use ruzstd::decoding::{BlockDecodingStrategy, FrameDecoder};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

/// `SessionSummary.source` of every DeepSeek Harness session.
pub const SOURCE: &str = "dsh";
const ZSTD_MAGIC: [u8; 4] = [0x28, 0xB5, 0x2F, 0xFD];
/// User messages typed by a person (`user`) or by the user's own schedule (`schedule`); every
/// other `source.kind` is context the harness injected.
const PROMPT_SOURCES: [&str; 2] = ["user", "schedule"];
/// Tool name shown on a report a sub-agent sent back.
const SUBAGENT_REPORT_TOOL: &str = "subagent";

// ----------------------------- Files -----------------------------

/// Every session log: `sessions/<project dir>/<session dir>/session*.jsonl[.zstd]`, also under
/// each profile's own `profiles/<name>/sessions` when a profile keeps its sessions there.
pub fn collect_files(paths: &DeepSeekDataPaths) -> Vec<PathBuf> {
    let mut roots = vec![paths.sessions.clone()];
    if let Ok(profiles) = fs::read_dir(paths.root.join("profiles")) {
        let mut extra: Vec<PathBuf> = profiles
            .flatten()
            .map(|profile| profile.path().join("sessions"))
            .filter(|path| path.is_dir())
            .collect();
        extra.sort();
        roots.extend(extra);
    }
    let mut files = Vec::new();
    for root in roots {
        let Ok(projects) = fs::read_dir(&root) else {
            continue;
        };
        for project in projects.flatten() {
            let Ok(sessions) = fs::read_dir(project.path()) else {
                continue;
            };
            for session in sessions.flatten() {
                if let Some(log) = session_log(&session.path()) {
                    files.push(log);
                }
            }
        }
    }
    files.sort();
    files
}

/// The log to read in one session directory: the highest format generation, compressed before
/// plain when both exist.
pub fn session_log(directory: &Path) -> Option<PathBuf> {
    let entries = fs::read_dir(directory).ok()?;
    entries
        .flatten()
        .filter(|entry| entry.path().is_file())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            log_generation(&name).map(|rank| (rank, entry.path()))
        })
        .max_by_key(|(rank, _)| *rank)
        .map(|(_, path)| path)
}

/// `session.jsonl` → (0, false), `session.v4.jsonl.zstd` → (4, true); `None` for other names.
fn log_generation(name: &str) -> Option<(u32, bool)> {
    let (stem, compressed) = match name.strip_suffix(".zstd") {
        Some(stem) => (stem, true),
        None => (name, false),
    };
    let rest = stem.strip_prefix("session")?.strip_suffix(".jsonl")?;
    if rest.is_empty() {
        return Some((0, compressed));
    }
    let digits = rest.strip_prefix(".v")?;
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    Some((digits.parse().ok()?, compressed))
}

/// Call `callback` with every line of a log, compressed or not, until it returns `false`. A
/// frame cut short by a write in progress ends the read; the lines before it are kept.
pub fn for_each_line(path: &Path, mut callback: impl FnMut(&str) -> bool) -> std::io::Result<()> {
    let bytes = fs::read(path)?;
    let mut lines = LineSplitter::default();
    if !bytes.starts_with(&ZSTD_MAGIC) {
        lines.push(&bytes, &mut callback);
        lines.finish(&mut callback);
        return Ok(());
    }
    let mut input: &[u8] = &bytes;
    let mut decoder = FrameDecoder::new();
    let mut frame = Vec::new();
    while !input.is_empty() && !lines.stopped {
        match decoder.reset(&mut input) {
            Ok(()) => {}
            Err(FrameDecoderError::ReadFrameHeaderError(ReadFrameHeaderError::SkipFrame {
                length,
                ..
            })) => match input.get(length as usize..) {
                Some(rest) => {
                    input = rest;
                    continue;
                }
                None => break,
            },
            Err(_) => break,
        }
        frame.clear();
        let complete = loop {
            if decoder
                .decode_blocks(&mut input, BlockDecodingStrategy::UptoBytes(1 << 20))
                .is_err()
            {
                break false;
            }
            if decoder.collect_to_writer(&mut frame).is_err() {
                break false;
            }
            if decoder.is_finished() {
                break true;
            }
            if input.is_empty() {
                break false;
            }
        };
        if !complete {
            break;
        }
        lines.push(&frame, &mut callback);
    }
    lines.finish(&mut callback);
    Ok(())
}

/// Splits decoded bytes into lines across frame boundaries.
#[derive(Default)]
struct LineSplitter {
    pending: Vec<u8>,
    stopped: bool,
}

impl LineSplitter {
    fn push(&mut self, bytes: &[u8], callback: &mut impl FnMut(&str) -> bool) {
        let mut rest = bytes;
        while !self.stopped {
            let Some(end) = rest.iter().position(|byte| *byte == b'\n') else {
                self.pending.extend_from_slice(rest);
                return;
            };
            self.pending.extend_from_slice(&rest[..end]);
            rest = &rest[end + 1..];
            self.emit(callback);
        }
    }

    fn finish(&mut self, callback: &mut impl FnMut(&str) -> bool) {
        if !self.stopped && !self.pending.is_empty() {
            self.emit(callback);
        }
    }

    fn emit(&mut self, callback: &mut impl FnMut(&str) -> bool) {
        let line = String::from_utf8_lossy(&self.pending);
        let line = line.trim();
        if !line.is_empty() && !callback(line) {
            self.stopped = true;
        }
        self.pending.clear();
    }
}

// ----------------------------- Records -----------------------------

#[derive(Default)]
struct Header {
    id: Option<String>,
    cwd: Option<String>,
    created_at: Option<i64>,
    parent: Option<String>,
    origin: Option<String>,
    preset: Option<String>,
}

impl Header {
    fn read(value: &Value) -> Self {
        Self {
            id: nonempty_string(value.get("id")),
            cwd: nonempty_string(value.get("cwd")),
            created_at: value.get("createdAt").and_then(time_ms),
            parent: nonempty_string(value.get("parentSession")),
            origin: nonempty_string(value.get("origin")),
            preset: nonempty_string(value.get("agentPreset")),
        }
    }
}

/// Epoch milliseconds; also accepts epoch seconds and ISO-8601 strings.
fn time_ms(value: &Value) -> Option<i64> {
    if let Some(number) = value.as_f64() {
        let number = if number < 1e11 {
            number * 1000.0
        } else {
            number
        };
        return (number > 0.0).then_some(number as i64);
    }
    value.as_str().and_then(parser::iso_to_ms)
}

fn count(value: &Value, keys: &[&str]) -> u64 {
    keys.iter()
        .find_map(|key| value.get(*key))
        .and_then(|value| value.as_u64().or_else(|| value.as_f64().map(|v| v as u64)))
        .unwrap_or(0)
}

/// `TokenUsage` counts are disjoint: `inputTokens` is uncached input only, cache reads and
/// writes are separate, and `reasoningTokens` (when present) is part of `outputTokens`.
fn read_usage(value: &Value) -> Option<NormalizedUsage> {
    if !value.is_object() {
        return None;
    }
    let output = count(value, &["outputTokens", "output_tokens"]);
    let usage = NormalizedUsage {
        uncached_input: count(value, &["inputTokens", "input_tokens"]),
        cache_read: count(value, &["cacheReadTokens", "cache_read_tokens"]),
        cache_creation: count(value, &["cacheWriteTokens", "cache_write_tokens"]),
        cache_creation_1h: 0,
        output,
        reasoning_output: count(value, &["reasoningTokens", "reasoning_tokens"]).min(output),
    };
    (usage.total_tokens_including_cache() > 0).then_some(usage)
}

/// The last usage a failed attempt's stream reported, wherever the record keeps it.
fn attempt_usage(stream: &Value) -> Option<NormalizedUsage> {
    stream.as_array()?.iter().rev().find_map(|record| {
        [
            record.get("usage"),
            record.get("chunk").and_then(|chunk| chunk.get("usage")),
            record.get("data").and_then(|data| data.get("usage")),
        ]
        .into_iter()
        .flatten()
        .find_map(read_usage)
    })
}

/// Text of a message's `content`: a string, or the `text` blocks of an array.
fn content_text(content: Option<&Value>) -> String {
    match content {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(blocks)) => blocks
            .iter()
            .filter(|block| {
                matches!(
                    block.get("type").and_then(Value::as_str),
                    Some("text" | "input_text" | "output_text")
                )
            })
            .filter_map(|block| block.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

fn content_blocks(content: Option<&Value>) -> &[Value] {
    content.and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

/// A tool call's `arguments` are the model's raw JSON string; show them parsed when they parse.
fn tool_arguments(raw: Option<&Value>) -> Value {
    match raw {
        Some(Value::String(text)) => {
            serde_json::from_str(text).unwrap_or(Value::String(text.clone()))
        }
        Some(other) => other.clone(),
        None => Value::Null,
    }
}

// ----------------------------- Parse -----------------------------

/// Usage of one model call, before the inherited history is cut off.
struct Call {
    seq: i64,
    entry: UsageEntry,
}

/// A failed attempt's usage, kept until the step either retries (billed on its own) or ends
/// with its final message (which reports the call instead).
struct Attempt {
    seq: i64,
    timestamp: i64,
    usage: NormalizedUsage,
}

struct Prompt {
    seq: i64,
    prompt: RawPrompt,
}

/// Index-level summary of one session log.
pub fn parse_file(path: &Path) -> Option<ConvFileResult> {
    parse(path, None).map(|(result, _)| result)
}

/// The messages the detail view shows, for full-text search.
pub fn search_messages(path: &Path) -> Vec<ChatMessage> {
    parse(path, Some(DISPLAY_BLOCK_LIMIT))
        .map(|(_, messages)| messages)
        .unwrap_or_default()
}

/// Full conversation for the detail view and export.
pub fn parse_detail_with_limit(path: &Path, block_limit: BlockLimit) -> Option<ConversationDetail> {
    let (result, messages) = parse(path, Some(block_limit))?;
    Some(ConversationDetail {
        agent: Agent::DeepSeek,
        session_id: result.session_id,
        project: result.project.unwrap_or_default(),
        git_branch: None,
        started_at: result.started_at,
        ended_at: result.ended_at,
        cli_version: None,
        source: result.source,
        models: result.models,
        messages,
        usage: SessionUsage::default(),
        usage_breakdown: UsageBreakdown::default(),
        spawn_calls: Vec::new(),
    })
}

/// `detail` is the block limit when the caller wants messages, `None` for the index only.
fn parse(path: &Path, detail: Option<BlockLimit>) -> Option<(ConvFileResult, Vec<ChatMessage>)> {
    let limit = detail.unwrap_or(DISPLAY_BLOCK_LIMIT);
    let mut header: Option<Header> = None;
    let mut messages: Vec<ChatMessage> = Vec::new();
    let mut prompts: Vec<Prompt> = Vec::new();
    let mut calls: Vec<Call> = Vec::new();
    let mut attempts: HashMap<(i64, i64), Attempt> = HashMap::new();
    let mut tool_names: HashMap<String, String> = HashMap::new();
    let mut models: Vec<String> = Vec::new();
    let mut current_model: Option<String> = None;
    let mut current_effort: Option<String> = None;
    let mut inherited_through = i64::MIN;
    let mut message_count = 0usize;
    let mut started_at = i64::MAX;
    let mut ended_at = 0i64;
    let mut line_no = 0i64;

    for_each_line(path, |line| {
        line_no += 1;
        let Ok(value) = serde_json::from_str::<Value>(line) else {
            return true;
        };
        let kind = value.get("type").and_then(Value::as_str).unwrap_or("");
        if kind == "session" {
            if header.is_none() {
                header = Some(Header::read(&value));
            }
            return true;
        }
        if header.is_none() {
            // Not a session log.
            return false;
        }
        let seq = value.get("seq").and_then(Value::as_i64).unwrap_or(line_no);
        let timestamp = value.get("time").and_then(time_ms).unwrap_or(0);
        if timestamp > 0 {
            started_at = started_at.min(timestamp);
            ended_at = ended_at.max(timestamp);
        }
        let null = Value::Null;
        let data = value.get("data").unwrap_or(&null);
        let scope = || {
            (
                data.get("turn").and_then(Value::as_i64).unwrap_or(-1),
                data.get("step").and_then(Value::as_i64).unwrap_or(-1),
            )
        };
        match kind {
            "session/end-seed" => {
                if data.get("inherited").and_then(Value::as_bool) == Some(true) {
                    inherited_through = seq;
                }
            }
            "request/context" => {
                if let Some(model) = nonempty_string(data.get("model")) {
                    current_model = Some(model);
                }
            }
            "request/header" => {
                let config = data.get("header").and_then(|header| header.get("config"));
                if let Some(config) = config {
                    if let Some(model) = nonempty_string(config.get("model")) {
                        current_model = Some(model);
                    }
                    current_effort = nonempty_string(config.get("reasoningEffort"));
                }
            }
            "user/message" => {
                // `data` is the message itself.
                let source = data
                    .get("source")
                    .and_then(|source| source.get("kind"))
                    .and_then(Value::as_str)
                    .unwrap_or("user");
                let uuid = nonempty_string(data.get("id")).unwrap_or_else(|| format!("seq-{seq}"));
                let text = content_text(data.get("content"));
                if PROMPT_SOURCES.contains(&source) {
                    let text = text.trim().to_string();
                    let images = content_blocks(data.get("content"))
                        .iter()
                        .filter(|block| {
                            matches!(
                                block.get("type").and_then(Value::as_str),
                                Some("image" | "file")
                            )
                        })
                        .count();
                    if text.is_empty() && images == 0 {
                        return true;
                    }
                    message_count += 1;
                    if !text.is_empty() {
                        prompts.push(Prompt {
                            seq,
                            prompt: RawPrompt {
                                agent: Agent::DeepSeek,
                                text: text.clone(),
                                project: String::new(),
                                timestamp,
                                session_id: None,
                                git_branch: None,
                                pasted_count: 0,
                                from_history: false,
                            },
                        });
                    }
                    if detail.is_some() {
                        let mut blocks = Vec::new();
                        if !text.is_empty() {
                            blocks.push(block("text", &text, None, limit));
                        }
                        for _ in 0..images {
                            blocks.push(block("image", "[image]", None, limit));
                        }
                        messages.push(message(uuid, "user", timestamp, blocks));
                    }
                } else if source == "subagent-report" && detail.is_some() && !text.trim().is_empty()
                {
                    messages.push(message(
                        uuid,
                        "assistant",
                        timestamp,
                        vec![block(
                            "tool_result",
                            text.trim(),
                            Some(SUBAGENT_REPORT_TOOL.to_string()),
                            limit,
                        )],
                    ));
                }
            }
            "assistant/attempt" => {
                if let Some(usage) = data.get("stream").and_then(attempt_usage) {
                    attempts.insert(
                        scope(),
                        Attempt {
                            seq,
                            timestamp,
                            usage,
                        },
                    );
                }
            }
            "llm/retry-started" => {
                // The attempt before a retry was billed on its own.
                if let Some(attempt) = attempts.remove(&scope()) {
                    let model = current_model.clone().unwrap_or_default();
                    calls.push(Call {
                        seq: attempt.seq,
                        entry: usage_entry(
                            format!("attempt:{}", attempt.seq),
                            model,
                            attempt.timestamp,
                            attempt.usage,
                            current_effort.clone(),
                        ),
                    });
                }
            }
            "assistant/message" => {
                attempts.remove(&scope());
                let assistant = data.get("message").unwrap_or(&null);
                let uuid =
                    nonempty_string(assistant.get("id")).unwrap_or_else(|| format!("seq-{seq}"));
                let model = assistant
                    .get("source")
                    .and_then(|source| nonempty_string(source.get("model")))
                    .or_else(|| current_model.clone())
                    .unwrap_or_default();
                if !model.is_empty() && !models.contains(&model) {
                    models.push(model.clone());
                }
                let mut blocks = Vec::new();
                for content in content_blocks(assistant.get("content")) {
                    match content.get("type").and_then(Value::as_str) {
                        Some("text") => {
                            if let Some(text) = nonempty_string(content.get("text")) {
                                blocks.push(block("text", &text, None, limit));
                            }
                        }
                        Some("reasoning") => {
                            if let Some(text) = nonempty_string(content.get("text")) {
                                blocks.push(block("thinking", &text, None, limit));
                            }
                        }
                        Some("tool-call") => {
                            let name = nonempty_string(content.get("name"))
                                .unwrap_or_else(|| "tool".to_string());
                            if let Some(id) = nonempty_string(content.get("id")) {
                                tool_names.insert(id, name.clone());
                            }
                            blocks.push(ContentBlock {
                                kind: "tool_use".to_string(),
                                text: None,
                                tool_name: Some(name),
                                tool_input: Some(tool_arguments(content.get("arguments"))),
                                truncated: false,
                                persisted_output: None,
                            });
                        }
                        Some("image") => blocks.push(block("image", "[image]", None, limit)),
                        _ => {}
                    }
                }
                let usage = data.get("usage").and_then(read_usage);
                if blocks.is_empty() && usage.is_none() {
                    return true;
                }
                message_count += 1;
                let call = usage.map(|usage| {
                    let entry = usage_entry(
                        uuid.clone(),
                        model.clone(),
                        timestamp,
                        usage,
                        current_effort.clone(),
                    );
                    let message_usage = MessageUsage {
                        call_key: entry.dedup_key.clone(),
                        model: model.clone(),
                        usage,
                        effort: entry.effort.clone(),
                        est_cost_usd: None,
                        attributed: true,
                        estimated: false,
                        approx_price: false,
                    };
                    calls.push(Call { seq, entry });
                    message_usage
                });
                if detail.is_some() {
                    let mut chat = message(uuid, "assistant", timestamp, blocks);
                    chat.usage = call;
                    messages.push(chat);
                }
            }
            "tool/result" if detail.is_some() => {
                let result = data.get("message").unwrap_or(&null);
                let uuid =
                    nonempty_string(result.get("id")).unwrap_or_else(|| format!("seq-{seq}"));
                let call_id = nonempty_string(result.get("toolCallId"))
                    .or_else(|| nonempty_string(data.get("toolCallId")));
                let name = call_id
                    .and_then(|id| tool_names.get(&id).cloned())
                    .or_else(|| Some("tool".to_string()));
                let mut text = content_text(result.get("content"));
                if text.trim().is_empty() {
                    if let Some(reason) = data
                        .get("error")
                        .and_then(|error| nonempty_string(error.get("reason")))
                    {
                        text = reason;
                    }
                }
                messages.push(message(
                    uuid,
                    "assistant",
                    timestamp,
                    vec![block("tool_result", text.trim_end(), name, limit)],
                ));
            }
            _ => {}
        }
        true
    })
    .ok()?;

    let header = header?;
    let session_id = header.id.clone().or_else(|| session_dir_id(path))?;
    // Attempts that never reached a final message (the session stopped mid-step) were billed too.
    let mut leftover: Vec<Attempt> = attempts.into_values().collect();
    leftover.sort_by_key(|attempt| attempt.seq);
    for attempt in leftover {
        calls.push(Call {
            seq: attempt.seq,
            entry: usage_entry(
                format!("attempt:{}", attempt.seq),
                current_model.clone().unwrap_or_default(),
                attempt.timestamp,
                attempt.usage,
                current_effort.clone(),
            ),
        });
    }
    if let Some(created) = header.created_at {
        started_at = started_at.min(created);
        ended_at = ended_at.max(created);
    }
    if started_at == i64::MAX {
        started_at = 0;
    }
    let project = header.cwd.clone();
    let project_text = project.clone().unwrap_or_default();

    // A seeded session (fork, sub-agent with context) starts with a copy of history it inherited:
    // those prompts and calls belong to the session they were copied from.
    calls.sort_by_key(|call| call.seq);
    let usage_entries: Vec<UsageEntry> = calls
        .into_iter()
        .filter(|call| call.seq > inherited_through)
        .map(|call| UsageEntry {
            dedup_key: if call.entry.dedup_key.starts_with("attempt:") {
                format!("{session_id}:{}", call.entry.dedup_key)
            } else {
                call.entry.dedup_key
            },
            project: project_text.clone(),
            ..call.entry
        })
        .collect();
    let user_prompts: Vec<RawPrompt> = prompts
        .into_iter()
        .filter(|prompt| prompt.seq > inherited_through)
        .map(|prompt| RawPrompt {
            project: project_text.clone(),
            session_id: Some(session_id.clone()),
            ..prompt.prompt
        })
        .collect();
    let first_prompt = user_prompts
        .first()
        .map(|prompt| prompt.text.clone())
        .unwrap_or_default();

    // Sub-agents and side sessions roll up into the session that started them.
    let parent_session_id = header
        .parent
        .clone()
        .filter(|parent| *parent != session_id)
        .filter(|_| matches!(header.origin.as_deref(), Some("subagent" | "side")));
    let subagent_info = parent_session_id.as_ref().map(|_| SubagentInfo {
        id: session_id.clone(),
        kind: header.preset.clone().or_else(|| header.origin.clone()),
        ..SubagentInfo::default()
    });
    models.sort();
    let result = ConvFileResult {
        agent: Agent::DeepSeek,
        path: path.to_path_buf(),
        session_id,
        project,
        git_branch: None,
        version: None,
        source: Some(SOURCE.to_string()),
        models,
        is_subagent: parent_session_id.is_some(),
        parent_session_id,
        subagent_info,
        project_hash: None,
        child_session_ids: Vec::new(),
        overhead_sample: None,
        paginated: None,
        started_at,
        ended_at,
        message_count,
        first_prompt,
        user_prompts,
        usage_entries,
    };
    Some((result, messages))
}

/// `<session dir>/session.v4.jsonl.zstd` → the session directory's name, for logs whose header
/// lacks an id.
fn session_dir_id(path: &Path) -> Option<String> {
    path.parent()?
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .filter(|name| !name.is_empty())
}

fn usage_entry(
    dedup_key: String,
    model: String,
    timestamp: i64,
    usage: NormalizedUsage,
    effort: Option<String>,
) -> UsageEntry {
    UsageEntry {
        agent: Agent::DeepSeek,
        dedup_key,
        model,
        timestamp,
        project: String::new(),
        usage,
        effort,
        estimated: false,
        overhead_missing: false,
        cache_miss: false,
        recorded_cost_usd: None,
    }
}

fn message(uuid: String, role: &str, timestamp: i64, blocks: Vec<ContentBlock>) -> ChatMessage {
    ChatMessage {
        agent: Agent::DeepSeek,
        uuid,
        role: role.to_string(),
        timestamp,
        is_sidechain: false,
        blocks,
        usage: None,
    }
}

fn block(kind: &str, text: &str, tool_name: Option<String>, limit: BlockLimit) -> ContentBlock {
    let (text, truncated) = clip_to(text, limit);
    ContentBlock {
        kind: kind.to_string(),
        text: Some(text),
        tool_name,
        tool_input: None,
        truncated,
        persisted_output: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ruzstd::encoding::{compress_to_vec, CompressionLevel};

    #[test]
    fn log_generations_rank_by_version_then_compression() {
        assert_eq!(log_generation("session.jsonl"), Some((0, false)));
        assert_eq!(log_generation("session.jsonl.zstd"), Some((0, true)));
        assert_eq!(log_generation("session.v4.jsonl.zstd"), Some((4, true)));
        assert_eq!(log_generation("session.v12.jsonl"), Some((12, false)));
        assert_eq!(log_generation("session.lock"), None);
        assert_eq!(log_generation("session.vx.jsonl"), None);
        assert_eq!(log_generation("other.jsonl"), None);
    }

    #[test]
    fn frames_decode_in_order_and_a_torn_frame_ends_the_read() {
        let directory = std::env::temp_dir().join(format!(
            "dsh-frames-{}-{}",
            std::process::id(),
            parser::stable_hash(&["frames"])
        ));
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("session.v4.jsonl.zstd");
        let mut bytes = compress_to_vec(&b"{\"a\":1}\n"[..], CompressionLevel::Fastest);
        bytes.extend(compress_to_vec(
            &b"{\"b\":2}\n{\"c\":"[..],
            CompressionLevel::Fastest,
        ));
        bytes.extend(compress_to_vec(&b"3}\n"[..], CompressionLevel::Fastest));
        let torn = compress_to_vec(&b"{\"d\":4}\n"[..], CompressionLevel::Fastest);
        bytes.extend(&torn[..torn.len() - 3]);
        fs::write(&path, &bytes).unwrap();

        let mut lines = Vec::new();
        for_each_line(&path, |line| {
            lines.push(line.to_string());
            true
        })
        .unwrap();
        assert_eq!(lines, vec!["{\"a\":1}", "{\"b\":2}", "{\"c\":3}"]);

        fs::write(&path, b"{\"plain\":true}\n\n{\"x\":1}").unwrap();
        let mut plain = Vec::new();
        for_each_line(&path, |line| {
            plain.push(line.to_string());
            true
        })
        .unwrap();
        assert_eq!(plain, vec!["{\"plain\":true}", "{\"x\":1}"]);
        let _ = fs::remove_dir_all(&directory);
    }

    #[test]
    fn usage_is_disjoint_and_reasoning_stays_inside_output() {
        let usage = read_usage(&serde_json::json!({
            "inputTokens": 120,
            "outputTokens": 80,
            "cacheReadTokens": 900,
            "cacheWriteTokens": 30,
            "reasoningTokens": 50,
            "totalTokens": 1130
        }))
        .unwrap();
        assert_eq!(usage.uncached_input, 120);
        assert_eq!(usage.cache_read, 900);
        assert_eq!(usage.cache_creation, 30);
        assert_eq!(usage.output, 80);
        assert_eq!(usage.reasoning_output, 50);
        assert_eq!(usage.total_tokens_including_cache(), 1130);
        assert!(read_usage(&serde_json::json!({"inputTokens": 0})).is_none());
    }
}
