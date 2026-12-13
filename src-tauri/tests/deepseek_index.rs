//! DeepSeek Harness source: zstd-compressed session logs built as a synthetic `~/.dsh` tree at
//! test time. Shapes follow the dsh session format (header line, `{type, seq, time, data}`
//! events, one zstd frame per append batch); all content is made up.

use cc_history_viewer_lib::content_search;
use cc_history_viewer_lib::deepseek_parser;
use cc_history_viewer_lib::indexer;
use cc_history_viewer_lib::models::{
    Agent, AgentFilter, PromptOrigin, SessionSummary, UsagePeriod, UsageReportQuery,
};
use cc_history_viewer_lib::state::{
    ClaudeDataPaths, CodexDataPaths, DataPaths, DeepSeekDataPaths, FreehandDataPaths,
    GeminiDataPaths, GrokDataPaths,
};
use cc_history_viewer_lib::{usage_detail, usage_report};
use ruzstd::encoding::{compress_to_vec, CompressionLevel};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const MAIN: &str = "ds-main";
const SUB: &str = "ds-sub";
const SUB_NESTED: &str = "ds-sub-nested";
const FORK: &str = "ds-fork";
const PLAIN: &str = "ds-plain";

const APP: &str = "/synthetic/ds-app";
const LIB: &str = "/synthetic/ds-lib";

/// 2026-12-08T08:00:00Z.
const T0: i64 = 1_796_716_800_000;
const MINUTE: i64 = 60_000;

static NEXT: AtomicU64 = AtomicU64::new(0);

struct Tree {
    root: PathBuf,
    paths: DataPaths,
}

impl Drop for Tree {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn header(id: &str, cwd: &str, extra: Value) -> Value {
    let mut value = json!({
        "type": "session",
        "version": 4,
        "id": id,
        "createdAt": T0,
        "cwd": cwd,
        "isSeeded": false,
        "delegationDepth": 0,
    });
    if let (Some(map), Some(extra)) = (value.as_object_mut(), extra.as_object()) {
        for (key, item) in extra {
            map.insert(key.clone(), item.clone());
        }
    }
    value
}

/// Events numbered from 1, each `minutes` after T0.
fn events(list: Vec<(i64, &str, Value)>) -> Vec<Value> {
    list.into_iter()
        .enumerate()
        .map(|(index, (minutes, kind, data))| {
            json!({
                "type": kind,
                "seq": index as i64 + 1,
                "time": T0 + minutes * MINUTE,
                "data": data,
            })
        })
        .collect()
}

fn lines(values: &[Value]) -> Vec<u8> {
    let mut out = Vec::new();
    for value in values {
        out.extend(serde_json::to_vec(value).unwrap());
        out.push(b'\n');
    }
    out
}

/// One frame for the header, then one frame per batch of `batch` events.
fn write_zstd(path: &Path, header: &Value, events: &[Value], batch: usize) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut bytes = compress_to_vec(
        &lines(std::slice::from_ref(header))[..],
        CompressionLevel::Fastest,
    );
    for chunk in events.chunks(batch.max(1)) {
        bytes.extend(compress_to_vec(
            &lines(chunk)[..],
            CompressionLevel::Fastest,
        ));
    }
    fs::write(path, bytes).unwrap();
}

fn user(id: &str, text: &str, kind: &str) -> Value {
    json!({
        "id": id,
        "role": "user",
        "content": [{"type": "text", "text": text}],
        "source": {"kind": kind},
    })
}

fn assistant(turn: i64, step: i64, id: &str, model: &str, content: Value, usage: Value) -> Value {
    json!({
        "turn": turn,
        "step": step,
        "message": {
            "id": id,
            "role": "assistant",
            "content": content,
            "source": {"kind": "model", "provider": "deepseek-official", "model": model},
        },
        "stream": [],
        "usage": usage,
    })
}

fn write_main(sessions: &Path) {
    let directory = sessions.join("--synthetic-ds-app--").join(MAIN);
    let list = events(vec![
        (
            0,
            "request/header",
            json!({"header": {"config": {"provider": "deepseek-official", "model": "deepseek-flash", "reasoningEffort": "high"}}, "reason": "initial"}),
        ),
        (0, "turn/start", json!({"turn": 1})),
        (
            1,
            "user/message",
            user("u1", "Fix the synthetic login bug", "user"),
        ),
        (
            1,
            "user/message",
            user("ctx1", "Local time is 16:01", "time-context"),
        ),
        (1, "step/start", json!({"turn": 1, "step": 1})),
        (
            2,
            "assistant/attempt",
            json!({"turn": 1, "step": 1, "stream": [{"type": "chunk", "chunk": {"type": "usage", "usage": {"inputTokens": 400, "outputTokens": 10}}}]}),
        ),
        (
            2,
            "llm/retry-started",
            json!({"retryId": "r1", "turn": 1, "step": 1, "retry": 1}),
        ),
        (
            3,
            "assistant/message",
            assistant(
                1,
                1,
                "a1",
                "deepseek-flash",
                json!([
                    {"type": "reasoning", "text": "Look at the synthetic auth module"},
                    {"type": "text", "text": "Reading the file."},
                    {"type": "tool-call", "id": "call-1", "name": "read_file", "arguments": "{\"path\":\"src/auth.ts\"}"},
                ]),
                json!({"inputTokens": 1000, "outputTokens": 200, "cacheReadTokens": 3000, "reasoningTokens": 80}),
            ),
        ),
        (
            3,
            "tool/call",
            json!({"turn": 1, "step": 1, "callId": "call-1", "name": "read_file", "arguments": "{}"}),
        ),
        (
            4,
            "tool/result",
            json!({"turn": 1, "step": 1, "message": {"id": "t1", "role": "tool", "content": [{"type": "text", "text": "export function syntheticLogin() {}"}], "source": {"kind": "tool", "callId": "call-1"}, "toolCallId": "call-1"}}),
        ),
        (
            5,
            "assistant/message",
            assistant(
                1,
                2,
                "a2",
                "deepseek-v4-pro",
                json!([{"type": "text", "text": "Fixed the synthetic login bug."}]),
                json!({"inputTokens": 50, "outputTokens": 40, "cacheReadTokens": 4200, "cacheWriteTokens": 0}),
            ),
        ),
        (
            5,
            "user/message",
            user(
                "rep1",
                "Sub-agent found two synthetic files",
                "subagent-report",
            ),
        ),
        (
            5,
            "turn/end",
            json!({"turn": 1, "reason": {"kind": "completed"}}),
        ),
        (
            5,
            "session/title",
            json!({"title": "Login fix", "messageSeqs": [3], "source": {"kind": "fallback"}}),
        ),
    ]);
    let mut all = list;
    all.push(json!({"type": "plugin/unknown", "seq": 99, "time": T0 + 6 * MINUTE, "data": {}, "ignorable": true}));
    write_zstd(
        &directory.join("session.v4.jsonl.zstd"),
        &header(MAIN, APP, json!({})),
        &all,
        3,
    );
    // An older generation the harness migrated from: never read once v4 exists.
    fs::write(
        directory.join("session.jsonl"),
        lines(&[
            header(MAIN, APP, json!({"version": 0})),
            json!({"type": "user/message", "seq": 1, "time": T0, "data": user("old", "stale generation copy", "user")}),
        ]),
    )
    .unwrap();
    fs::write(directory.join("session.lock"), b"").unwrap();
}

fn write_subagents(sessions: &Path) {
    let project = sessions.join("--synthetic-ds-app--");
    let sub = events(vec![
        (
            2,
            "user/message",
            user("s-task", "Find the synthetic auth files", "agent-message"),
        ),
        (
            3,
            "assistant/message",
            assistant(
                1,
                1,
                "s-a1",
                "deepseek-flash",
                json!([{"type": "text", "text": "Found two files."}]),
                json!({"inputTokens": 300, "outputTokens": 30}),
            ),
        ),
    ]);
    write_zstd(
        &project.join(SUB).join("session.v4.jsonl.zstd"),
        &header(
            SUB,
            APP,
            json!({"parentSession": MAIN, "origin": "subagent", "agentPreset": "explore", "delegationDepth": 1}),
        ),
        &sub,
        8,
    );
    let nested = events(vec![(
        3,
        "assistant/message",
        assistant(
            1,
            1,
            "n-a1",
            "deepseek-flash",
            json!([{"type": "text", "text": "Nested answer."}]),
            json!({"inputTokens": 100, "outputTokens": 10}),
        ),
    )]);
    write_zstd(
        &project.join(SUB_NESTED).join("session.v4.jsonl.zstd"),
        &header(
            SUB_NESTED,
            APP,
            json!({"parentSession": SUB, "origin": "subagent", "delegationDepth": 2}),
        ),
        &nested,
        8,
    );
}

fn write_fork(sessions: &Path) {
    let list = events(vec![
        // Copied from the parent before the seed ends.
        (
            1,
            "user/message",
            user("u1-copy", "Fix the synthetic login bug", "user"),
        ),
        (
            3,
            "assistant/message",
            assistant(
                1,
                1,
                "a1-copy",
                "deepseek-flash",
                json!([{"type": "text", "text": "Reading the file."}]),
                json!({"inputTokens": 1000, "outputTokens": 200}),
            ),
        ),
        (10, "session/end-seed", json!({"inherited": true})),
        (
            11,
            "user/message",
            user("f1", "Now add synthetic tests", "user"),
        ),
        (
            12,
            "assistant/message",
            assistant(
                2,
                1,
                "f-a1",
                "deepseek-flash",
                json!([{"type": "text", "text": "Tests added."}]),
                json!({"inputTokens": 500, "outputTokens": 60}),
            ),
        ),
    ]);
    write_zstd(
        &sessions
            .join("--synthetic-ds-app--")
            .join(FORK)
            .join("session.v4.jsonl.zstd"),
        &header(FORK, APP, json!({"isSeeded": true})),
        &list,
        2,
    );
}

fn write_plain(sessions: &Path) {
    let directory = sessions.join("--synthetic-ds-lib--").join(PLAIN);
    fs::create_dir_all(&directory).unwrap();
    let list = events(vec![
        (
            0,
            "request/context",
            json!({"provider": "anthropic", "model": "claude-sonnet-4-5"}),
        ),
        (
            20,
            "user/message",
            user("p1", "Explain the synthetic lib", "user"),
        ),
        (
            21,
            "assistant/message",
            json!({
                "turn": 1,
                "step": 1,
                "message": {"id": "p-a1", "role": "assistant", "content": [{"type": "text", "text": "It is a synthetic library."}], "source": {"kind": "model"}},
                "usage": {"inputTokens": 20, "outputTokens": 30, "cacheWriteTokens": 1000},
            }),
        ),
    ]);
    let mut all = vec![header(PLAIN, LIB, json!({}))];
    all.extend(list);
    fs::write(directory.join("session.v4.jsonl"), lines(&all)).unwrap();
}

impl Tree {
    fn new() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "deepseek-index-{}-{nanos}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let dsh = root.join("dsh");
        let sessions = dsh.join("sessions");
        write_main(&sessions);
        write_subagents(&sessions);
        write_fork(&sessions);
        write_plain(&sessions);
        let missing = root.join("missing");
        let paths = DataPaths {
            claude: ClaudeDataPaths {
                root: missing.clone(),
                history: missing.join("history.jsonl"),
                projects: missing.join("projects"),
                sessions: missing.join("sessions"),
            },
            codex: CodexDataPaths {
                root: missing.clone(),
                history: missing.join("codex-history.jsonl"),
                sessions: missing.join("codex-sessions"),
                archived_sessions: missing.join("codex-archived"),
            },
            gemini: GeminiDataPaths::under(missing.join("gemini")),
            grok: GrokDataPaths::under(
                missing.join("grok"),
                vec![missing.join("cursor")],
                missing.join("cursor-app"),
            ),
            deepseek: DeepSeekDataPaths::under(dsh),
            freehand: FreehandDataPaths::under(missing.join("freehand")),
            hidden_agents: Vec::new(),
        };
        Self { root, paths }
    }
}

fn session<'a>(index: &'a indexer::AppIndex, id: &str) -> &'a SessionSummary {
    index
        .sessions
        .iter()
        .find(|session| session.session_id == id)
        .unwrap_or_else(|| panic!("session {id} missing"))
}

#[test]
fn sessions_prompts_and_projects_come_from_the_newest_generation() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let mut ids: Vec<&str> = index
        .sessions
        .iter()
        .map(|session| session.session_id.as_str())
        .collect();
    ids.sort();
    // Sub-agents roll into their root session.
    assert_eq!(ids, vec![FORK, MAIN, PLAIN]);
    let main = session(&index, MAIN);
    assert_eq!(main.agent, Agent::DeepSeek);
    assert_eq!(main.project, APP);
    assert_eq!(main.source.as_deref(), Some("dsh"));
    assert_eq!(main.title, "Fix the synthetic login bug");
    assert_eq!(main.started_at, T0);
    assert_eq!(main.models, vec!["deepseek-flash", "deepseek-v4-pro"]);
    assert_eq!(session(&index, PLAIN).project, LIB);
    assert_eq!(index.source_files, 5);

    let prompts: Vec<&str> = index
        .prompts
        .iter()
        .filter(|prompt| prompt.agent == Agent::DeepSeek)
        .map(|prompt| prompt.text.as_str())
        .collect();
    // Injected context, sub-agent tasks, the fork's inherited copy and the stale generation are
    // not prompts.
    let mut sorted = prompts.clone();
    sorted.sort();
    assert_eq!(
        sorted,
        vec![
            "Explain the synthetic lib",
            "Fix the synthetic login bug",
            "Now add synthetic tests"
        ]
    );
    let login = index
        .prompts
        .iter()
        .find(|prompt| prompt.text == "Fix the synthetic login bug")
        .unwrap();
    assert_eq!(login.origin, PromptOrigin::Conversation);
    assert_eq!(login.session_id.as_deref(), Some(MAIN));
    assert!(login.has_conversation);
    assert_eq!(index.stats_for(AgentFilter::DeepSeek).total_sessions, 3);
    assert!(index
        .projects_for(AgentFilter::DeepSeek)
        .iter()
        .any(|project| project.path == LIB && project.agents == vec![Agent::DeepSeek]));
}

#[test]
fn usage_counts_retries_rolls_up_sub_agents_and_skips_inherited_calls() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let main = &session(&index, MAIN).usage;
    // a1 (4200) + a2 (4290) + the retried attempt (410) + sub-agent (330) + nested (110).
    assert_eq!(
        main.total_tokens_including_cache,
        4200 + 4290 + 410 + 330 + 110
    );
    assert_eq!(main.assistant_messages, 5);
    assert_eq!(main.reasoning_output, 80);
    assert_eq!(main.unknown_model_tokens, 0);
    // Flash at the peak rate; the retried attempt has no model of its own and uses the
    // session's current one.
    let fork = &session(&index, FORK).usage;
    assert_eq!(fork.total_tokens_including_cache, 560);
    assert_eq!(fork.assistant_messages, 1);
    assert!((fork.est_cost_usd - (500.0 * 0.3 + 60.0 * 1.2) / 1_000_000.0).abs() < 1e-12);
    // A provider's model through the harness uses that provider's prices: Claude cache writes
    // cost 1.25x input.
    let plain = &session(&index, PLAIN).usage;
    assert_eq!(plain.cache_creation, 1000);
    assert!((plain.est_cost_usd - (20.0 * 3.0 + 1000.0 * 3.75 + 30.0 * 15.0) / 1e6).abs() < 1e-12);

    let stats = &index.stats_for(AgentFilter::DeepSeek).usage;
    assert_eq!(
        stats.total_tokens_including_cache,
        main.total_tokens_including_cache
            + fork.total_tokens_including_cache
            + plain.total_tokens_including_cache
    );
    assert_eq!(stats.unknown_model_tokens, 0);

    let report = usage_report::build_report(
        &index,
        &UsageReportQuery {
            agents: vec![Agent::DeepSeek],
            period: UsagePeriod::Agent,
            ..UsageReportQuery::default()
        },
        None,
    );
    assert_eq!(report.rows.len(), 1);
    assert_eq!(report.rows[0].key, "deepseek");
    assert_eq!(
        report.totals.total_tokens_including_cache,
        stats.total_tokens_including_cache
    );
    assert!((report.totals.est_cost_usd - stats.est_cost_usd).abs() < 1e-9);
}

#[test]
fn detail_shows_the_conversation_with_tool_results_and_call_usage() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let path = PathBuf::from(&index.session_files[&(Agent::DeepSeek, MAIN.to_string())]);
    assert!(path.ends_with("session.v4.jsonl.zstd"));
    let mut detail = deepseek_parser::parse_detail_with_limit(&path, Some(10_000)).unwrap();
    let shape: Vec<(String, Vec<String>)> = detail
        .messages
        .iter()
        .map(|message| {
            (
                message.role.clone(),
                message
                    .blocks
                    .iter()
                    .map(|block| block.kind.clone())
                    .collect(),
            )
        })
        .collect();
    let expect = |role: &str, kinds: &[&str]| {
        (
            role.to_string(),
            kinds
                .iter()
                .map(|kind| kind.to_string())
                .collect::<Vec<_>>(),
        )
    };
    assert_eq!(
        shape,
        vec![
            expect("user", &["text"]),
            expect("assistant", &["thinking", "text", "tool_use"]),
            expect("assistant", &["tool_result"]),
            expect("assistant", &["text"]),
            expect("assistant", &["tool_result"]),
        ]
    );
    let call = &detail.messages[1].blocks[2];
    assert_eq!(call.tool_name.as_deref(), Some("read_file"));
    assert_eq!(call.tool_input, Some(json!({"path": "src/auth.ts"})));
    let result = &detail.messages[2].blocks[0];
    assert_eq!(result.tool_name.as_deref(), Some("read_file"));
    assert_eq!(
        result.text.as_deref(),
        Some("export function syntheticLogin() {}")
    );
    assert_eq!(
        detail.messages[4].blocks[0].tool_name.as_deref(),
        Some("subagent")
    );
    let usage = detail.messages[1].usage.as_ref().unwrap();
    assert_eq!(usage.call_key, "a1");
    assert_eq!(usage.effort.as_deref(), Some("high"));
    assert_eq!(detail.messages[3].timestamp, T0 + 5 * MINUTE);

    usage_detail::attach_usage_breakdown(&mut detail, &index.session_calls(Agent::DeepSeek, MAIN));
    let breakdown = &detail.usage_breakdown;
    assert_eq!(breakdown.calls.len(), 5);
    assert_eq!(
        breakdown.calls.iter().filter(|call| call.subagent).count(),
        2
    );
    assert_eq!(breakdown.unattributed_calls, 0);
    let tokens: u64 = breakdown
        .calls
        .iter()
        .map(|call| call.usage.total_tokens_including_cache())
        .sum();
    assert_eq!(
        tokens,
        session(&index, MAIN).usage.total_tokens_including_cache
    );

    // The fork shows its inherited history, whose call belongs to another session.
    let fork_path = PathBuf::from(&index.session_files[&(Agent::DeepSeek, FORK.to_string())]);
    let mut fork = deepseek_parser::parse_detail_with_limit(&fork_path, Some(10_000)).unwrap();
    assert_eq!(fork.messages.len(), 4);
    usage_detail::attach_usage_breakdown(&mut fork, &index.session_calls(Agent::DeepSeek, FORK));
    assert_eq!(fork.usage_breakdown.unattributed_calls, 1);
}

#[test]
fn content_search_reads_the_compressed_logs() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let response =
        content_search::search_index(&index, "synthetic login", AgentFilter::DeepSeek, None, None);
    let hit = response
        .hits
        .iter()
        .find(|hit| hit.session_id == MAIN && hit.role == "user")
        .expect("user message hit");
    assert_eq!(hit.message_uuid, "u1");
    assert!(response.hits.iter().any(|hit| hit.message_uuid == "a2"));
    let tool = content_search::search_index(&index, "auth.ts", AgentFilter::DeepSeek, None, None);
    assert!(tool
        .hits
        .iter()
        .any(|hit| hit.kind == "tool_use" && hit.tool_name.as_deref() == Some("read_file")));
}

#[test]
fn a_hidden_source_is_not_scanned_and_keeps_its_cache() {
    let tree = Tree::new();
    let cache = tree.root.join("app-data").join("index_cache.json");
    let shown = indexer::build_and_cache(&tree.paths, Some(&cache));
    assert_eq!(shown.stats_for(AgentFilter::All).total_sessions, 3);

    let mut hidden_paths = tree.paths.clone();
    hidden_paths.hidden_agents = vec![Agent::DeepSeek];
    let hidden = indexer::load_or_build(&hidden_paths, Some(&cache));
    assert!(hidden.sessions.is_empty());
    assert!(hidden.prompts.is_empty());
    assert!(hidden.usage_events.is_empty());
    assert_eq!(hidden.source_files, 0);
    assert_eq!(
        hidden
            .stats_for(AgentFilter::All)
            .usage
            .total_tokens_including_cache,
        0
    );
    assert!(hidden.projects_for(AgentFilter::All).is_empty());

    // Showing it again reads every log from the cache.
    let again = indexer::load_or_build(&tree.paths, Some(&cache));
    assert_eq!(again.reparsed_files, 0);
    assert!(again.from_cache);
    assert_eq!(again.sessions.len(), 3);
}
