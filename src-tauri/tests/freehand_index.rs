//! Freehand source: session directories built as a synthetic `~/.freehand` tree at test time.
//! Shapes follow the Freehand 0.1.5 session layout (`session.json`, `config.json`,
//! `log/journal.jsonl`, `log/outputs/`, `.state/meta.json`, `transcript.json`); all content is
//! made up.

use cc_history_viewer_lib::content_search;
use cc_history_viewer_lib::freehand_parser;
use cc_history_viewer_lib::indexer;
use cc_history_viewer_lib::models::{
    Agent, AgentFilter, ChatMessage, PromptOrigin, SessionSummary, UsagePeriod, UsageReportQuery,
};
use cc_history_viewer_lib::state::{
    ClaudeDataPaths, CodexDataPaths, DataPaths, DeepSeekDataPaths, FreehandDataPaths,
    GeminiDataPaths, GrokDataPaths,
};
use cc_history_viewer_lib::{usage_detail, usage_report};
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const MAIN: &str = "20261208-160000-aaaaaa";
const FORK: &str = "20261208-170000-bbbbbb";
const WORKTREE: &str = "20261208-180000-cccccc";
const HEADLESS: &str = "20261208-190000-dddddd";
const TITLED: &str = "20261208-200000-eeeeee";
const UNUSED: &str = "20261208-210000-ffffff";

const APP: &str = "/synthetic/fh-app";
const LIB: &str = "/synthetic/fh-lib";
const WORKSPACE: &str = "/synthetic/fh-home/workspaces/20261208-190000-dddddd";

const GPT: &str = "gpt-6.2-astra";
const GATEWAY_CLAUDE: &str = "my-gateway-claude-opus-5-5";

/// 2026-12-08T08:00:00Z, which is 16:00:00 at +08:00.
const T0: i64 = 1_796_716_800_000;
const SECOND: i64 = 1_000;
const HOUR: i64 = 3_600_000;

/// Tokens of the calls `MAIN` made: (input, cached, cache write, output, reasoning).
const MAIN_CALLS: [(u64, u64, u64, u64, u64); 6] = [
    (1000, 0, 0, 100, 20),
    (3000, 2000, 0, 200, 50),
    // The compaction call.
    (500, 0, 0, 50, 0),
    (800, 500, 0, 80, 0),
    // The call of the turn that was rewound.
    (900, 0, 0, 90, 0),
    (700, 0, 0, 70, 0),
];
const MAIN_TOKENS: u64 = 1100 + 3200 + 550 + 880 + 990 + 770;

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

/// One journal record, `millis` after T0.
fn event(millis: i64, turn: i64, kind: &str, fields: Value) -> Value {
    let mut value = json!({
        "ts": (T0 + millis) as f64 / 1000.0,
        "turn": turn,
        "kind": kind,
    });
    if let (Some(map), Some(fields)) = (value.as_object_mut(), fields.as_object()) {
        for (key, item) in fields {
            map.insert(key.clone(), item.clone());
        }
    }
    value
}

fn model_call(
    millis: i64,
    turn: i64,
    model: Value,
    tokens: (u64, u64, u64, u64, u64),
    extra: Value,
) -> Value {
    let (input, cached, written, output, reasoning) = tokens;
    let mut value = event(
        millis,
        turn,
        "model_call",
        json!({
            "request": turn,
            "model": model,
            "request_model": GATEWAY_CLAUDE,
            "status": "completed",
            "input_tokens": input,
            "cached_tokens": cached,
            "cache_write_tokens": written,
            "output_tokens": output,
            "reasoning_tokens": reasoning,
            // A price the app must not use.
            "cost_usd": 99.0,
            "latency_s": 1.5,
            "incomplete": null,
        }),
    );
    if let (Some(map), Some(extra)) = (value.as_object_mut(), extra.as_object()) {
        for (key, item) in extra {
            map.insert(key.clone(), item.clone());
        }
    }
    value
}

fn bash_call(millis: i64, turn: i64, arguments: Value) -> Value {
    // Freehand writes the arguments as a JSON string.
    event(
        millis,
        turn,
        "tool_call",
        json!({"tool": "bash", "args": arguments.to_string()}),
    )
}

fn bash_result(millis: i64, turn: i64, exit_code: i64, duration: f64, output: &str) -> Value {
    event(
        millis,
        turn,
        "tool_result",
        json!({
            "tool": "bash",
            "exit_code": exit_code,
            "killed": false,
            "duration_s": duration,
            "chars": 0,
            "output": output,
        }),
    )
}

fn journal_bytes(events: &[Value]) -> Vec<u8> {
    let mut out = Vec::new();
    for value in events {
        out.extend(serde_json::to_vec(value).unwrap());
        out.push(b'\n');
    }
    out
}

fn write_json(path: &Path, value: &Value) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, serde_json::to_vec_pretty(value).unwrap()).unwrap();
}

fn write_output(session: &Path, name: &str, text: &str) {
    let outputs = session.join("log").join("outputs");
    fs::create_dir_all(&outputs).unwrap();
    fs::write(outputs.join(name), text).unwrap();
}

/// `session.json`, `config.json` and `.state/meta.json` of a session created `hours` after T0.
fn write_session(session: &Path, hours: i64, info: Value) {
    let id = session.file_name().unwrap().to_string_lossy().to_string();
    let mut value = json!({
        "id": id,
        "created": format!("2026-12-08T{:02}:00:00+0800", 16 + hours),
        "interactive": true,
    });
    if let (Some(map), Some(info)) = (value.as_object_mut(), info.as_object()) {
        for (key, item) in info {
            map.insert(key.clone(), item.clone());
        }
    }
    write_json(&session.join("session.json"), &value);
    write_json(
        &session.join("config.json"),
        &json!({"provider": "openai-responses", "model": GPT, "reasoning_effort": "high"}),
    );
    write_json(
        &session.join(".state").join("meta.json"),
        &json!({"turn": 1, "model_calls": 1, "version": "0.1.5", "auth": "synthetic"}),
    );
}

fn write_journal(session: &Path, bytes: &[u8]) {
    let log = session.join("log");
    fs::create_dir_all(&log).unwrap();
    fs::write(log.join("journal.jsonl"), bytes).unwrap();
}

/// The path a journal records for an output file: where the session ran, not where it is read.
fn recorded_output(session_id: &str, name: &str) -> String {
    format!("/nonexistent/elsewhere/.freehand/sessions/{session_id}/log/outputs/{name}")
}

fn main_events() -> Vec<Value> {
    let gpt = json!(GPT);
    let none = json!({});
    vec![
        event(
            60 * SECOND + 757,
            0,
            "user",
            json!({
                "text": "<context>\n<environment>\ncwd: /synthetic/fh-app\n</environment>\n</context>\n\nFix the synthetic parser </context> tag bug",
                "images": 0,
            }),
        ),
        event(
            62 * SECOND,
            1,
            "reasoning",
            json!({"text": "**Planning the synthetic fix**"}),
        ),
        model_call(63 * SECOND, 1, gpt.clone(), MAIN_CALLS[0], none.clone()),
        event(
            63 * SECOND,
            1,
            "assistant",
            json!({"text": "I will read the synthetic parser first."}),
        ),
        bash_call(
            63 * SECOND,
            1,
            json!({"command": "cat src/parser.rs", "timeout_s": 30}),
        ),
        bash_result(
            64 * SECOND,
            1,
            0,
            0.5,
            &recorded_output(MAIN, "t001_c1.txt"),
        ),
        bash_call(64 * SECOND, 1, json!({"command": "cargo test"})),
        // This output file is not on disk: the transcript's copy is shown.
        bash_result(
            76 * SECOND,
            1,
            101,
            12.0,
            &recorded_output(MAIN, "t001_c2.txt"),
        ),
        event(76 * SECOND, 1, "progress_reminder", json!({"count": 1})),
        model_call(80 * SECOND, 2, gpt.clone(), MAIN_CALLS[1], none.clone()),
        event(
            80 * SECOND,
            2,
            "assistant",
            json!({"text": "The synthetic parser is fixed."}),
        ),
        event(
            80 * SECOND,
            2,
            "turn_end",
            json!({"status": "replied", "summary": ""}),
        ),
        event(
            90 * SECOND,
            2,
            "user",
            json!({"text": "$ git status\nnothing synthetic to commit", "context_only": true}),
        ),
        event(
            100 * SECOND,
            2,
            "user",
            json!({"text": "Also update the synthetic docs", "queued": true, "images": 0}),
        ),
        model_call(
            101 * SECOND,
            3,
            gpt.clone(),
            MAIN_CALLS[2],
            json!({"purpose": "compaction"}),
        ),
        model_call(105 * SECOND, 4, gpt.clone(), MAIN_CALLS[3], none.clone()),
        event(
            105 * SECOND,
            4,
            "assistant",
            json!({"text": "Docs updated."}),
        ),
        event(
            120 * SECOND,
            4,
            "user",
            json!({"text": "Try a risky synthetic refactor", "images": 0}),
        ),
        event(
            121 * SECOND,
            5,
            "reasoning",
            json!({"text": "**Weighing the rewrite**"}),
        ),
        model_call(122 * SECOND, 5, gpt.clone(), MAIN_CALLS[4], none.clone()),
        event(
            122 * SECOND,
            5,
            "assistant",
            json!({"text": "Refactor attempt underway."}),
        ),
        // Back to before the second message the person sent while the model was idle.
        event(130 * SECOND, 5, "rewind", json!({"users": 1})),
        event(
            140 * SECOND,
            5,
            "user",
            json!({"text": "Add synthetic tests instead", "images": 0}),
        ),
        model_call(142 * SECOND, 6, gpt, MAIN_CALLS[5], none),
        event(
            142 * SECOND,
            6,
            "assistant",
            json!({"text": "Tests added."}),
        ),
    ]
}

fn write_main(sessions: &Path) -> Vec<u8> {
    let session = sessions.join(MAIN);
    write_session(
        &session,
        0,
        json!({"cwd": APP, "project": APP, "title": "Synthetic parser fix"}),
    );
    let mut bytes = journal_bytes(&main_events());
    // A line that is not JSON and a record cut off mid-write do not hide the rest.
    let events = main_events();
    let split = journal_bytes(&events[..4]).len();
    bytes.splice(split..split, b"{not json\n".iter().copied());
    bytes.extend_from_slice(b"{\"ts\": 1796716999.5, \"turn\": 6, \"kind\": \"assist");
    write_journal(&session, &bytes);
    write_output(
        &session,
        "t001_c1.txt",
        "$ cat src/parser.rs\nfn synthetic_parse() {}\n",
    );
    write_json(
        &session.join("transcript.json"),
        &json!({"items": [
            {"type": "function_call", "call_id": "call_1", "name": "bash",
             "arguments": "{\"timeout_s\":30,\"command\":\"cat src/parser.rs\"}"},
            {"type": "function_call_output", "call_id": "call_1",
             "output": "a copy the model may have edited\n[exit 0, 0.5s]"},
            {"type": "function_call", "call_id": "call_2", "name": "bash",
             "arguments": "{\"command\":\"cargo test\"}"},
            {"type": "function_call_output", "call_id": "call_2",
             "output": "test synthetic_case ... FAILED\n[exit 101, 12.0s]"},
        ]}),
    );
    journal_bytes(&main_events())
}

/// `/fork` copies the journal; the new session then continues on its own.
fn write_fork(sessions: &Path, copied: &[u8]) {
    let session = sessions.join(FORK);
    write_session(
        &session,
        1,
        json!({"cwd": APP, "project": APP, "title": "Synthetic parser fix (branch)"}),
    );
    let mut bytes = copied.to_vec();
    bytes.extend(journal_bytes(&[
        event(
            HOUR + 60 * SECOND,
            6,
            "user",
            json!({"text": "Continue in the synthetic fork", "images": 0}),
        ),
        model_call(
            HOUR + 62 * SECOND,
            7,
            json!(GPT),
            (400, 0, 0, 40, 0),
            json!({}),
        ),
        event(
            HOUR + 62 * SECOND,
            7,
            "assistant",
            json!({"text": "Fork reply."}),
        ),
    ]));
    write_journal(&session, &bytes);
}

fn write_worktree(sessions: &Path) {
    let session = sessions.join(WORKTREE);
    write_session(
        &session,
        2,
        json!({
            "cwd": "/synthetic/fh-worktrees/wt1",
            "project": LIB,
            "title": "Synthetic worktree review",
            "worktree": {"branch": "freehand/synthetic-branch", "base": "main"},
        }),
    );
    let windows_path =
        format!(r"C:\Users\synthetic\.freehand\sessions\{WORKTREE}\log\outputs\t001_c1.txt");
    write_journal(
        &session,
        &journal_bytes(&[
            event(
                2 * HOUR + 10 * SECOND,
                0,
                "user",
                json!({"text": "Review the synthetic worktree", "images": 0}),
            ),
            // The API returned no model name: the priced one is used.
            model_call(
                2 * HOUR + 12 * SECOND,
                1,
                Value::Null,
                (2000, 500, 1000, 300, 0),
                json!({}),
            ),
            bash_call(2 * HOUR + 12 * SECOND, 1, json!({"command": "seq 1 4000"})),
            bash_result(2 * HOUR + 13 * SECOND, 1, 0, 0.2, &windows_path),
        ]),
    );
    let long_output: String = (1..=4000).map(|line| format!("{line}\n")).collect();
    write_output(
        &session,
        "t001_c1.txt",
        &format!("$ seq 1 4000\n{long_output}"),
    );
}

/// A headless run (`freehand -p`): the task is in `task.md`, not in the journal, and no folder
/// was selected.
fn write_headless(sessions: &Path) {
    let session = sessions.join(HEADLESS);
    write_session(
        &session,
        3,
        json!({"cwd": WORKSPACE, "project": null, "interactive": false, "title": "Synthetic report summary"}),
    );
    fs::write(
        session.join("task.md"),
        "<context>\n<environment>\ncwd: /synthetic\n</environment>\n</context>\n\nSummarize the synthetic report\n",
    )
    .unwrap();
    write_journal(
        &session,
        &journal_bytes(&[
            model_call(
                3 * HOUR + 10 * SECOND,
                1,
                json!(GPT),
                (600, 0, 0, 60, 0),
                json!({}),
            ),
            event(
                3 * HOUR + 10 * SECOND,
                1,
                "assistant",
                json!({"text": "Working on the synthetic report."}),
            ),
            // Arguments a journal from before 0.1 cut short.
            event(
                3 * HOUR + 10 * SECOND,
                1,
                "tool_call",
                json!({"tool": "bash", "args": "{\"command\": \"echo synthetic trunc"}),
            ),
            event(
                3 * HOUR + 11 * SECOND,
                1,
                "tool_call",
                json!({"tool": "finish", "args": "{\"summary\": \"Synthetic report summarized.\"}"}),
            ),
            event(
                3 * HOUR + 11 * SECOND,
                1,
                "finish",
                json!({"status": "done", "summary": "Synthetic report summarized."}),
            ),
        ]),
    );
}

/// A message with only an image is not a Prompt: the session is named by its title.
fn write_titled(sessions: &Path) {
    let session = sessions.join(TITLED);
    write_session(
        &session,
        4,
        json!({"cwd": LIB, "project": LIB, "title": "Synthetic screenshot review"}),
    );
    write_journal(
        &session,
        &journal_bytes(&[
            event(
                4 * HOUR + 5 * SECOND,
                0,
                "user",
                json!({"text": "", "images": 1}),
            ),
            model_call(
                4 * HOUR + 7 * SECOND,
                1,
                json!(GPT),
                (300, 0, 0, 30, 0),
                json!({}),
            ),
            event(
                4 * HOUR + 7 * SECOND,
                1,
                "assistant",
                json!({"text": "It shows a synthetic chart."}),
            ),
        ]),
    );
}

impl Tree {
    fn new() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "freehand-index-{}-{nanos}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        let home = root.join("freehand");
        let sessions = home.join("sessions");
        let copied = write_main(&sessions);
        write_fork(&sessions, &copied);
        write_worktree(&sessions);
        write_headless(&sessions);
        write_titled(&sessions);
        // A directory Freehand made that was never typed into.
        write_session(
            &sessions.join(UNUSED),
            5,
            json!({"cwd": APP, "project": APP}),
        );
        // A directory without `session.json` is not a session.
        write_journal(
            &sessions.join("stray"),
            &journal_bytes(&[event(
                0,
                0,
                "user",
                json!({"text": "Stray synthetic prompt"}),
            )]),
        );
        // Deleted sessions are kept in `trash`, which is never read.
        let trashed = home.join("trash").join("20261207-160000-999999");
        write_session(&trashed, 0, json!({"cwd": APP, "project": APP}));
        write_journal(
            &trashed,
            &journal_bytes(&[event(
                0,
                0,
                "user",
                json!({"text": "Trashed synthetic prompt"}),
            )]),
        );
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
            deepseek: DeepSeekDataPaths::under(missing.join("dsh")),
            freehand: FreehandDataPaths::under(home),
            hidden_agents: Vec::new(),
        };
        Self { root, paths }
    }

    fn session_dir(&self, id: &str) -> PathBuf {
        self.paths.freehand.sessions.join(id)
    }
}

fn session<'a>(index: &'a indexer::AppIndex, id: &str) -> &'a SessionSummary {
    index
        .sessions
        .iter()
        .find(|session| session.session_id == id)
        .unwrap_or_else(|| panic!("session {id} missing"))
}

fn shape(messages: &[ChatMessage]) -> Vec<(String, Vec<String>)> {
    messages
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
        .collect()
}

fn expect(role: &str, kinds: &[&str]) -> (String, Vec<String>) {
    (
        role.to_string(),
        kinds.iter().map(|kind| kind.to_string()).collect(),
    )
}

fn texts(messages: &[ChatMessage], role: &str) -> Vec<String> {
    messages
        .iter()
        .filter(|message| message.role == role)
        .flat_map(|message| message.blocks.iter())
        .filter(|block| block.kind == "text")
        .filter_map(|block| block.text.clone())
        .collect()
}

#[test]
fn sessions_prompts_and_projects_come_from_the_session_directories() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let mut ids: Vec<&str> = index
        .sessions
        .iter()
        .map(|session| session.session_id.as_str())
        .collect();
    ids.sort();
    // The unused directory, the one without `session.json` and the trash are not sessions.
    assert_eq!(ids, vec![MAIN, FORK, WORKTREE, HEADLESS, TITLED]);
    assert_eq!(index.source_files, 5);

    let main = session(&index, MAIN);
    assert_eq!(main.agent, Agent::Freehand);
    assert_eq!(main.project, APP);
    assert_eq!(main.source.as_deref(), Some("freehand"));
    // The context block Freehand put before the message is gone; the tag the person typed stays.
    assert_eq!(main.title, "Fix the synthetic parser </context> tag bug");
    assert_eq!(main.started_at, T0);
    assert_eq!(main.ended_at, T0 + 142 * SECOND);
    assert_eq!(main.models, vec![GPT]);
    assert_eq!(main.cli_version.as_deref(), Some("0.1.5"));
    assert_eq!(main.git_branch, None);
    assert_eq!(main.message_count, 11);

    // A worktree session belongs to the selected folder and shows its branch.
    let worktree = session(&index, WORKTREE);
    assert_eq!(worktree.project, LIB);
    assert_eq!(
        worktree.git_branch.as_deref(),
        Some("freehand/synthetic-branch")
    );
    assert_eq!(worktree.models, vec![GATEWAY_CLAUDE]);
    // Without a selected folder the session is filed under where it ran.
    let headless = session(&index, HEADLESS);
    assert_eq!(headless.project, WORKSPACE);
    assert_eq!(headless.title, "Summarize the synthetic report");
    assert_eq!(headless.started_at, T0 + 3 * HOUR);
    // No Prompt to name it by: the title Freehand gave it.
    assert_eq!(session(&index, TITLED).title, "Synthetic screenshot review");
    assert_eq!(
        session(&index, FORK).title,
        "Continue in the synthetic fork"
    );
    assert_eq!(session(&index, FORK).started_at, T0 + HOUR);

    let mut prompts: Vec<&str> = index
        .prompts
        .iter()
        .filter(|prompt| prompt.agent == Agent::Freehand)
        .map(|prompt| prompt.text.as_str())
        .collect();
    prompts.sort();
    // Shared output, the rewound message, the image-only message and the fork's inherited copy
    // are not prompts; a queued message and a headless task are.
    assert_eq!(
        prompts,
        vec![
            "Add synthetic tests instead",
            "Also update the synthetic docs",
            "Continue in the synthetic fork",
            "Fix the synthetic parser </context> tag bug",
            "Review the synthetic worktree",
            "Summarize the synthetic report",
        ]
    );
    let first = index
        .prompts
        .iter()
        .find(|prompt| prompt.text.starts_with("Fix the synthetic parser"))
        .unwrap();
    assert_eq!(first.origin, PromptOrigin::Conversation);
    assert_eq!(first.session_id.as_deref(), Some(MAIN));
    assert_eq!(first.timestamp, T0 + 60 * SECOND + 757);
    assert!(first.has_conversation);
    let task = index
        .prompts
        .iter()
        .find(|prompt| prompt.text == "Summarize the synthetic report")
        .unwrap();
    assert_eq!(task.session_id.as_deref(), Some(HEADLESS));
    assert_eq!(task.timestamp, T0 + 3 * HOUR);
    let review = index
        .prompts
        .iter()
        .find(|prompt| prompt.text == "Review the synthetic worktree")
        .unwrap();
    assert_eq!(
        review.git_branch.as_deref(),
        Some("freehand/synthetic-branch")
    );

    assert_eq!(index.stats_for(AgentFilter::Freehand).total_sessions, 5);
    let projects = index.projects_for(AgentFilter::Freehand);
    assert!(projects
        .iter()
        .any(|project| project.path == APP && project.agents == vec![Agent::Freehand]));
    assert!(projects.iter().any(|project| project.path == LIB));
    assert!(projects.iter().any(|project| project.path == WORKSPACE));
}

#[test]
fn usage_counts_every_call_once_at_the_app_price() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let main = &session(&index, MAIN).usage;
    // The compaction call and the call of the rewound turn were paid for too.
    assert_eq!(main.total_tokens_including_cache, MAIN_TOKENS);
    assert_eq!(main.assistant_messages, MAIN_CALLS.len());
    assert_eq!(main.cache_read, 2500);
    assert_eq!(main.reasoning_output, 70);
    assert_eq!(main.unknown_model_tokens, 0);
    // The app's price for the model, not the journal's `cost_usd`: input counts cache reads, so
    // 4400 uncached at 8, 2500 cached at 0.4, 590 output at 40 per million.
    let expected = (4400.0 * 8.0 + 2500.0 * 0.4 + 590.0 * 40.0) / 1e6;
    assert!((main.est_cost_usd - expected).abs() < 1e-12);

    // The fork carries the same six calls in its copy of the journal; they stay with the
    // session that made them.
    let fork = &session(&index, FORK).usage;
    assert_eq!(fork.total_tokens_including_cache, 440);
    assert_eq!(fork.assistant_messages, 1);

    // A gateway's Claude model at Claude prices: cache writes are part of `input_tokens` and
    // cost 1.25x input.
    let worktree = &session(&index, WORKTREE).usage;
    assert_eq!(worktree.total_tokens_including_cache, 2300);
    assert_eq!(worktree.cache_creation, 1000);
    assert_eq!(worktree.cache_read, 500);
    let expected = (500.0 * 4.0 + 500.0 * 0.2 + 1000.0 * 5.0 + 300.0 * 20.0) / 1e6;
    assert!((worktree.est_cost_usd - expected).abs() < 1e-12);

    let stats = &index.stats_for(AgentFilter::Freehand).usage;
    assert_eq!(
        stats.total_tokens_including_cache,
        MAIN_TOKENS + 440 + 2300 + 660 + 330
    );
    assert_eq!(stats.assistant_messages, 10);
    assert_eq!(stats.unknown_model_tokens, 0);
    assert_eq!(
        index
            .usage_events
            .iter()
            .filter(|event| event.agent == Agent::Freehand)
            .count(),
        10
    );
    assert!(index
        .usage_events
        .iter()
        .all(|event| event.effort.as_deref() == Some("high")));

    let report = usage_report::build_report(
        &index,
        &UsageReportQuery {
            agents: vec![Agent::Freehand],
            period: UsagePeriod::Agent,
            ..UsageReportQuery::default()
        },
        None,
    );
    assert_eq!(report.rows.len(), 1);
    assert_eq!(report.rows[0].key, "freehand");
    assert_eq!(
        report.totals.total_tokens_including_cache,
        stats.total_tokens_including_cache
    );
    assert!((report.totals.est_cost_usd - stats.est_cost_usd).abs() < 1e-9);
}

#[test]
fn detail_follows_the_journal_and_reads_command_output_by_file_name() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let path = PathBuf::from(&index.session_files[&(Agent::Freehand, MAIN.to_string())]);
    assert_eq!(path, tree.session_dir(MAIN));
    let mut detail = freehand_parser::parse_detail_with_limit(&path, Some(10_000)).unwrap();
    assert_eq!(
        shape(&detail.messages),
        vec![
            expect("user", &["text"]),
            expect("assistant", &["thinking", "text", "tool_use"]),
            expect("assistant", &["tool_result"]),
            expect("assistant", &["tool_use"]),
            expect("assistant", &["tool_result"]),
            expect("assistant", &["text"]),
            // Shared output, then the queued message.
            expect("user", &["text"]),
            expect("user", &["text"]),
            expect("assistant", &["text"]),
            expect("user", &["text"]),
            expect("assistant", &["text"]),
        ]
    );
    assert_eq!(detail.messages.len(), session(&index, MAIN).message_count);
    assert_eq!(
        texts(&detail.messages, "user"),
        vec![
            "Fix the synthetic parser </context> tag bug",
            "$ git status\nnothing synthetic to commit",
            "Also update the synthetic docs",
            // The rewound "Try a risky synthetic refactor" and its reply are gone.
            "Add synthetic tests instead",
        ]
    );
    assert!(!texts(&detail.messages, "assistant")
        .iter()
        .any(|text| text.contains("Refactor attempt")));
    assert_eq!(detail.cli_version.as_deref(), Some("0.1.5"));
    assert_eq!(detail.source.as_deref(), Some("freehand"));

    let reply = &detail.messages[1];
    assert_eq!(
        reply.blocks[0].text.as_deref(),
        Some("**Planning the synthetic fix**")
    );
    assert_eq!(reply.blocks[2].tool_name.as_deref(), Some("bash"));
    assert_eq!(
        reply.blocks[2].tool_input,
        Some(json!({"command": "cat src/parser.rs", "timeout_s": 30}))
    );
    assert_eq!(reply.timestamp, T0 + 63 * SECOND);
    let usage = reply.usage.as_ref().unwrap();
    assert_eq!(usage.model, GPT);
    assert_eq!(usage.effort.as_deref(), Some("high"));
    assert_eq!(usage.usage.total_tokens_including_cache(), 1100);

    // The journal's absolute path does not exist here: the file is found by its name in the
    // session directory, without the `$ <command>` line, ending with the exit status.
    let output = &detail.messages[2].blocks[0];
    assert_eq!(output.tool_name.as_deref(), Some("bash"));
    assert_eq!(
        output.text.as_deref(),
        Some("fn synthetic_parse() {}\n[exit 0, 0.5s]")
    );
    // No output file: the transcript's copy of that call, with the journal's exit status.
    assert_eq!(
        detail.messages[4].blocks[0].text.as_deref(),
        Some("test synthetic_case ... FAILED\n[exit 101, 12.0s]")
    );

    usage_detail::attach_usage_breakdown(&mut detail, &index.session_calls(Agent::Freehand, MAIN));
    let breakdown = &detail.usage_breakdown;
    assert_eq!(breakdown.calls.len(), MAIN_CALLS.len());
    assert_eq!(breakdown.unattributed_calls, 0);
    let tokens: u64 = breakdown
        .calls
        .iter()
        .map(|call| call.usage.total_tokens_including_cache())
        .sum();
    assert_eq!(tokens, MAIN_TOKENS);

    // The fork shows the history it inherited, whose calls belong to the original, and reads
    // the inherited command's output from the session the journal names.
    let fork_path = tree.session_dir(FORK);
    let mut fork = freehand_parser::parse_detail_with_limit(&fork_path, Some(10_000)).unwrap();
    assert_eq!(fork.messages.len(), 13);
    assert_eq!(
        fork.messages[2].blocks[0].text.as_deref(),
        Some("fn synthetic_parse() {}\n[exit 0, 0.5s]")
    );
    assert_eq!(
        texts(&fork.messages, "user").last().map(String::as_str),
        Some("Continue in the synthetic fork")
    );
    usage_detail::attach_usage_breakdown(&mut fork, &index.session_calls(Agent::Freehand, FORK));
    assert_eq!(fork.usage_breakdown.calls.len(), 1);
    assert_eq!(fork.usage_breakdown.unattributed_calls, 4);
}

#[test]
fn long_output_is_cut_for_display_and_whole_in_an_export() {
    let tree = Tree::new();
    let path = tree.session_dir(WORKTREE);
    let shown = freehand_parser::parse_detail_with_limit(&path, Some(50)).unwrap();
    let block = &shown.messages[2].blocks[0];
    assert!(block.truncated);
    let text = block.text.as_deref().unwrap();
    assert!(text.starts_with("1\n2\n3\n"));
    // The exit status stays visible below the cut.
    assert!(text.ends_with("\n[exit 0, 0.2s]"));
    assert!(text.chars().count() < 80);

    let whole = freehand_parser::parse_detail_with_limit(&path, None).unwrap();
    let block = &whole.messages[2].blocks[0];
    assert!(!block.truncated);
    let text = block.text.as_deref().unwrap();
    assert!(text.ends_with("3999\n4000\n[exit 0, 0.2s]"));
    assert_eq!(text.lines().count(), 4001);
    // The call the output answers has no usage of its own to show.
    assert_eq!(
        shape(&whole.messages),
        vec![
            expect("user", &["text"]),
            expect("assistant", &["tool_use"]),
            expect("assistant", &["tool_result"]),
        ]
    );
    assert_eq!(
        whole.git_branch.as_deref(),
        Some("freehand/synthetic-branch")
    );
}

#[test]
fn headless_task_old_finish_and_unreadable_arguments_are_shown() {
    let tree = Tree::new();
    let detail =
        freehand_parser::parse_detail_with_limit(&tree.session_dir(HEADLESS), Some(10_000))
            .unwrap();
    assert_eq!(
        shape(&detail.messages),
        vec![
            expect("user", &["text"]),
            expect("assistant", &["text", "tool_use", "text"]),
        ]
    );
    assert_eq!(
        detail.messages[0].blocks[0].text.as_deref(),
        Some("Summarize the synthetic report")
    );
    assert_eq!(detail.messages[0].timestamp, T0 + 3 * HOUR);
    // Arguments that are not JSON are shown as written.
    assert_eq!(
        detail.messages[1].blocks[1].tool_input,
        Some(json!("{\"command\": \"echo synthetic trunc"))
    );
    assert_eq!(
        detail.messages[1].blocks[2].text.as_deref(),
        Some("Synthetic report summarized.")
    );

    let titled =
        freehand_parser::parse_detail_with_limit(&tree.session_dir(TITLED), Some(10_000)).unwrap();
    assert_eq!(
        shape(&titled.messages),
        vec![expect("user", &["image"]), expect("assistant", &["text"])]
    );
}

#[test]
fn missing_optional_files_do_not_lose_the_session() {
    let tree = Tree::new();
    let directory = tree.session_dir(MAIN);
    fs::remove_file(directory.join("config.json")).unwrap();
    fs::remove_file(directory.join("transcript.json")).unwrap();
    fs::remove_dir_all(directory.join(".state")).unwrap();
    fs::remove_dir_all(directory.join("log").join("outputs")).unwrap();
    fs::write(directory.join("session.json"), "{half written").unwrap();

    let index = indexer::load_or_build(&tree.paths, None);
    let main = session(&index, MAIN);
    assert_eq!(main.title, "Fix the synthetic parser </context> tag bug");
    assert_eq!(main.usage.total_tokens_including_cache, MAIN_TOKENS);
    assert_eq!(main.cli_version, None);
    assert_eq!(main.project, "");
    // Without a readable creation time the session starts at its first record.
    assert_eq!(main.started_at, T0 + 60 * SECOND + 757);
    let detail = freehand_parser::parse_detail_with_limit(&directory, Some(10_000)).unwrap();
    assert_eq!(detail.messages.len(), 11);
    // Neither the output file nor the transcript: the exit status alone.
    assert_eq!(
        detail.messages[2].blocks[0].text.as_deref(),
        Some("[exit 0, 0.5s]")
    );
    assert_eq!(detail.messages[1].usage.as_ref().unwrap().effort, None);
}

#[test]
fn a_journal_without_user_input_is_not_a_session() {
    let tree = Tree::new();
    let idle = tree.session_dir("20261208-220000-111111");
    write_session(
        &idle,
        6,
        json!({"cwd": APP, "project": APP, "title": "Idle"}),
    );
    write_journal(
        &idle,
        &journal_bytes(&[event(6 * HOUR, 0, "api_switch", json!({"model": GPT}))]),
    );
    assert!(freehand_parser::parse_file(&idle).is_none());
    let index = indexer::load_or_build(&tree.paths, None);
    assert_eq!(index.stats_for(AgentFilter::Freehand).total_sessions, 5);
}

#[test]
fn reasoning_of_an_interrupted_call_is_a_reply_of_its_own() {
    let tree = Tree::new();
    let interrupted = tree.session_dir("20261208-230000-222222");
    write_session(&interrupted, 7, json!({"cwd": APP, "project": APP}));
    write_journal(
        &interrupted,
        &journal_bytes(&[
            event(
                7 * HOUR + SECOND,
                0,
                "user",
                json!({"text": "Start the synthetic job", "images": 0}),
            ),
            model_call(
                7 * HOUR + 2 * SECOND,
                1,
                json!(GPT),
                (100, 0, 0, 10, 0),
                json!({}),
            ),
            event(
                7 * HOUR + 2 * SECOND,
                1,
                "assistant",
                json!({"text": "Started."}),
            ),
            event(
                7 * HOUR + 3 * SECOND,
                2,
                "reasoning",
                json!({"text": "**An interrupted synthetic thought**"}),
            ),
            event(7 * HOUR + 4 * SECOND, 2, "interrupt", json!({})),
            event(
                7 * HOUR + 5 * SECOND,
                2,
                "user",
                json!({"text": "Stop the synthetic job", "images": 0}),
            ),
        ]),
    );
    let detail = freehand_parser::parse_detail_with_limit(&interrupted, Some(10_000)).unwrap();
    assert_eq!(
        shape(&detail.messages),
        vec![
            expect("user", &["text"]),
            expect("assistant", &["text"]),
            expect("assistant", &["thinking"]),
            expect("user", &["text"]),
        ]
    );
    assert!(detail.messages[1].usage.is_some());
    assert!(detail.messages[2].usage.is_none());
}

#[test]
fn content_search_reads_what_the_detail_view_shows() {
    let tree = Tree::new();
    let index = indexer::load_or_build(&tree.paths, None);
    let search = |query: &str| {
        content_search::search_index(&index, query, AgentFilter::Freehand, None, None)
    };

    let response = search("synthetic parser");
    let hit = response
        .hits
        .iter()
        .find(|hit| hit.session_id == MAIN && hit.role == "user")
        .expect("user message hit");
    // The id the detail view gives the same message.
    let detail =
        freehand_parser::parse_detail_with_limit(&tree.session_dir(MAIN), Some(10_000)).unwrap();
    assert_eq!(hit.message_uuid, detail.messages[0].uuid);
    assert!(response
        .hits
        .iter()
        .any(|hit| hit.session_id == MAIN && hit.message_uuid == detail.messages[5].uuid));

    let tool = search("cargo test");
    assert!(tool
        .hits
        .iter()
        .any(|hit| hit.kind == "tool_use" && hit.tool_name.as_deref() == Some("bash")));
    assert!(!search("Planning the synthetic fix").hits.is_empty());
    assert!(search("Summarize the synthetic report")
        .hits
        .iter()
        .any(|hit| hit.session_id == HEADLESS));
    // Rewound messages, the context block, the trash and stray directories are not found.
    assert!(search("risky synthetic refactor").hits.is_empty());
    assert!(search("<environment>").hits.is_empty());
    assert!(search("Trashed synthetic prompt").hits.is_empty());
    assert!(search("Stray synthetic prompt").hits.is_empty());
}

#[test]
fn a_hidden_source_is_not_scanned_and_keeps_its_cache() {
    let tree = Tree::new();
    let cache = tree.root.join("app-data").join("index_cache.json");
    let shown = indexer::build_and_cache(&tree.paths, Some(&cache));
    assert_eq!(shown.stats_for(AgentFilter::All).total_sessions, 5);

    let mut hidden_paths = tree.paths.clone();
    hidden_paths.hidden_agents = vec![Agent::Freehand];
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

    // Showing it again reads every session from the cache.
    let again = indexer::load_or_build(&tree.paths, Some(&cache));
    assert_eq!(again.reparsed_files, 0);
    assert!(again.from_cache);
    assert_eq!(again.sessions.len(), 5);
}

#[test]
fn only_a_session_whose_files_changed_is_read_again() {
    let tree = Tree::new();
    let cache = tree.root.join("app-data").join("index_cache.json");
    let first = indexer::build_and_cache(&tree.paths, Some(&cache));
    assert_eq!(first.reparsed_files, 5);

    let unchanged = indexer::load_or_build(&tree.paths, Some(&cache));
    assert_eq!(unchanged.reparsed_files, 0);
    assert!(unchanged.from_cache);
    assert_eq!(unchanged.sessions.len(), 5);
    assert_eq!(
        unchanged
            .stats_for(AgentFilter::Freehand)
            .usage
            .total_tokens_including_cache,
        first
            .stats_for(AgentFilter::Freehand)
            .usage
            .total_tokens_including_cache
    );

    // The session goes on: its journal grows.
    let journal = tree.session_dir(TITLED).join("log").join("journal.jsonl");
    let mut file = fs::OpenOptions::new().append(true).open(journal).unwrap();
    file.write_all(&journal_bytes(&[
        event(
            4 * HOUR + 60 * SECOND,
            1,
            "user",
            json!({"text": "Describe the synthetic chart axes", "images": 0}),
        ),
        model_call(
            4 * HOUR + 62 * SECOND,
            2,
            json!(GPT),
            (350, 300, 0, 35, 0),
            json!({}),
        ),
    ]))
    .unwrap();
    drop(file);

    let grown = indexer::load_or_build(&tree.paths, Some(&cache));
    assert_eq!(grown.reparsed_files, 1);
    let titled = session(&grown, TITLED);
    assert_eq!(titled.title, "Describe the synthetic chart axes");
    assert_eq!(titled.usage.total_tokens_including_cache, 330 + 385);
    assert_eq!(titled.ended_at, T0 + 4 * HOUR + 62 * SECOND);
    assert!(grown
        .prompts
        .iter()
        .any(|prompt| prompt.text == "Describe the synthetic chart axes"));
}
