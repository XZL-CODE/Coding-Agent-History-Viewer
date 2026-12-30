//! Freehand（`freehand`）会话：`<FREEHAND_HOME>/sessions/<会话 id>/`，一个会话一个目录。
//!
//! 读这些文件，全部只读：
//! - `session.json`：工作目录 `cwd`、所选文件夹 `project`（没选时为空）、创建时间 `created`、
//!   标题 `title`、worktree 会话的 `worktree.branch`。
//! - `config.json`：`model` 与 `reasoning_effort`。
//! - `log/journal.jsonl`：对话的完整记录，每行一条 `{ ts, turn, kind, … }`。用到的 `kind`：
//!   `user`、`reasoning`、`model_call`、`assistant`、`tool_call`、`tool_result`、`tool_error`、
//!   `rewind`；其余（`turn_end`、`interrupt`、`compaction`…）不显示。
//! - `log/outputs/<文件>`：每条命令的完整输出，开头是 `$ <命令>`。
//! - `task.md`：无界面运行（`-p`）新会话的任务，它不进 journal。
//! - `.state/meta.json`：写这个会话的 CLI 版本。
//! - `transcript.json`：模型当前的上下文，模型自己可以删改，只在输出文件缺失时用来回退。
//!
//! `/fork` 把原会话的 journal 整份复制进新会话：早于新会话创建时间的记录是继承来的，照常显示，
//! 但其中的 Prompt 不算新会话的，模型调用带着与原会话相同的标识交给索引去重。
//!
//! 不读 `trash/`、`trace/` 与凭据，也不往 Freehand 的目录里写任何东西。

use crate::codex_parser::nonempty_string;
use crate::grok_parser::directory_signature;
use crate::models::{
    Agent, ChatMessage, ContentBlock, ConversationDetail, MessageUsage, NormalizedUsage,
    SessionUsage, UsageBreakdown,
};
use crate::parser::{
    self, clip_to, BlockLimit, ConvFileResult, RawPrompt, UsageEntry, DISPLAY_BLOCK_LIMIT,
};
use crate::state::FreehandDataPaths;
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

/// `SessionSummary.source` of every Freehand session.
pub const SOURCE: &str = "freehand";
const SESSION_FILE: &str = "session.json";
const CONFIG_FILE: &str = "config.json";
const TASK_FILE: &str = "task.md";
const JOURNAL_FILE: &str = "log/journal.jsonl";
const META_FILE: &str = ".state/meta.json";
const TRANSCRIPT_FILE: &str = "transcript.json";
/// The files a session's index entry is read from; a change to any of them reads it again.
const SIGNATURE_FILES: [&str; 5] = [
    SESSION_FILE,
    CONFIG_FILE,
    TASK_FILE,
    JOURNAL_FILE,
    META_FILE,
];
/// The most that is read of one command's output. The display cuts far below it; an export
/// keeps everything up to it.
const OUTPUT_MAX_BYTES: u64 = 64 * 1024 * 1024;
/// Before Freehand 0.1 the model ended a task by calling this tool; its summary is the reply.
const FINISH_TOOL: &str = "finish";
/// Image placeholders shown for one message, whatever count a damaged record claims.
const MAX_IMAGES: u64 = 64;

// ----------------------------- Files -----------------------------

/// One session directory and what the index cache compares to tell whether it changed.
pub struct FreehandFile {
    pub path: PathBuf,
    /// `(latest mtime, total size)` of the files the index reads, standing in for one file's
    /// `(mtime, size)`.
    pub signature: (u64, u64),
}

/// Every directory under `sessions` that has a `session.json` and something a person could
/// have sent: a journal, or a headless run's task. Freehand makes the directory before the
/// first message, so one with neither was never used.
pub fn collect_files(paths: &FreehandDataPaths) -> Vec<FreehandFile> {
    let Ok(entries) = fs::read_dir(&paths.sessions) else {
        return Vec::new();
    };
    let mut files: Vec<FreehandFile> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|directory| directory.join(SESSION_FILE).is_file())
        .filter(|directory| {
            directory.join(JOURNAL_FILE).is_file() || directory.join(TASK_FILE).is_file()
        })
        .map(|directory| FreehandFile {
            signature: directory_signature(&directory, &SIGNATURE_FILES),
            path: directory,
        })
        .collect();
    files.sort_by(|left, right| left.path.cmp(&right.path));
    files
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

// ----------------------------- Values -----------------------------

/// `session.json.created` is local time with a numeric offset, `2026-12-13T09:42:02+0800`.
fn created_ms(text: &str) -> Option<i64> {
    chrono::DateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%z")
        .ok()
        .map(|time| time.timestamp_millis())
        .or_else(|| parser::iso_to_ms(text))
}

/// A journal record's `ts` is seconds since the epoch with a fraction; 0 when it has none.
fn event_ms(event: &Value) -> i64 {
    event
        .get("ts")
        .and_then(Value::as_f64)
        .filter(|seconds| *seconds > 0.0)
        .map_or(0, |seconds| (seconds * 1000.0).round() as i64)
}

fn count(event: &Value, key: &str) -> u64 {
    event
        .get(key)
        .and_then(|value| {
            value
                .as_u64()
                .or_else(|| value.as_f64().map(|number| number.max(0.0) as u64))
        })
        .unwrap_or(0)
}

fn flag(event: &Value, key: &str) -> bool {
    event.get(key).and_then(Value::as_bool) == Some(true)
}

/// A message as the person wrote it: without the `<context>…</context>` block Freehand puts in
/// front of the first one. Only a block at the very start is dropped; the same tags inside
/// pasted text stay.
fn user_text(text: &str) -> &str {
    let text = match text.strip_prefix("<context>") {
        Some(rest) => rest
            .split_once("</context>")
            .map_or("", |(_, written)| written),
        None => text,
    };
    text.trim()
}

/// A `model_call` reports `input_tokens` with cache reads and cache writes included, and
/// `output_tokens` with reasoning included.
fn read_usage(event: &Value) -> Option<NormalizedUsage> {
    let input = count(event, "input_tokens");
    let cache_read = count(event, "cached_tokens").min(input);
    let cache_creation = count(event, "cache_write_tokens").min(input - cache_read);
    let output = count(event, "output_tokens");
    let usage = NormalizedUsage {
        uncached_input: input - cache_read - cache_creation,
        cache_read,
        cache_creation,
        cache_creation_1h: 0,
        output,
        reasoning_output: count(event, "reasoning_tokens").min(output),
    };
    (usage.total_tokens_including_cache() > 0).then_some(usage)
}

/// Identity of one model call. A fork's copy of the journal yields the same key, so the index
/// counts the call once, in the session that made it.
fn call_key(timestamp: i64, event: &Value, model: &str) -> String {
    let request = event
        .get("request")
        .map_or_else(|| "-".to_string(), Value::to_string);
    format!(
        "{timestamp}:{request}:{model}:{}:{}:{}:{}",
        count(event, "input_tokens"),
        count(event, "cached_tokens"),
        count(event, "cache_write_tokens"),
        count(event, "output_tokens"),
    )
}

/// A tool call's `args` are a JSON string; show them parsed when they parse, and as written
/// when they do not (journals from before 0.1 cut long arguments short).
fn tool_arguments(raw: Option<&Value>) -> Value {
    match raw {
        Some(Value::String(text)) => {
            serde_json::from_str(text).unwrap_or(Value::String(text.clone()))
        }
        Some(other) => other.clone(),
        None => Value::Null,
    }
}

/// `[exit 0, 0.5s]` or `[killed (timeout), 30.0s]`, the line Freehand's own export ends a
/// command with.
fn status_tail(event: &Value) -> Option<String> {
    let status = if flag(event, "killed") {
        Some("killed (timeout)".to_string())
    } else {
        event
            .get("exit_code")
            .and_then(Value::as_i64)
            .map(|code| format!("exit {code}"))
    };
    let duration = event
        .get("duration_s")
        .and_then(Value::as_f64)
        .map(|seconds| format!("{seconds:.1}s"));
    let parts: Vec<String> = [status, duration].into_iter().flatten().collect();
    (!parts.is_empty()).then(|| format!("[{}]", parts.join(", ")))
}

// ----------------------------- Command output -----------------------------

/// A single path component that stays inside the directory it is joined to.
fn is_plain_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(':')
}

/// Where a command's output is on this machine. The journal records the absolute path the file
/// had where the session ran; that path is never opened. Its file name is looked up under this
/// session's `log/outputs`. A fork's journal still names the files of the session it was copied
/// from, so a path that names another session is looked up in that session's directory beside
/// this one first.
fn output_file(directory: &Path, recorded: &str) -> Option<PathBuf> {
    let parts: Vec<&str> = recorded
        .split(['/', '\\'])
        .filter(|part| !part.is_empty())
        .collect();
    let name = *parts.last()?;
    if !is_plain_name(name) {
        return None;
    }
    let own_id = directory.file_name()?.to_string_lossy();
    let other_session = match parts.as_slice() {
        [.., owner, "log", "outputs", _] if is_plain_name(owner) && *owner != own_id => {
            directory.parent().map(|sessions| sessions.join(owner))
        }
        _ => None,
    };
    let in_session = |session: &Path| session.join("log").join("outputs").join(name);
    other_session
        .map(|session| in_session(&session))
        .filter(|path| path.is_file())
        .or_else(|| Some(in_session(directory)))
}

/// Bytes to read of an output file: the `$ <command>` line plus one character more than the
/// display keeps, so a longer output is seen to be cut.
fn output_budget(limit: BlockLimit, command: Option<&str>) -> u64 {
    match limit {
        Some(chars) => {
            let command_line = command.map_or(0, str::len) as u64 + 3;
            (chars as u64)
                .saturating_add(1)
                .saturating_mul(4)
                .saturating_add(command_line)
                .min(OUTPUT_MAX_BYTES)
        }
        None => OUTPUT_MAX_BYTES,
    }
}

/// A command's output file without the `$ <command>` line it starts with, and whether the file
/// held more than `max_bytes`.
fn read_output(path: &Path, command: Option<&str>, max_bytes: u64) -> Option<(String, bool)> {
    let file = fs::File::open(path).ok()?;
    let mut bytes = Vec::new();
    file.take(max_bytes.saturating_add(1))
        .read_to_end(&mut bytes)
        .ok()?;
    let cut = bytes.len() as u64 > max_bytes;
    if cut {
        bytes.truncate(max_bytes as usize);
    }
    let text = String::from_utf8_lossy(&bytes);
    let command_line = command.map(|command| format!("$ {command}\n"));
    let body = match command_line
        .as_deref()
        .and_then(|line| text.strip_prefix(line))
    {
        Some(body) => body,
        None if text.starts_with("$ ") => text.split_once('\n').map_or("", |(_, body)| body),
        None => &text,
    };
    Some((body.to_string(), cut))
}

/// A call's arguments in one spelling, whatever key order and spacing its JSON was written in.
fn canonical_json(value: &Value) -> String {
    match value {
        Value::Object(map) => {
            let mut fields: Vec<(&String, &Value)> = map.iter().collect();
            fields.sort_by_key(|(key, _)| *key);
            let body: Vec<String> = fields
                .into_iter()
                .map(|(key, value)| format!("{key:?}:{}", canonical_json(value)))
                .collect();
            format!("{{{}}}", body.join(","))
        }
        Value::Array(items) => {
            let body: Vec<String> = items.iter().map(canonical_json).collect();
            format!("[{}]", body.join(","))
        }
        other => other.to_string(),
    }
}

/// What ties a journal tool call to the same call in `transcript.json`, which has no ids in
/// common with the journal: the tool and its arguments.
fn call_signature(tool: &str, arguments: &Value) -> String {
    let parsed = match arguments {
        Value::String(text) => serde_json::from_str(text).unwrap_or(Value::String(text.clone())),
        other => other.clone(),
    };
    format!("{tool}\n{}", canonical_json(&parsed))
}

/// Text of a transcript item's output: a string, or the `text` parts of a list.
fn transcript_text(value: Option<&Value>) -> String {
    match value {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter_map(|part| part.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// Tool outputs still in `transcript.json`: per call signature, the output of each such call in
/// order (`None` where the transcript no longer has it). Reads the three shapes Freehand's
/// providers write: Responses items, Chat Completions messages and Anthropic content blocks.
fn transcript_outputs(directory: &Path) -> HashMap<String, Vec<Option<String>>> {
    let Some(data) = read_json(&directory.join(TRANSCRIPT_FILE)) else {
        return HashMap::new();
    };
    let items = data.get("items").unwrap_or(&data);
    let mut calls: Vec<(String, String)> = Vec::new();
    let mut outputs: HashMap<String, String> = HashMap::new();
    let null = Value::Null;
    let mut call = |id: Option<&Value>, tool: Option<&Value>, arguments: Option<&Value>| {
        if let (Some(id), Some(tool)) = (nonempty_string(id), nonempty_string(tool)) {
            calls.push((id, call_signature(&tool, arguments.unwrap_or(&null))));
        }
    };
    let mut output = |id: Option<&Value>, content: Option<&Value>| {
        if let Some(id) = nonempty_string(id) {
            outputs.insert(id, transcript_text(content));
        }
    };
    for item in items.as_array().map_or(&[][..], Vec::as_slice) {
        match item.get("type").and_then(Value::as_str) {
            Some("function_call") => {
                call(item.get("call_id"), item.get("name"), item.get("arguments"))
            }
            Some("function_call_output") => output(item.get("call_id"), item.get("output")),
            _ => {}
        }
        if item.get("role").and_then(Value::as_str) == Some("tool") {
            output(item.get("tool_call_id"), item.get("content"));
        }
        let tool_calls = item.get("tool_calls").and_then(Value::as_array);
        for tool_call in tool_calls.map_or(&[][..], Vec::as_slice) {
            let function = tool_call.get("function").unwrap_or(&null);
            call(
                tool_call.get("id"),
                function.get("name"),
                function.get("arguments"),
            );
        }
        let blocks = item.get("content").and_then(Value::as_array);
        for block in blocks.map_or(&[][..], Vec::as_slice) {
            match block.get("type").and_then(Value::as_str) {
                Some("tool_use") => call(block.get("id"), block.get("name"), block.get("input")),
                Some("tool_result") => output(block.get("tool_use_id"), block.get("content")),
                _ => {}
            }
        }
    }
    let mut by_signature: HashMap<String, Vec<Option<String>>> = HashMap::new();
    for (id, signature) in calls {
        by_signature
            .entry(signature)
            .or_default()
            .push(outputs.remove(&id));
    }
    by_signature
}

/// The copy of a command's output the model was shown ends with its own status line; the
/// journal's exit code and duration are shown instead.
fn without_status_line(text: &str) -> &str {
    let is_status = |line: &str| {
        (line.starts_with("[exit ") || line.starts_with("[killed ")) && line.ends_with(']')
    };
    let text = text.trim_end();
    match text.rsplit_once('\n') {
        Some((body, last)) if is_status(last) => body,
        None if is_status(text) => "",
        _ => text,
    }
}

// ----------------------------- Parse -----------------------------

/// What a read keeps.
#[derive(Clone, Copy)]
enum Depth {
    /// Session summary, prompts and usage; messages are built without command output and
    /// only counted.
    Index,
    /// The messages, without command output: search does not look there.
    Messages,
    /// The messages with command output, each block cut at the limit.
    Detail(BlockLimit),
}

/// One displayed message and what the session summary needs to know about it.
struct Row {
    message: ChatMessage,
    /// A message the person sent while the model was idle: what a rewind counts.
    counts_for_rewind: bool,
    /// The message's text when it is a Prompt.
    prompt: Option<String>,
    /// Copied from the session this one was forked from.
    inherited: bool,
}

/// The tool call the next `tool_result` answers.
struct PendingTool {
    name: String,
    command: Option<String>,
    /// The call's signature and how many identical calls came before it, to find its output
    /// in the transcript. Only tracked when command output is read.
    transcript_slot: Option<(String, usize)>,
}

/// The journal read so far.
struct Journal<'a> {
    directory: &'a Path,
    depth: Depth,
    limit: BlockLimit,
    /// When this session was created; journal records from before it were copied by a fork.
    created_ms: Option<i64>,
    config_model: Option<String>,
    effort: Option<String>,
    rows: Vec<Row>,
    /// Reasoning summaries waiting for the model call they belong to.
    reasoning: Vec<String>,
    /// Whether the last row is a reply that later reply text and tool calls still join.
    reply_open: bool,
    pending_tool: Option<PendingTool>,
    calls: Vec<UsageEntry>,
    models: Vec<String>,
    call_counts: HashMap<String, usize>,
    transcript: Option<HashMap<String, Vec<Option<String>>>>,
    /// Whether the person ever sent a message, rewound ones included.
    has_user_input: bool,
    first_ms: i64,
    last_ms: i64,
}

impl<'a> Journal<'a> {
    fn new(directory: &'a Path, depth: Depth, created_ms: Option<i64>, config: &Value) -> Self {
        Self {
            directory,
            depth,
            limit: match depth {
                Depth::Detail(limit) => limit,
                Depth::Index | Depth::Messages => DISPLAY_BLOCK_LIMIT,
            },
            created_ms,
            config_model: nonempty_string(config.get("model")),
            effort: nonempty_string(config.get("reasoning_effort")),
            rows: Vec::new(),
            reasoning: Vec::new(),
            reply_open: false,
            pending_tool: None,
            calls: Vec::new(),
            models: Vec::new(),
            call_counts: HashMap::new(),
            transcript: None,
            has_user_input: false,
            first_ms: i64::MAX,
            last_ms: 0,
        }
    }

    fn is_inherited(&self, timestamp: i64) -> bool {
        self.created_ms
            .is_some_and(|created| timestamp > 0 && timestamp < created)
    }

    fn push(&mut self, uuid: String, role: &str, timestamp: i64, blocks: Vec<ContentBlock>) {
        let inherited = self.is_inherited(timestamp);
        self.rows.push(Row {
            message: message(uuid, role, timestamp, blocks),
            counts_for_rewind: false,
            prompt: None,
            inherited,
        });
    }

    /// The task of a headless run (`freehand -p`): the first user message, which the journal
    /// does not record.
    fn task(&mut self, text: &str) {
        let text = user_text(text);
        if text.is_empty() {
            return;
        }
        self.has_user_input = true;
        let timestamp = self.created_ms.unwrap_or(0);
        let blocks = vec![block("text", text, None, self.limit)];
        self.push("task".to_string(), "user", timestamp, blocks);
        if let Some(row) = self.rows.last_mut() {
            row.prompt = Some(text.to_string());
        }
    }

    fn event(&mut self, line_no: usize, event: &Value) {
        let timestamp = event_ms(event);
        if timestamp > 0 {
            self.first_ms = self.first_ms.min(timestamp);
            self.last_ms = self.last_ms.max(timestamp);
        }
        match event.get("kind").and_then(Value::as_str).unwrap_or("") {
            "user" => self.user(line_no, timestamp, event),
            "reasoning" => {
                if let Some(text) = nonempty_string(event.get("text")) {
                    self.reasoning.push(text);
                }
            }
            "model_call" => self.model_call(line_no, timestamp, event),
            "assistant" => self.assistant(line_no, timestamp, event),
            "tool_call" => self.tool_call(line_no, timestamp, event),
            "tool_result" => self.tool_result(line_no, timestamp, event),
            "tool_error" => self.tool_error(line_no, timestamp, event),
            "rewind" => self.rewind(line_no, timestamp, event),
            _ => {}
        }
    }

    /// The reply that reply text and tool calls are added to, started when the last row is
    /// not one. Reasoning summaries waiting for it go first.
    fn reply(&mut self, line_no: usize, timestamp: i64) -> &mut ChatMessage {
        if !self.reply_open {
            self.push(format!("l{line_no}"), "assistant", timestamp, Vec::new());
            self.reply_open = true;
        }
        let limit = self.limit;
        let thinking: Vec<ContentBlock> = self
            .reasoning
            .drain(..)
            .map(|text| block("thinking", &text, None, limit))
            .collect();
        let last = self.rows.len() - 1;
        let reply = &mut self.rows[last].message;
        reply.blocks.extend(thinking);
        reply
    }

    /// Ends the reply being built. Reasoning that no model call followed (the turn was
    /// interrupted) is still shown, as a reply of its own.
    fn close_reply(&mut self, line_no: usize, timestamp: i64) {
        self.reply_open = false;
        if !self.reasoning.is_empty() {
            self.reply(line_no, timestamp);
            self.reply_open = false;
        }
        self.pending_tool = None;
    }

    fn user(&mut self, line_no: usize, timestamp: i64, event: &Value) {
        self.close_reply(line_no, timestamp);
        let raw = event.get("text").and_then(Value::as_str).unwrap_or("");
        let uuid = format!("l{line_no}");
        if flag(event, "context_only") {
            // Output the person shared without asking for a turn (`!command`): shown as
            // theirs, but neither a Prompt nor a message a rewind counts.
            let shared = raw.trim();
            let blocks = if shared.is_empty() {
                Vec::new()
            } else {
                vec![block("text", shared, None, self.limit)]
            };
            self.push(uuid, "user", timestamp, blocks);
            return;
        }
        self.has_user_input = true;
        let text = user_text(raw);
        let mut blocks = Vec::new();
        if !text.is_empty() {
            blocks.push(block("text", text, None, self.limit));
        }
        for _ in 0..count(event, "images").min(MAX_IMAGES) {
            blocks.push(block("image", "[image]", None, self.limit));
        }
        self.push(uuid, "user", timestamp, blocks);
        if let Some(row) = self.rows.last_mut() {
            // Messages queued (or steered in) while the model worked are real input, but a
            // rewind does not count them.
            row.counts_for_rewind = !flag(event, "queued");
            row.prompt = (!text.is_empty()).then(|| text.to_string());
        }
    }

    fn model_call(&mut self, line_no: usize, timestamp: i64, event: &Value) {
        self.reply_open = false;
        self.pending_tool = None;
        let model = nonempty_string(event.get("model"))
            .or_else(|| nonempty_string(event.get("request_model")))
            .or_else(|| self.config_model.clone())
            .unwrap_or_default();
        if !model.is_empty() && !self.models.contains(&model) {
            self.models.push(model.clone());
        }
        let usage = read_usage(event).map(|usage| {
            let entry = UsageEntry {
                agent: Agent::Freehand,
                dedup_key: call_key(timestamp, event, &model),
                model: model.clone(),
                timestamp,
                project: String::new(),
                usage,
                effort: self.effort.clone(),
                estimated: false,
                overhead_missing: false,
                cache_miss: false,
                recorded_cost_usd: None,
            };
            let shown = MessageUsage {
                call_key: entry.dedup_key.clone(),
                model: model.clone(),
                usage,
                effort: entry.effort.clone(),
                est_cost_usd: None,
                attributed: true,
                estimated: false,
                approx_price: false,
            };
            self.calls.push(entry);
            shown
        });
        self.reply(line_no, timestamp).usage = usage;
    }

    fn assistant(&mut self, line_no: usize, timestamp: i64, event: &Value) {
        let Some(text) = nonempty_string(event.get("text")) else {
            return;
        };
        let text_block = block("text", text.trim(), None, self.limit);
        self.reply(line_no, timestamp).blocks.push(text_block);
    }

    fn tool_call(&mut self, line_no: usize, timestamp: i64, event: &Value) {
        let name = nonempty_string(event.get("tool")).unwrap_or_else(|| "tool".to_string());
        let input = tool_arguments(event.get("args"));
        if name == FINISH_TOOL {
            self.pending_tool = None;
            if let Some(summary) = nonempty_string(input.get("summary")) {
                let text_block = block("text", summary.trim(), None, self.limit);
                self.reply(line_no, timestamp).blocks.push(text_block);
            }
            return;
        }
        let transcript_slot = matches!(self.depth, Depth::Detail(_)).then(|| {
            let signature = call_signature(&name, &input);
            let seen = self.call_counts.entry(signature.clone()).or_insert(0);
            *seen += 1;
            (signature, *seen - 1)
        });
        self.pending_tool = Some(PendingTool {
            name: name.clone(),
            command: nonempty_string(input.get("command")),
            transcript_slot,
        });
        self.reply(line_no, timestamp).blocks.push(ContentBlock {
            kind: "tool_use".to_string(),
            text: None,
            tool_name: Some(name),
            tool_input: Some(input),
            truncated: false,
            persisted_output: None,
        });
    }

    /// The call a result answers: the one before it, when it is for the same tool.
    fn answered_call(&mut self, event: &Value) -> (String, Option<PendingTool>) {
        let pending = self.pending_tool.take();
        match nonempty_string(event.get("tool")) {
            Some(name) => {
                let call = pending.filter(|call| call.name == name);
                (name, call)
            }
            None => match pending {
                Some(call) => (call.name.clone(), Some(call)),
                None => ("tool".to_string(), None),
            },
        }
    }

    fn tool_result(&mut self, line_no: usize, timestamp: i64, event: &Value) {
        let (name, call) = self.answered_call(event);
        let (body, cut) = match self.depth {
            Depth::Detail(limit) => self.command_output(event, call.as_ref(), limit),
            Depth::Index | Depth::Messages => (String::new(), false),
        };
        let (shown, clipped) = clip_to(body.trim_end_matches('\n'), self.limit);
        let text = match status_tail(event) {
            Some(tail) if shown.is_empty() => tail,
            Some(tail) => format!("{shown}\n{tail}"),
            None => shown,
        };
        let result = ContentBlock {
            kind: "tool_result".to_string(),
            text: Some(text),
            tool_name: Some(name),
            tool_input: None,
            truncated: clipped || cut,
            persisted_output: None,
        };
        self.reply_open = false;
        self.push(format!("l{line_no}"), "assistant", timestamp, vec![result]);
    }

    /// The command's full output from its output file; when the file is gone, the copy the
    /// model was shown, if `transcript.json` still has it.
    fn command_output(
        &mut self,
        event: &Value,
        call: Option<&PendingTool>,
        limit: BlockLimit,
    ) -> (String, bool) {
        let command = call.and_then(|call| call.command.as_deref());
        let from_file = event
            .get("output")
            .and_then(Value::as_str)
            .and_then(|recorded| output_file(self.directory, recorded))
            .and_then(|path| read_output(&path, command, output_budget(limit, command)));
        if let Some(output) = from_file {
            return output;
        }
        let Some((signature, position)) = call.and_then(|call| call.transcript_slot.as_ref())
        else {
            return (String::new(), false);
        };
        let directory = self.directory;
        self.transcript
            .get_or_insert_with(|| transcript_outputs(directory))
            .get(signature)
            .and_then(|outputs| outputs.get(*position))
            .and_then(Option::as_deref)
            .map(|text| (without_status_line(text).to_string(), false))
            .unwrap_or_default()
    }

    fn tool_error(&mut self, line_no: usize, timestamp: i64, event: &Value) {
        let (name, _) = self.answered_call(event);
        let Some(error) = nonempty_string(event.get("error")) else {
            return;
        };
        let result = block("tool_result", error.trim(), Some(name), self.limit);
        self.reply_open = false;
        self.push(format!("l{line_no}"), "assistant", timestamp, vec![result]);
    }

    /// `rewind { users: n }` takes back everything from message number `n` on, counting from 0
    /// the messages the person sent while the model was idle. Tokens already spent stay.
    fn rewind(&mut self, line_no: usize, timestamp: i64, event: &Value) {
        self.close_reply(line_no, timestamp);
        let keep = count(event, "users") as usize;
        let first_taken_back = self
            .rows
            .iter()
            .enumerate()
            .filter(|(_, row)| row.counts_for_rewind)
            .map(|(index, _)| index)
            .nth(keep);
        if let Some(index) = first_taken_back {
            self.rows.truncate(index);
        }
    }
}

/// Index-level summary of one session directory.
pub fn parse_file(directory: &Path) -> Option<ConvFileResult> {
    parse(directory, Depth::Index).map(|(result, _)| result)
}

/// The messages the detail view shows, for full-text search.
pub fn search_messages(directory: &Path) -> Vec<ChatMessage> {
    parse(directory, Depth::Messages)
        .map(|(_, messages)| messages)
        .unwrap_or_default()
}

/// Full conversation for the detail view and export.
pub fn parse_detail_with_limit(
    directory: &Path,
    block_limit: BlockLimit,
) -> Option<ConversationDetail> {
    let (result, messages) = parse(directory, Depth::Detail(block_limit))?;
    Some(ConversationDetail {
        agent: Agent::Freehand,
        session_id: result.session_id,
        project: result.project.unwrap_or_default(),
        git_branch: result.git_branch,
        started_at: result.started_at,
        ended_at: result.ended_at,
        cli_version: result.version,
        source: result.source,
        models: result.models,
        messages,
        usage: SessionUsage::default(),
        usage_breakdown: UsageBreakdown::default(),
        spawn_calls: Vec::new(),
    })
}

fn parse(directory: &Path, depth: Depth) -> Option<(ConvFileResult, Vec<ChatMessage>)> {
    if !directory.join(SESSION_FILE).is_file() {
        return None;
    }
    // `freehand --resume` finds a session by its directory name.
    let session_id = directory.file_name()?.to_string_lossy().to_string();
    // Every file but the directory itself may be missing or half written.
    let info = read_json(&directory.join(SESSION_FILE)).unwrap_or(Value::Null);
    let config = read_json(&directory.join(CONFIG_FILE)).unwrap_or(Value::Null);
    let meta = read_json(&directory.join(META_FILE)).unwrap_or(Value::Null);
    let created = info
        .get("created")
        .and_then(Value::as_str)
        .and_then(created_ms);

    let mut journal = Journal::new(directory, depth, created, &config);
    if let Ok(task) = fs::read_to_string(directory.join(TASK_FILE)) {
        journal.task(&task);
    }
    let mut lines = 0usize;
    // A journal that is missing or cut off mid-line still yields what could be read.
    let _ = parser::for_each_jsonl_line(&directory.join(JOURNAL_FILE), |line_no, line| {
        lines = line_no + 1;
        if let Ok(event) = serde_json::from_str::<Value>(line) {
            journal.event(line_no, &event);
        }
    });
    let last_ms = journal.last_ms;
    journal.close_reply(lines, last_ms);

    // A session directory Freehand made that nobody ever typed into.
    if !journal.has_user_input && journal.calls.is_empty() {
        return None;
    }

    // The folder the person selected, else where the session ran.
    let project = nonempty_string(info.get("project")).or_else(|| nonempty_string(info.get("cwd")));
    let project_text = project.clone().unwrap_or_default();
    let git_branch = info
        .get("worktree")
        .and_then(|worktree| nonempty_string(worktree.get("branch")));
    let first_event = (journal.first_ms != i64::MAX).then_some(journal.first_ms);
    let started_at = created.or(first_event).unwrap_or(0);
    let ended_at = journal.last_ms.max(started_at);

    let rows: Vec<Row> = journal
        .rows
        .into_iter()
        .filter(|row| !row.message.blocks.is_empty())
        .collect();
    let user_prompts: Vec<RawPrompt> = rows
        .iter()
        .filter(|row| !row.inherited)
        .filter_map(|row| {
            let text = row.prompt.as_ref()?;
            Some(RawPrompt {
                agent: Agent::Freehand,
                text: text.clone(),
                project: project_text.clone(),
                // The task of a headless run has no record of its own time.
                timestamp: if row.message.timestamp > 0 {
                    row.message.timestamp
                } else {
                    started_at
                },
                session_id: Some(session_id.clone()),
                git_branch: git_branch.clone(),
                pasted_count: 0,
                from_history: false,
            })
        })
        .collect();
    // A fork that was never typed into is named by what it inherited, then by its title.
    let first_prompt = user_prompts
        .first()
        .map(|prompt| prompt.text.clone())
        .or_else(|| rows.iter().find_map(|row| row.prompt.clone()))
        .or_else(|| nonempty_string(info.get("title")))
        .unwrap_or_default();
    let usage_entries: Vec<UsageEntry> = journal
        .calls
        .into_iter()
        .map(|entry| UsageEntry {
            project: project_text.clone(),
            ..entry
        })
        .collect();
    let mut models = journal.models;
    models.sort();

    let result = ConvFileResult {
        agent: Agent::Freehand,
        path: directory.to_path_buf(),
        session_id,
        project,
        git_branch,
        version: nonempty_string(meta.get("version")),
        source: Some(SOURCE.to_string()),
        models,
        is_subagent: false,
        parent_session_id: None,
        subagent_info: None,
        project_hash: None,
        child_session_ids: Vec::new(),
        overhead_sample: None,
        paginated: None,
        started_at,
        ended_at,
        message_count: rows.len(),
        first_prompt,
        user_prompts,
        usage_entries,
    };
    let messages = match depth {
        Depth::Index => Vec::new(),
        Depth::Messages | Depth::Detail(_) => rows.into_iter().map(|row| row.message).collect(),
    };
    Some((result, messages))
}

fn message(uuid: String, role: &str, timestamp: i64, blocks: Vec<ContentBlock>) -> ChatMessage {
    ChatMessage {
        agent: Agent::Freehand,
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
    use serde_json::json;

    #[test]
    fn created_time_reads_the_numeric_offset() {
        // 09:42:02 at +08:00 is 01:42:02 UTC.
        let expected = parser::iso_to_ms("2026-12-13T01:42:02Z");
        assert!(expected.is_some());
        assert_eq!(created_ms("2026-12-13T09:42:02+0800"), expected);
        assert_eq!(created_ms("2026-12-13T09:42:02+08:00"), expected);
        assert_eq!(created_ms("2026-12-12T20:42:02-0500"), expected);
        assert_eq!(created_ms("2026-12-13 09:42"), None);
    }

    #[test]
    fn event_time_is_seconds_with_a_fraction() {
        assert_eq!(
            event_ms(&json!({"ts": 1_797_126_237.757})),
            1_797_126_237_757
        );
        assert_eq!(event_ms(&json!({"ts": 1_797_126_237})), 1_797_126_237_000);
        assert_eq!(event_ms(&json!({"kind": "user"})), 0);
    }

    #[test]
    fn only_a_leading_context_block_is_dropped() {
        assert_eq!(
            user_text("<context>\ncwd: /synthetic\n</context>\n\nFix it"),
            "Fix it"
        );
        assert_eq!(
            user_text("Keep <context>this</context> as typed"),
            "Keep <context>this</context> as typed"
        );
        assert_eq!(
            user_text("<context>a</context>first </context> second"),
            "first </context> second"
        );
        // A context block that never closes leaves nothing the person wrote.
        assert_eq!(user_text("<context>\ncwd: /synthetic"), "");
    }

    #[test]
    fn input_includes_cache_and_output_includes_reasoning() {
        let usage = read_usage(&json!({
            "input_tokens": 1000,
            "cached_tokens": 600,
            "cache_write_tokens": 150,
            "output_tokens": 80,
            "reasoning_tokens": 30,
        }))
        .unwrap();
        assert_eq!(usage.uncached_input, 250);
        assert_eq!(usage.cache_read, 600);
        assert_eq!(usage.cache_creation, 150);
        assert_eq!(usage.output, 80);
        assert_eq!(usage.reasoning_output, 30);
        assert_eq!(usage.total_tokens_including_cache(), 1080);
        // Counts that do not add up never go below zero.
        let odd = read_usage(&json!({"input_tokens": 10, "cached_tokens": 50})).unwrap();
        assert_eq!((odd.uncached_input, odd.cache_read), (0, 10));
        assert!(read_usage(&json!({"input_tokens": 0, "output_tokens": 0})).is_none());
    }

    #[test]
    fn status_tail_follows_the_harness_export() {
        let done = json!({"exit_code": 0, "killed": false, "duration_s": 0.5});
        assert_eq!(status_tail(&done).as_deref(), Some("[exit 0, 0.5s]"));
        let killed = json!({"exit_code": -9, "killed": true, "duration_s": 30});
        assert_eq!(
            status_tail(&killed).as_deref(),
            Some("[killed (timeout), 30.0s]")
        );
        assert_eq!(status_tail(&json!({"tool": "bash"})), None);
    }

    #[test]
    fn output_path_keeps_only_the_file_name_and_a_sibling_session() {
        let root = std::env::temp_dir().join(format!("freehand-paths-{}", std::process::id()));
        let own = root.join("sessions").join("own-session");
        let origin = root.join("sessions").join("origin-session");
        fs::create_dir_all(origin.join("log").join("outputs")).unwrap();
        fs::write(origin.join("log").join("outputs").join("t001_c1.txt"), "x").unwrap();
        let own_file = own.join("log").join("outputs").join("t001_c1.txt");

        // Wherever the session ran, the file is looked up in this session's directory.
        assert_eq!(
            output_file(
                &own,
                "/elsewhere/sessions/own-session/log/outputs/t001_c1.txt"
            ),
            Some(own_file.clone())
        );
        assert_eq!(
            output_file(
                &own,
                r"C:\Users\x\.freehand\sessions\own-session\log\outputs\t001_c1.txt"
            ),
            Some(own_file.clone())
        );
        assert_eq!(output_file(&own, "t001_c1.txt"), Some(own_file.clone()));
        // A fork's journal names the session it was copied from.
        assert_eq!(
            output_file(
                &own,
                "/elsewhere/sessions/origin-session/log/outputs/t001_c1.txt"
            ),
            Some(origin.join("log").join("outputs").join("t001_c1.txt"))
        );
        // A session that is not beside this one falls back to this session's directory.
        assert_eq!(
            output_file(
                &own,
                "/elsewhere/sessions/gone-session/log/outputs/t001_c1.txt"
            ),
            Some(own_file.clone())
        );
        // Nothing in the recorded path can lead out of the sessions directory.
        assert_eq!(
            output_file(&own, "/elsewhere/sessions/../log/outputs/t001_c1.txt"),
            Some(own_file)
        );
        assert_eq!(output_file(&own, "/elsewhere/log/outputs/.."), None);
        assert_eq!(output_file(&own, ""), None);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn output_drops_the_command_line_and_reports_a_cut() {
        let root = std::env::temp_dir().join(format!("freehand-output-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let path = root.join("t001_c1.txt");
        fs::write(&path, "$ printf 'a\\nb'\nfirst\nsecond\n").unwrap();
        let multi_line = "printf 'a\\nb'";
        assert_eq!(
            read_output(&path, Some(multi_line), OUTPUT_MAX_BYTES),
            Some(("first\nsecond\n".to_string(), false))
        );
        // Without the command (arguments that did not parse) the first `$ ` line goes.
        assert_eq!(
            read_output(&path, None, OUTPUT_MAX_BYTES),
            Some(("first\nsecond\n".to_string(), false))
        );
        fs::write(&path, "$ cat notes\n$ not a command line\n").unwrap();
        assert_eq!(
            read_output(&path, Some("cat notes"), OUTPUT_MAX_BYTES),
            Some(("$ not a command line\n".to_string(), false))
        );
        let (text, cut) = read_output(&path, Some("cat notes"), 14).unwrap();
        assert_eq!((text.as_str(), cut), ("$ ", true));
        assert_eq!(read_output(&root.join("missing.txt"), None, 10), None);
        // The display reads the command line plus one character more than it keeps.
        assert_eq!(output_budget(Some(10), Some("ls")), 11 * 4 + 5);
        assert_eq!(output_budget(None, Some("ls")), OUTPUT_MAX_BYTES);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn call_signature_ignores_json_spelling() {
        let journal = json!("{\"command\": \"ls -la\", \"timeout_s\": 30}");
        let transcript = json!("{\"timeout_s\":30,\"command\":\"ls -la\"}");
        assert_eq!(
            call_signature("bash", &journal),
            call_signature("bash", &transcript)
        );
        assert_eq!(
            call_signature("bash", &journal),
            call_signature("bash", &json!({"command": "ls -la", "timeout_s": 30}))
        );
        assert_ne!(
            call_signature("bash", &journal),
            call_signature("bash", &json!({"command": "ls", "timeout_s": 30}))
        );
        // Arguments that are not JSON compare as written.
        assert_eq!(
            call_signature("bash", &json!("{\"command\": \"ec")),
            call_signature("bash", &json!("{\"command\": \"ec"))
        );
    }

    #[test]
    fn transcript_outputs_read_every_provider_shape() {
        let root = std::env::temp_dir().join(format!("freehand-transcript-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let write = |value: Value| {
            fs::write(root.join(TRANSCRIPT_FILE), value.to_string()).unwrap();
            transcript_outputs(&root)
        };
        let key = call_signature("bash", &json!({"command": "ls"}));

        let responses = write(json!({"items": [
            {"type": "function_call", "call_id": "c1", "name": "bash", "arguments": "{\"command\":\"ls\"}"},
            {"type": "function_call_output", "call_id": "c1", "output": "one\n[exit 0, 0.1s]"},
            {"type": "function_call", "call_id": "c2", "name": "bash", "arguments": "{\"command\":\"ls\"}"},
        ]}));
        assert_eq!(
            responses.get(&key),
            Some(&vec![Some("one\n[exit 0, 0.1s]".to_string()), None])
        );

        let chat = write(json!([
            {"role": "assistant", "tool_calls": [
                {"id": "c1", "function": {"name": "bash", "arguments": "{\"command\": \"ls\"}"}}
            ]},
            {"role": "tool", "tool_call_id": "c1", "content": "two"},
        ]));
        assert_eq!(chat.get(&key), Some(&vec![Some("two".to_string())]));

        let anthropic = write(json!({"items": [
            {"role": "assistant", "content": [
                {"type": "tool_use", "id": "c1", "name": "bash", "input": {"command": "ls"}}
            ]},
            {"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": "c1", "content": [{"type": "text", "text": "three"}]}
            ]},
        ]}));
        assert_eq!(anthropic.get(&key), Some(&vec![Some("three".to_string())]));

        fs::write(root.join(TRANSCRIPT_FILE), "{not json").unwrap();
        assert!(transcript_outputs(&root).is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_models_status_line_is_replaced_by_the_journals() {
        assert_eq!(without_status_line("out\n[exit 0, 0.5s]"), "out");
        assert_eq!(without_status_line("[killed after 30s timeout]\n"), "");
        assert_eq!(
            without_status_line("out\n[not a status]"),
            "out\n[not a status]"
        );
        assert_eq!(without_status_line("plain"), "plain");
    }
}
