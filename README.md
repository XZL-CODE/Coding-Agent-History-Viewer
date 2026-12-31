<div align="center">

<img src="src-tauri/icons/icon.png" width="80" alt="" />

# Coding Agent History Viewer

**Search local coding agent sessions by project. Trace a decision back to the conversation and the patch.**

[Download for macOS or Windows](https://github.com/XZL-CODE/Coding-Agent-History-Viewer/releases/latest) · [Report an issue](https://github.com/XZL-CODE/Coding-Agent-History-Viewer/issues/new) · [简体中文](./README.zh-CN.md)

</div>

Why did we raise the retry limit from 3 to 5 last week? Even if you forgot which agent you asked, search for `retry_limit` once, then open the discussion and the edit in separate tabs.

![Illustration with sample data showing a Claude Code discussion and a Codex patch for the same project.](./docs/images/search-en.svg)

Works with **Claude Code, OpenAI Codex, Antigravity, Grok Build, DeepSeek Harness and Freehand**, including supported legacy Gemini CLI and Cursor CLI logs. Use any subset. Sessions that share a working directory appear under one project.

## Download and install

Open the [latest release](https://github.com/XZL-CODE/Coding-Agent-History-Viewer/releases/latest) and choose an installer under **Assets** by its filename ending.

| Platform | File | Choose this for |
| --- | --- | --- |
| macOS | `*_universal.dmg` | Apple Silicon and Intel Macs |
| Windows x64 | `*_x64-setup.exe` | Standard installation |
| Windows x64 | `*_x64_en-US.msi` | MSI deployment |

Skip `.sig`, `latest.json`, `.app.tar.gz` and source archives for a first install. The current installers lack OS code signing. Check the publisher and read the installation notes for that release.

## Find a past change

1. Launch the app on the machine that holds your logs. Choose a project folder or leave all sources selected to search across projects.
2. Press `⌘/Ctrl + K`, select **Session content** and enter a variable name, error fragment or phrase. Pick a result to jump to the matching message.
3. Open a second result in another tab. Expand tool calls to inspect commands and patches. If the text appeared only in tool output, open the session, expand that output and use `⌘/Ctrl + F`.

**No matches?** Clear source and folder filters, check that the source is enabled in Settings and press `⌘/Ctrl + R` to refresh. Session content search scans user messages, assistant replies, thinking summaries and tool inputs on demand. It skips tool results. If you moved your logs, expand **Technical reference** below to check the paths.

## Review usage and share a session

| Task | Where to go |
| --- | --- |
| Investigate a usage spike | In **Token usage**, filter by date, source, folder or model. Open a session to inspect individual calls. Costs are estimates. Refer to your provider for billing. |
| Send a session to a teammate | In **Export → Export sessions**, select one session and save it as Markdown. **Include tool calls & thinking** is on by default. Consider clearing it and check the text for code, secrets and local paths before sharing. |
| Read a teammate’s export | Use **External sessions → Import Markdown** for single-session exports from this app. Merged exports and arbitrary notes are unsupported. External sessions stay out of local usage totals. |

> **Privacy** Browsing and search leave original logs untouched. The index cache stays on your machine. The app does not upload your history. Automatic update checks contact GitHub and can be disabled in Settings. Remote images in local conversations may contact their hosts.
>
> **Before importing** The separate Claude Code session importer writes to the configured Claude projects folder (default `~/.claude/projects/`) after confirmation and can overwrite files with the same name. To read an exported Markdown file, use **External sessions**.

## Features

<details>
<summary>All features, filters and export options</summary>

- Filter the overview by **Claude Code / Codex / Antigravity / Grok Build / DeepSeek Harness / Freehand / All**. All is the default and the choice is persisted locally.
- **Token usage page**: a sidebar page in the spirit of ccusage that totals model-call tokens and estimated cost by day, week (from Monday), month or harness. Pick any number of harnesses (none means all), a date range, a folder and a model; one card per harness, a column chart stacked by harness, and a table with calls, uncached input, output, cache writes, cache reads, total tokens and cost that can split each row by model. Its numbers use the same deduplicated calls and prices as the overview. See the [Agent Note](.agents/notes/proposed/2026-12-09-token-usage-report.md).
- **Choose the sources shown**: "Manage" beside "Folder source" in the sidebar opens a list where you tick the sources to show; sources with no data found on this machine are marked. The Sources tab in Settings has the same switch on each source. A change applies at once, with nothing to save. A turned-off source is not scanned and leaves every source filter, badge, All total, folder list, search, export and the token usage page; turning it back on restores it from the index cache. At least one source stays on. See the [Agent Note](.agents/notes/proposed/2026-12-09-hidden-sources.md).
- Browse projects, prompts, and sessions by working directory. In All mode, an identical `cwd` is one project.
- View recent prompts, global and folder search, full conversations, Markdown, tool calls, and thinking content.
- **Full-text conversation search**: beyond prompts, scan assistant replies, thinking summaries, and tool-call inputs on demand; hits jump to the exact message with keywords highlighted. No index is built or written.
- **Session view**: assistant replies, thinking and sub-agent reports / plans render as Markdown with syntax-highlighted code; bold and strikethrough next to CJK punctuation and single line breaks show as intended; Codex follow-up suggestions appear as "↪" chips and links to local files show their path on hover. A "Markdown / Raw" switch at the top is remembered; user messages and command output always stay raw. Next to it, "Standard / Wide / Extra wide" sets the content width (up to 1152 px, up to 1440 px, or the full window), is remembered and applies to external sessions too; when the window is too narrow for a choice to make a difference, that choice is dimmed and its tooltip says so, and the user-turn outline shows only when the content area is wide enough. Code blocks, commands, diffs and patches wrap long lines instead of scrolling sideways. Bash/Edit/Write/Read/TodoWrite and Codex apply_patch calls render semantically (commands, line diffs, patches, checklists); in-conversation find, a user-turn outline (plain-text previews), expand/collapse all. Only the messages near the visible area are rendered, so sessions with tens of thousands of messages still scroll, jump and search smoothly (see the [Agent Note](.agents/notes/proposed/2026-12-31-long-session-rendering.md)). What Claude Code writes into a session itself (context summaries, image notes, skill text, background task notices, the automatic "continue" after a usage limit resets) is marked "System": it is not a user turn and does not count towards prompts or cost per turn. Messages you send while Claude is working count as user messages (see the [Agent Note](.agents/notes/proposed/2026-12-31-claude-message-attribution.md)).
- **Session tabs**: each session opens in its own tab, so several can stay open side by side. The tab strip starts with a fixed "Browse" tab that holds home, folders, search, token usage, export and the external session list, working as before; opening a session from a list, a prompt card or a search result adds a tab, or switches to it if it is already open, and a search result jumps to the matching message with the find box filled. External sessions open in tabs too. Each tab remembers its reading position, find query and which tool blocks are expanded; the five most recently viewed session tabs stay rendered so switching is instant, and older ones re-render and return to where you were. Close a tab with × or a middle click, or right-click for "Close other tabs" and "Close tabs to the right"; navigating from the sidebar, the search box or inside Browse switches back to Browse. Tabs are restored the next time the app starts (except temporary external sessions that are gone). The tab strip is hidden while only Browse is open. See the [Agent Note](.agents/notes/proposed/2026-12-16-session-tabs.md).
- **Per-session tokens and cost**: sort sessions by newest, cost, messages, or duration; calls copied by fork/resume count only in the original session, so session totals add up to the global totals.
- **In-session token usage details**: the session view has a collapsible "Token usage details" panel: five stat tiles (total / cost / input / output / cache hit rate, with average context per call, average cost per turn, sub-agent share, the 5-minute / 1-hour cache-write split and the saving versus no caching), token and cost mix bars, a stacked per-call chart in call order (click a bar to jump to the message; above 400 calls each bar covers a few neighbouring calls and shows the largest) and, for sessions with several models or reasoning efforts, a per-model table with one row per effort; the output tile and the tooltips show the reasoning effort. Every assistant message carries a context / output / cost chip for its call, and the outline shows tokens and cost per user turn.
- **Export sessions**: the Export sessions tab of the sidebar's Export page lists the sessions of every folder, newest first (filter by source and folder); tick the ones to export. A folder page opens on its Sessions tab, where Export sessions turns the rows into checkboxes too, and Export session at the top of a session exports that session. A single session becomes one Markdown file you can send as is, which also opens under External sessions; several can go into one merged file with a table of contents or one file per session plus an index.md. The export options open next to the button; Include tool calls & thinking is ticked by default, with a note that it may carry file contents and command output. Single and batch exports parse without the display clip, so long tool results are kept whole. See the [Agent Note](.agents/notes/proposed/2026-12-13-export-sessions-ux.md).
- **Export prompts**: the Export prompts tab of the Export page writes prompts for a date range, a folder and a grouping (by folder, by day or as a timeline) to one Markdown file, with a preview first.
- **Import Claude Code sessions**: bring a zip packed by Claude Code on the web (claude.ai/code) into the local projects directory, then browse, search and export those sessions like local ones. A read-only plan classifies every session as add / update / skip / conflict first; conflicts are resolved one by one with "keep local" or "overwrite with import"; the cloud `/home/user/<repo>` can be mapped to a local folder and the mapping is remembered. See [Importing Claude Code sessions](#importing-claude-code-sessions).
- **External sessions (read someone else's exported Markdown)**: import a single-conversation Markdown file that someone else exported with this app from the sidebar's "External sessions" page and read it in the same session view. The detailed and brief exports of one session merge into one entry with a "Full / Dialogue only" switch. Imports last only for the current run unless you click "Keep", which copies them into the app's data directory; nothing is written to `~/.claude` or `~/.codex`, and external sessions stay out of stats and search. See [External sessions](#external-sessions).
- **Session view additions**: tool outputs that Claude Code persisted to a file (`<persisted-output>`) can be expanded in full on demand and are inlined in exports; files referenced with @ or uploaded show as a collapsed "Attachment" block; thinking blocks that carry only a signature are hidden.
- **Time range and activity calendar**: scope the overview to all time, last 7 / 30 days, this month, or a custom range; a calendar heatmap fills in days without records.
- **Overview contents**: the overview runs from the summary numbers through the activity calendar and folders, time distribution and token usage & cost to recent prompts; from about 900 px of main area a contents list on the right jumps to each section and highlights the one in view.
- Preserve the Claude Code, Codex, Antigravity, Grok Build, DeepSeek Harness or Freehand identity on prompts, sessions, and exports.
- Compare activity, model and CLI versions, normalized tokens, cache hit rate, and estimated cost.
- Stream JSONL line by line, scan files in parallel, and reuse a per-file `mtime` cache. The index builds on a background thread with live progress; refresh re-parses only changed files, and a full rebuild lives in Settings.
- Search is its own route so the back button returns to results; window position and size are remembered; drag the sidebar's right edge to widen it (220–520 px, remembered; double-click resets), and with up to five sources shown they fit on one row with All from about 510 px, while six sit in four columns on two rows from about 470 px (narrower, they sit in two columns, All taking its own last row when an even number of sources is shown); the theme can follow the system.
- **In-app updates**: checks GitHub for a newer version at startup and on every hour while the app is open (can be turned off in Settings) and shows it in the toolbar; "Update now" downloads it, verifies its signature, installs it and reopens the app. See [In-app updates](#in-app-updates).
- Any one product is enough to build the index (for example, only Freehand); a product whose data directory is missing does not stop the others from loading.

</details>

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| ⌘/Ctrl + K | Focus the search box |
| Esc | Clear the search and go back / close Settings |
| ⌘/Ctrl + R, F5 | Incrementally refresh local data |
| ⌘/Ctrl + , | Open Settings |
| ⌘/Ctrl + F (in a conversation) | Find in conversation; Enter / Shift+Enter move between hits |
| ⌘/Ctrl + 1–9 | Switch tabs: 1 is Browse, 9 is the last tab |
| Ctrl + Tab, Ctrl + Shift + Tab | Next / previous tab |
| ⌘/Ctrl + W | Close the current session tab; on macOS, closes the window when only Browse is left, and ⇧⌘W closes the window |

## Technical reference

<details>
<summary>Data locations, format support, accounting rules, imports and privacy</summary>

## Data paths and precedence

Claude Code defaults to `~/.claude/history.jsonl`, `~/.claude/projects/**/*.jsonl`, and `~/.claude/sessions/*.json`. Legacy `historyFile`, `projectsDir`, and `sessionsDir` settings override individual paths; otherwise paths derive from `claudeDataDir`, then `~/.claude`. `importPathMappings` stores the cloud-to-local folder pairs confirmed during session imports; they can be removed in Settings.

Codex reads:

```text
<CODEX_ROOT>/history.jsonl
<CODEX_ROOT>/sessions/YYYY/MM/DD/rollout-*.jsonl
<CODEX_ROOT>/archived_sessions/*.jsonl
```

`CODEX_ROOT` precedence is explicit `codexDataDir`, then `CODEX_HOME`, then `~/.codex`.

Antigravity reads below `<GEMINI_ROOT>`, the explicit `geminiDataDir` or else `~/.gemini`, which Antigravity CLI and Gemini CLI share:

```text
<GEMINI_ROOT>/antigravity-cli/history.jsonl
<GEMINI_ROOT>/antigravity-cli/brain/<conversation id>/.system_generated/logs/transcript_full.jsonl   (else transcript.jsonl)
<GEMINI_ROOT>/antigravity-cli/cache/last_conversations.json
<GEMINI_ROOT>/tmp/<project>/chats/session-*.jsonl | session-*.json
<GEMINI_ROOT>/tmp/<project>/chats/<parent session id>/<sub-agent session id>.jsonl
<GEMINI_ROOT>/tmp/<project>/.project_root, <GEMINI_ROOT>/projects.json
```

Grok Build reads three roots, each of which can be overridden in Settings:

- `<GROK_ROOT>`: `grokDataDir`, then `GROK_HOME`, then `~/.grok`
- `<CURSOR_ROOT>`: `cursorDataDir`, then `~/.cursor` (on Linux also `~/.config/cursor`)
- `<APP_DATA>`: `cursorAppDataDir`, then `Cursor` in the system's app data directory (macOS `~/Library/Application Support/Cursor`, Windows `%APPDATA%\Cursor`, Linux `~/.config/Cursor`); the rename kept the directory name

```text
<GROK_ROOT>/agent-host/sessions/<session id>/{meta.json,usage.json,session.sqlite}   Grok Build TUI 2.x
<GROK_ROOT>/sessions/<encoded cwd>/<session id>/{summary.json,chat_history.jsonl,usage.json}   Grok CLI 1.x
<GROK_ROOT>/sessions/<encoded cwd>/prompt_history.jsonl   prompt history of both versions
<APP_DATA>/User/globalStorage/state.vscdb   desktop app sessions and messages
<APP_DATA>/User/workspaceStorage/*/workspace.json, state.vscdb   folder each desktop session belongs to
<CURSOR_ROOT>/chats/<md5 of cwd>/<session id>/store.db   old Cursor CLI
<CURSOR_ROOT>/projects/<slug>/agent-transcripts/, <GROK_ROOT>/agent-host/projects/<slug>/agent-transcripts/   only for sessions no database holds
```

DeepSeek Harness reads below `<DSH_ROOT>`: `dshDataDir`, then `DSH_HOME`, then `~/.dsh`:

```text
<DSH_ROOT>/sessions/--<encoded cwd>--/<session id>/session.v4.jsonl.zstd   (or session.v4.jsonl when compression is off)
<DSH_ROOT>/profiles/<name>/sessions/...   the same layout, when a profile keeps its own sessions
```

When a session directory still holds older generations (`session.jsonl`, `session.v3.jsonl.zstd`, …), only the highest version is read.

Freehand reads below `<FREEHAND_ROOT>`: `freehandDataDir`, then `FREEHAND_HOME`, then `~/.freehand`. Only `sessions/` is read, one directory per session:

```text
<FREEHAND_ROOT>/sessions/<session id>/session.json   working directory, selected folder, creation time, title, worktree branch
<FREEHAND_ROOT>/sessions/<session id>/log/journal.jsonl   the whole conversation and each model call's usage
<FREEHAND_ROOT>/sessions/<session id>/log/outputs/   each command's full output
<FREEHAND_ROOT>/sessions/<session id>/config.json, .state/meta.json   reasoning effort, CLI version
<FREEHAND_ROOT>/sessions/<session id>/task.md   the task of a headless run (freehand -p)
<FREEHAND_ROOT>/sessions/<session id>/transcript.json   only a fallback when a command's output file is missing
```

`trash/` (deleted sessions), `trace/` and credentials are not read.

Settings has three tabs (Sources, Index & import, Updates) with a fixed header and footer. The Sources tab has one card per product holding its switch, the configured data directory, and the resolved paths with whether each exists; a turned-off source collapses to one line and is stored in `hiddenAgents`. Source switches apply at once. After editing a data directory or removing an import mapping the footer shows that there are unsaved changes, and Save writes them and rebuilds the index. Existing Claude-only settings remain valid. The bundle identifier stays `com.xzl.cchistoryviewer` so existing application settings are retained.

## Codex compatibility

- `session_meta` supplies session ID, `cwd`, CLI version, and client source; the latest `turn_context` supplies the active model.
- Current user prompts come from `history.jsonl` and `event_msg.user_message`, associated through `session_id` and `session_meta.cwd`. Newer Codex releases with paginated history no longer write `user_message`; their prompts come from `event_msg.item_completed` records whose item is a `UserMessage` (text inputs joined as written, an image block when images are attached, `[Image]` for an image-only message), and count as event prompts too.
- A fully legacy rollout falls back to `response_item` records with `role=user`. If one file changes format mid-stream, sanitized legacy prompts before the first event are retained, while `event_msg.user_message` becomes canonical from that point onward. Developer/system messages and injected `AGENTS.md`, `environment_context`, or `codex_internal_context` content are excluded, as is the record whose first line is `Side conversation boundary.` that starts a `/side` conversation; the label parts Codex puts around attached images and audio (`<image name=[Image #1] path="…">`, `<image>`, `</image>` and the audio equivalents) are dropped.
- When you edit (rewind to) an earlier message, Codex leaves the original file alone and starts `rollout-<time>-<session id>_<file id>.jsonl` with the same session ID. It holds only what follows the edit and points to the earlier file in `session_meta.history_base`; a forked session likewise stores only what follows the fork. The session view, exports and conversation search follow that pointer and join the files, so they match the conversation Codex currently shows. Turns replaced by an edit are left out of the session view but stay in the prompt list, and their usage still counts toward the session.
- Assistant messages and function/custom tool calls come from `response_item`. Unknown events are ignored.
- Old rollouts containing only `session_meta` and `response_item` remain readable without model or token data.
- The `ts` field in `history.jsonl` accepts Unix seconds or milliseconds. One malformed JSONL line does not abort the file or index.
- Automatic subagent prompts and sessions are excluded from default prompt/session statistics, while their actual model calls remain in token usage under the subagent `cwd` and roll up into the root conversation like Claude sub-agents: a sub-agent's `session_meta.session_id` is the root thread's ID, and older rollouts without it name their parent in `parent_thread_id`, followed up to the root. The root's own rollout stays the listed session and keeps its `history.jsonl` prompts even when a sub-agent finishes later. See the [Agent Note](.agents/notes/proposed/2026-12-01-codex-subagent-usage.md).

Codex JSONL is streamed rather than loaded as a whole, including histories larger than 1 GB, while files continue to be scanned in parallel.

## Antigravity compatibility

Antigravity covers Antigravity CLI (`agy`) and the Gemini CLI it replaced; the session's source reads `antigravity-cli` or `gemini-cli`, and the resume command follows it (`agy --conversation <id>` / `gemini --resume <id>`). Only plain-text files are read: the Antigravity IDE and desktop app, and the CLI's SQLite and protobuf files, are out of scope. See the [Agent Note](.agents/notes/implemented/2026-11-20-antigravity-source.md).

- **Antigravity CLI**: each line of the transcript is one step. `USER_INPUT` is the prompt (only the `<USER_REQUEST>` block; the injected local time and model-change notes are dropped), `PLANNER_RESPONSE` is one model call with its reply, thinking, tool calls, model and tokens, and the `GENERIC` steps after it are the tool results, paired with the calls in order. Reminders in `SYSTEM_MESSAGE` are hidden; a report a sub-agent sends back shows as a `subagent` result. `transcript_full.jsonl` keeps tool arguments typed; `transcript.jsonl`, which JSON-encodes every argument value, is used only when the full one is missing.
- **Working directory**: transcripts carry none. It comes from `history.jsonl` (by conversation ID, else a line with the same prompt text within five minutes, since a conversation's first input is logged before it has an ID), then `cache/last_conversations.json`; a sub-agent inherits its parent's. A conversation found nowhere (some `agy -p` runs) has no folder.
- **Sub-agents**: an Antigravity CLI conversation that opens with a message from another conversation, and a Gemini CLI session with `kind: subagent`, are sub-agents. They are not listed as sessions or prompts; their calls roll up into the parent session.
- **Gemini CLI**: sessions are replayed the way Gemini CLI loads them: the header line, message lines (same ID replaces), `$set` (a `messages` array replaces all), `$patch` (content, tool results, removals, reordering) and `$rewindTo`; an older `session-*.json` is one whole document. Injected `<session_context>` / `<hook_context>` turns are not prompts. The project path comes from `.project_root` or `projects.json`; a directory still named by the SHA-256 of the path is matched against every known working directory.

## Grok Build compatibility

Grok Build is the Cursor product family under its new name. A session's source reads `grok-tui` (Grok Build TUI 2.x), `grok-cli` (Grok CLI 1.x), `grok-desktop` (the desktop app, formerly Cursor) or `cursor-cli` (the old Cursor CLI that was not switched over); the resume command is `grok --resume <id>` for the TUI and Grok CLI and `cursor-agent --resume <id>` for the Cursor CLI, and desktop sessions offer none. See the [Agent Note](.agents/notes/proposed/2026-12-03-grok-build-source.md).

- **Read-only SQLite**: the TUI 2.x, desktop app and Cursor CLI keep conversations only in SQLite. Databases are opened read-only, with `immutable` as the fallback when the running app holds a lock; nothing is written or copied, only the keys a conversation needs are read, and checkpoints and code-block diffs are not.
- **Message blobs**: the TUI 2.x, newer desktop sessions (which keep only `conversationState`) and the Cursor CLI store messages as JSON blobs whose order is kept in the session's root node (protobuf); only the root's message-order field is parsed, and tool results pair with their call by `toolCallId`. A TUI session whose root yields no messages is read in the order its own blobs were written.
- **Older desktop sessions**: messages are `bubbleId:<session>:<message>` rows read in the order `fullConversationHeadersOnly` or the `composerConvHeaders:*` chunks list; bubbles listed nowhere are copies and are skipped. Still older versions inline messages in `conversation`. Sessions without any message (empty drafts) are not listed.
- **User messages**: only the text inside `<user_query>` counts; injected rules, open files and other context blocks are not prompts. A transcript's `<timestamp>` tag gives the send time to the minute. Desktop sessions that keep only `conversationState` have no per-message times, so a message without one takes the previous message's time (the session start for the first).
- **Working directory**: the session's own record first (the TUI's `meta.json`, Grok CLI's `summary.json` or its directory name, the desktop session's workspace fields); else the prompt history, the desktop window the session was started in (`workspaceStorage`), the Cursor CLI directory (the md5 of the path, matched against known working directories), the transcript directory's slug, and finally the parent session's.
- **One session, counted once**: a session found in a database comes from the database; agent transcripts only fill in sessions no database holds or whose messages cannot be read.
- **Sub-agents**: desktop sub-agents are named by the parent's `subagentComposerIds` or the child's `subagentInfo.parentComposerId`; Grok CLI sub-agents by the kind and parent ID in their `summary.json`. They are not listed as sessions or prompts, and their calls roll up into the parent.
- **Incremental index**: TUI, Grok CLI and Cursor CLI sessions change when the mtime or size of their directory's files does. The desktop app's `lastUpdatedAt` moves only when the user sends a message, so each desktop session is fingerprinted by a hash of its `composerData` row; only changed sessions are reparsed, in batches that share one database connection.

## DeepSeek Harness compatibility

A DeepSeek Harness session is an append-only event log: a header line (`type: "session"` with the session ID, working directory, creation time and parent session), then one event per line. It is zstd-compressed with the header in its own frame and one frame per append batch; frames are decoded one by one with a pure-Rust decoder, and a torn last frame (a write in progress) keeps the complete lines before it. The session's source reads `dsh`; there is no documented way to resume a session by ID, so none is offered. See the [Agent Note](.agents/notes/proposed/2026-12-09-deepseek-harness-source.md).

- **Prompts**: `user/message` events whose `source.kind` is `user` (typed) or `schedule` (the user's scheduled input). Every other kind is injected context and stays hidden; a report a sub-agent sends back shows as a `subagent` tool result. There is no separate prompt history file.
- **Calls**: each `assistant/message` is one model call with its reply, reasoning, tool calls (arguments parsed from their JSON string), model and usage; `tool/result` events pair with their call by `toolCallId`. A call that was retried (`assistant/attempt` followed by `llm/retry-started`) counts its usage separately. The model comes from the message, else from the latest `request/context` or `request/header`, which also gives the reasoning effort.
- **Forks**: history copied into a fork ends at `session/end-seed` (`inherited: true`); those prompts and calls belong to the original session and show greyed out in the fork's usage details.
- **Sub-agents**: sessions whose header says `origin: subagent` or `side` and names a `parentSession` are not listed as sessions or prompts; their calls roll up into the root session, nested ones included.
- **Incremental index**: a session log changes when its mtime or size does.

## Freehand compatibility

Freehand is Microsoft Research's open-source agent harness (the `freehand` command). Each session is a directory below `sessions/`, and the conversation is read from `log/journal.jsonl`: one `{ ts, turn, kind, … }` record per line. The session's source reads `freehand`, the resume command is `freehand --resume <ID>`, and Freehand has no sub-agents. See the [Agent Note](.agents/notes/proposed/2026-12-13-freehand-source.md).

- **Sessions**: a directory is a session when it has a `session.json`, and its name is the session ID; one that never received a message is not listed. The folder is `session.json`'s `project` (the selected folder), else `cwd`. A worktree session shows `worktree.branch`; other sessions show no branch. The CLI version is `.state/meta.json`'s `version`. A session starts at `created` and ends at its last record.
- **Prompts**: `kind: user` records. The `<context>…</context>` block Freehand puts before the first message is dropped only at the very start; the same tags inside the text stay. Messages queued or steered in while the model worked (`queued`, `steered`) are prompts too; `context_only` records (output shared with `!command`) show as user messages but are not prompts. A headless run's task is not journaled: it is read from `task.md` as the first prompt, timed at the session's creation. A session without a prompt (an image-only message, say) is titled by `session.json`'s `title`.
- **Calls**: a turn is `reasoning` (the thinking summary, shown as a thinking block), `model_call` (one model call and its usage), `assistant` (the reply), `tool_call`, `tool_result`. Each `model_call` counts as one call, context-compaction calls (`purpose: "compaction"`) included; the model is the record's `model`, else `request_model`, and the reasoning effort is `config.json`'s `reasoning_effort`.
- **Tool output**: a `tool_result` records the absolute path the output file had on the machine that ran the session. That path is never opened: its file name is looked up under this session's `log/outputs/`, the leading `$ <command>` line is dropped, and `[exit 0, 0.5s]` or `[killed (timeout), 30.0s]` is appended. A fork keeps using the original session's output files, so a path that names another session is looked up in that session's directory beside this one first. Only when the file is missing is the same call's output taken from `transcript.json` (the model's context, which the model can edit and where long output is already cut). Arguments that do not parse (journals from before 0.1 cut long ones short) are shown as written.
- **Rewinds**: `rewind` takes back message number N and everything after it (messages queued while the model worked are not counted). Rewound messages are not shown and are not prompts; the tokens they cost still count.
- **Forks**: `/fork` copies the original session's whole journal into the new one. Records older than the new session's creation time are inherited: they are shown, their prompts are not listed again, and their model calls are the original's own, counted there only and greyed out in the fork's usage details.
- **Incremental index**: a session changes when the mtime or size of `session.json`, `config.json`, `task.md`, `log/journal.jsonl` or `.state/meta.json` does.

## Domain and filtering invariants

The normalized model uses `agent = claude | codex | antigravity | grok | deepseek | freehand` and `origin = history | conversation | both`. `origin` describes where a prompt was observed, not which product produced it. Agent identity is part of every stable ID, session route, deduplication key, and cache key. Equal session IDs or prompt text from different products never collide or deduplicate.

For the All filter, prompt count, session count, and every normalized token component equal the sum of the shown products; a source turned off in Settings is not scanned and counts nowhere. Project count is the set union of `cwd` paths. Merged project navigation never removes the agent identity from its prompts and sessions.

## Token accounting

The unified fields are `uncachedInput`, `cacheRead`, `cacheCreation`, `cacheCreation1h`, `output`, and `reasoningOutput`.

```text
totalTokensIncludingCache = uncachedInput + cacheRead + cacheCreation + output
```

`reasoningOutput` is a subset of `output`, and `cacheCreation1h` (the part of `cacheCreation` billed at the 1-hour tier, Claude only) a subset of `cacheCreation`; neither is added again.

Claude maps `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, and `output_tokens` directly to the first four fields; `cacheCreation1h` comes from `cache_creation.ephemeral_1h_input_tokens` (0 when absent, clamped to `cacheCreation`).

For Codex, only each `token_count.info.last_token_usage` is added; cumulative `total_token_usage` is ignored:

```text
uncachedInput = input_tokens - cached_input_tokens
cacheRead = cached_input_tokens
cacheCreation = 0
cacheCreation1h = 0
output = output_tokens
reasoningOutput = reasoning_output_tokens
```

Antigravity CLI `input_tokens` excludes cache reads, and `output_tokens` already includes thinking without splitting it out:

```text
uncachedInput = input_tokens
cacheRead = cache_read_tokens
output = output_tokens
reasoningOutput = 0
```

Gemini CLI `tokens.input` includes the cached part, and thoughts and tool-use prompt tokens are counted beside it (`total = input + output + thoughts + tool`):

```text
uncachedInput = input - cached + tool
cacheRead = cached
output = output + thoughts
reasoningOutput = thoughts
```

Grok Build TUI 2.x and Grok CLI 1.x record usage per turn and model in `usage.json`; `inputTokens` includes cache reads and writes and `outputTokens` includes reasoning:

```text
uncachedInput = inputTokens - cachedReadTokens - cacheCreationTokens
cacheRead = cachedReadTokens
cacheCreation = cacheCreationTokens
output = outputTokens
reasoningOutput = reasoningTokens
```

Per-call usage is not stored, so for these sessions each bar of the detail chart is one model in one turn and the usage chip sits on the turn's last assistant message. The cost Grok CLI 1.x records (`costUsdTicks`, 10^10 = 1 USD) is used as is; sub-agent usage is already in the parent's record and is not counted again.

Desktop, Cursor CLI and transcript-only sessions have no usable token record (the desktop app's `tokenCount` has an unclear meaning and is ignored), so their usage is estimated from what is stored locally. Estimated values are tagged "Estimated" in the overview, session list, usage panel and message chips, and totals that include estimates say so. See the [Agent Note on Grok Build usage](.agents/notes/proposed/2026-12-03-grok-build-usage.md).

- **Calls**: each run of assistant output that ends in a tool call or a reply is one model call.
- **Input**: the context at the start of the turn plus what earlier steps of the turn added. The turn's starting context is the `contextWindowStatusAtCreation.tokensUsed` recorded with the user message when present; otherwise the fixed overhead (system prompt and tool definitions from the session's `promptTokenBreakdown`, else the median of sessions from the same source, else of all Grok Build sessions) plus an estimate of the earlier messages.
- **Output**: an estimate of the reply, visible thinking and tool-call arguments.
- **Characters to tokens**: about 1 token per CJK character and per 4 other characters, calibrated with the character and token counts in `promptTokenBreakdown` when a session has one. No tokenizer is bundled.
- **Cache**: inferred as a prefix cache. The part of a call already present in the previous call is a cache read; the new part is a cache write (when the model has a cache-write price) or uncached input; after a gap of more than 5 minutes the whole prompt misses.
- **Error**: estimates cannot see what the service injects or hidden thinking, so a single session can be off by several times; sessions with a recorded context size are much closer.

DeepSeek Harness `usage` counts are disjoint: `inputTokens` is only the uncached input, cache reads and writes are separate, and `outputTokens` includes reasoning:

```text
uncachedInput = inputTokens
cacheRead = cacheReadTokens
cacheCreation = cacheWriteTokens
output = outputTokens
reasoningOutput = reasoningTokens
```

A Freehand `model_call` is the opposite: `input_tokens` includes cache reads and cache writes, and `output_tokens` includes reasoning:

```text
uncachedInput = input_tokens - cached_tokens - cache_write_tokens
cacheRead = cached_tokens
cacheCreation = cache_write_tokens
output = output_tokens
reasoningOutput = reasoning_tokens
```

Codex `input_tokens` already includes cached input. Copied fork/resume/sub-agent usage is removed with a stable event fingerprint independent of file path, a new session ID, and the line timestamp, which Codex rewrites when it copies history (turn id + cumulative usage + the call's usage; older records without those fields fall back to the line timestamp). Cache hit rate is `cacheRead / (uncachedInput + cacheRead)` and displays “—” for a zero denominator.

Per-session usage follows the same deduplication: sessions are visited in start-time order and each call counts in the first session that recorded it, so fork/resume copies stay with the original session and sub-agent calls roll up into their parent session (for Codex, the root conversation). Session totals therefore add up to the global totals.

The session view's "Token usage details" panel shares that attribution: the index remembers which session owns each unique call, the detail lists every call the session owns (sub-agent transcripts included), and the per-call and per-model token sums equal the session total in the header. The chip on an assistant message comes from that record itself: a Claude call is written as one record per content block and only the first carries usage; a Codex `token_count` event lands on the nearest earlier model-output message (tool results excluded). Calls copied in by resume/fork that belong to another session are greyed out and excluded from every number. Cache saving = cost with every input token at the uncached rate − estimated cost, negative when cache writes outweigh reads.

Sessions with sub-agents get a "By sub-agent" table: one row per sub-agent file (Claude `subagents/**/agent-<id>.jsonl`, a Codex sub-agent rollout, an Antigravity / Gemini CLI sub-agent session) with its name, type, calls, tokens, estimated cost and share of the session, most tokens first, folded after 10 rows. Name and type are shown as recorded: Claude's `agent-<id>.meta.json` `description` / `agentType`, Codex's `agent_nickname` / `agent_role` (or the source, such as `review`), else the sub-agent's id. The tool card that started a sub-agent shows its tokens and cost, and clicking a row jumps to that card. A card is tied by what the records say: a Claude Agent / Task result's `agentId` or `meta.json`'s `toolUseId`, a Workflow result's `runId` (the card totals every agent of that run), a Codex `spawn_agent` output's `agent_id` (multi-agent V1) or `task_name` matching the sub-agent's `agent_path` (V2). Sub-agents no call names, and nested ones, appear only in the table. The call chart, per-turn outline numbers and message chips still leave sub-agents out. See the [Agent Note](.agents/notes/proposed/2026-12-01-subagent-usage-breakdown.md).

The panel also shows each call's reasoning effort as recorded (`low` / `medium` / `high` / `xhigh` / `max`, plus `minimal` for Codex): Claude Code's top-level `perTurnEffort` on an assistant record, falling back to `effort`; Codex's `turn_context.effort`, shared by every call in that turn. Records from older versions carry no effort and show "not recorded"; no default is guessed. Antigravity records no effort field either: the level is part of the model name (`gemini-3.8-flash-low`), which is shown as recorded. The effort appears in the message chip and call chart tooltips and on the output tile (with per-effort call counts, sub-agents included, when a session mixes efforts), and the per-model table splits each model by effort. Effort does not enter the cost estimate.

## Cost, cache, and privacy

Codex cost is labelled an **API-equivalent estimate**. It is a reference conversion using reliably matched OpenAI API token prices, not an actual ChatGPT/Codex subscription charge, allowance, or credit balance. Unknown models display “—”; combined totals include known estimated cost and disclose how many tokens have unknown pricing. Antigravity calls are priced at API list prices for the models Antigravity CLI offers: Gemini 4 Neon, Carbon, Argon, Hydrogen and Gemini 3.8 Flash at [Gemini API](https://aistudio.google.com/docs/pricing) standard prices (not introductory ones, checked on 2026-11-26), and Claude models from the Claude table; this is not actual Google AI subscription spend. GPT-OSS 120B and other models without a published price show “—”. See the [Agent Note on Gemini pricing](.agents/notes/proposed/2026-11-26-gemini-pricing.md). Built-in Claude and Codex rates were checked on 2026-12-01 against [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing) and [OpenAI API pricing](https://developers.openai.com/api/docs/pricing), covering GPT-6.x, GPT-5.6 Terra / Luna, Claude Fable 5.2 and Haiku 5.5; GPT-6.3 Astra (at the same rates as GPT-6.2 Astra) and GPT-5.6 Sol were added from the OpenAI pricing page on 2026-12-16. OpenAI models over 272K input tokens cost 2× input and 1.5× output; Claude Haiku 5.5 prompts over 100K tokens (cache reads and writes included) cost 5×. OpenAI cache writes are not priced because Codex records none.

Claude cache writes are priced by tier: 5-minute at 1.25× the input rate, 1-hour at 2×; records without the split count as 5-minute.

Grok Build calls with a recorded cost (Grok CLI 1.x) use it. The rest are priced at the per-million-token prices (input / cache write / cache read / output) on Grok Build's own "Models & pricing" page, read on 2026-12-03 with its GPT-6.3 Astra row read on 2026-12-16 (the page carries no date): the included models (Composer, Grok) and the current and older third-party models it lists. Model names lose their effort, thinking and date suffixes first, and fast calls use the page's (Fast) rows. Models without a cache-write price bill cache writes as input. Teams' Token Rate, the data-residency uplift and Max Mode are not included. The result is an API-equivalent estimate, not what a subscription actually charges. Two cases use an approximate price and are tagged "Approx. price": Auto (`default`) without a recorded actual model is priced as Composer 2.5, and a fast call on a model without a (Fast) row uses the normal row. Models the page does not list (older Composer versions, the GPT-5 series, Qwen3 Max, …) show "—" like other unknown models.

DeepSeek Harness calls to DeepSeek's own models are priced at the [DeepSeek API](https://api-docs.deepseek.com/quick_start/pricing) list prices, read on 2026-12-09, always at the peak (standard) rate: off-peak calls are actually billed at half price. DeepSeek V4.1 Flash (`deepseek-flash`, and the older names `deepseek-v4-flash` and `deepseek-v4.1-flash`) costs $0.30 / $0.006 / $1.20 per million uncached input / cache-hit / output tokens; `deepseek-v4-pro` costs $1.32 / $0.044 / $3.96. DeepSeek bills no cache writes, so any reported are priced as uncached input. Claude, OpenAI and Gemini models reached through other providers use their own tables.

Freehand calls are priced from the Claude, OpenAI, Gemini and DeepSeek tables above by the model that ran, not by the `cost_usd` the journal records, so every source's cost is measured the same way; long-context rates apply per call. A model name first loses its `provider/` and gateway prefix and its `@…` and `:…` suffixes (`my-gateway-claude-opus-5-5` is priced as `claude-opus-5-5`). Models in no table show “—”.

Cache schema **v10** (v10 adds the Grok Build source and the estimated / recorded-cost usage flags, so the first launch after upgrading rebuilds the index once) is agent-aware and stores per-file parsed results keyed by product and file identity. Unchanged `mtime` and file-length fingerprints are reused; changed, added, removed, reconfigured, or old-schema entries are rebuilt; Grok Build session directories and desktop sessions use their own fingerprints (see [Grok Build compatibility](#grok-build-compatibility)), and so do Freehand session directories (see [Freehand compatibility](#freehand-compatibility)). The cache lives in this application's data directory and may contain derived prompt text, summaries, and usage.

The index builds on a background thread and reports progress while other queries wait for the same build. The toolbar refresh and ⌘/Ctrl+R re-parse only files whose fingerprint changed; the full rebuild in Settings ignores the cache. The previous index stays available while a rebuild runs.

Full-text conversation search builds no index: each search streams the session files in the current scope in parallel, prefilters raw lines with a case-insensitive byte search, and parses only matching lines. It covers user messages, assistant replies, thinking summaries, and tool-call inputs; tool results (file contents, command output) and injected developer/system or `AGENTS.md` context never match. Grok Build conversations live in databases, DeepSeek Harness logs are compressed and a Freehand session is a directory, so their messages are matched one by one as the detail view shows them, covering the same user messages, replies, thinking and tool-call inputs. Every keyword must appear in the same message. At most 20 hits per session and 300 in total are returned, with a notice when results are truncated.

The application does not read Codex `auth.json`, does not use private Codex SQLite tables as its primary source, reads no Antigravity credentials, SQLite or protobuf files, opens Grok Build's SQLite databases (`session.sqlite`, `state.vscdb`, `store.db`) read-only and reads only the keys a conversation needs, reads no Grok Build credentials and calls no Grok Build account API, reads only DeepSeek Harness session logs (no lock file, configuration or credentials), reads only Freehand's `sessions/` (not `trash/`, `trace/` or credentials), makes no history upload or telemetry request, never writes under `~/.gemini`, `~/.grok`, `~/.cursor`, `~/.dsh`, `~/.freehand` or the desktop app's data directory, and never deletes data under any product's root. The only write into `~/.claude` is a session import the user confirmed, which touches only session files below `projects/<dir>/`, overwrites same-named files and never deletes anything. Beyond that it writes only its own settings, index cache, window state, Markdown files explicitly exported by the user, external-session Markdown the user chose to keep (inside the app's data directory), and its own application files when the user installs an update. The updater contacts this repository's GitHub Releases for update checks and downloads without sending history. Automatic checks can be disabled in Settings. Links inside conversations open in the system browser only when clicked; remote images in local conversations load directly, while those in external sessions show as links.

## Importing Claude Code sessions

Ask Claude Code on the web to pack the session records as a zip that keeps the `~/.claude` layout, download it, and click **Import cloud sessions** in the top bar:

```text
projects/<project dir>/<session id>.jsonl
projects/<project dir>/<session id>/      ← side directory: tool-results/*.txt, maybe subagents/
```

- **Destination**: the configured Claude projects directory (default `~/.claude/projects`), with the zip's `projects/` prefix removed. Imported sessions are subject to Claude Code's default 30-day cleanup like any local session.
- **Safety**: only entries below `projects/<dir>/` are accepted. Absolute paths, `..` components and symlinks reject the whole archive without writing anything; `__MACOSX/`, `.DS_Store` and other entries outside `projects/` or not belonging to a session are skipped and listed in the summary.
- **Project mapping**: cloud sessions run in `/home/user/<repo>`. The dialog prefills a local project with the same folder name, or lets you pick a folder, or keep the original path. With a mapping, only each line's top-level `cwd` is rewritten, everything else is kept byte for byte, the session lands in the directory that encodes the local path, the viewer groups it with the local project, and `claude --resume <session id>` finds it locally. Confirmed mappings are stored in settings and prefilled next time.
- **Plan rules**: a session is the transcript plus its side directory. Missing locally: add. Local transcript is a prefix of the imported one (a newer snapshot of the same session): update. Imported transcript is a prefix of the local one: skip. Identical: skip, only adding side files the archive has and the local copy lacks. Anything else, including identical transcripts with a differing same-named side file: conflict. Runtime markers such as `ccr-tip.json` are not compared.
- **Conflicts**: the dialog shows the session ID, project, and each side's line count and last record time; choose "keep local" or "overwrite with import" per session. The choice covers the whole session, and cancelling writes nothing.
- **Write and summary**: the plan is computed first and re-validated right before writing; files are written atomically, same-named files are overwritten, nothing is deleted. The index then refreshes incrementally and the summary reports added, updated, skipped, kept-local and overwritten sessions.

## External sessions

A single-conversation Markdown file that someone else exported with this app ("Export session" on a session or on the Export page, with one session selected) can be read through **Import Markdown** on the sidebar's "External sessions" page; several files can be picked at once. They never become local sessions.

- **Accepted files**: single-conversation exports (titled "# Conversation Export" or "# 对话导出"), with English or Chinese labels, from Claude Code, Codex, Antigravity, Grok Build, DeepSeek Harness or Freehand. The per-session files of a multi-file batch export use the same format and can be imported too; a merged batch export, index.md, prompt exports and search-result exports are rejected with a reason.
- **Detailed and brief**: files merge by product + session ID. A file with thinking, tool calls, tool results or attachments is the detailed version, anything else the brief one; importing the same version again replaces it. "Full" shows the detailed version; "Dialogue only" shows the brief version, or, without one, the detailed version minus thinking, tool calls, tool results and attachments (the same rule as exporting with "Include tool calls & thinking" unticked). With only the brief version, only the dialogue is available.
- **Fidelity**: messages show the minute-level time printed in the file; several text blocks of one message merge into one; tool-call inputs are restored as JSON and render semantically; tool results name their tool (inferred from call order for older exports); tool results and attachments keep the exported full text without the display clip used for local sessions. Exports carry no per-call usage, so the token usage panel is hidden and only the file header's token total and estimated cost are shown.
- **Temporary or kept**: imports live in memory and disappear when the app quits. "Keep" copies the original Markdown into `external_sessions/<agent>-<session id>/` under the app's data directory and loads it on the next launch; importing a new version of a kept session writes it there too. "Delete" removes the entry and, for a kept one, that directory.
- **Isolation**: external sessions are never written to `~/.claude` or `~/.codex`, never appear in the project list, overview stats, prompt search, full-text search or token totals, and offer no re-export or resume command. Remote images referenced in their Markdown are never loaded; they show as "Remote image: …" links that open in the system browser only when clicked, so the sender cannot learn from an image request that you opened the file.

## In-app updates

The app reads `latest.json` from this repository's latest Release and offers an update only when its version is higher. See the [Agent Note](.agents/notes/implemented/2026-10-11-in-app-updates.md) for the design decision.

- **Checking**: automatic on every hour (local time) while the app is open, and at startup or when the window regains focus if this hour has not been checked yet; a failed check counts as this hour's, so it is retried on the next hour. If the computer slept through an hour, switching back to the window or a 5-minute fallback catches up. While a newer version found earlier is still not installed, every launch checks again so the notice stays. A failed check shows no popup; the reason appears under "Updates" in Settings, where automatic checks can be turned off and a check can be run at any time. See the [Agent Note on check timing](.agents/notes/implemented/2026-11-20-update-check-timing.md).
- **Installing**: open the toolbar's update button to read the release notes, then click "Update now". If you skipped several versions, the notes of the latest 3 are listed newest first, with a link to all releases when there are more; notes show only the language chosen for the app. See the [Agent Note on skipped versions](.agents/notes/implemented/2026-11-25-missed-release-notes.md). The package's signature is verified against the public key built into the app before anything is installed. macOS replaces the app in place and reopens it; on Windows the installer runs with a progress bar only and reopens the app (the MSI asks for administrator approval once). Settings, the index cache and kept external sessions live in the app's data directory and survive updates.
- **Network**: requests follow the system proxy. If GitHub cannot be reached, "Open download page" in Settings opens the Release page in the browser.
- **First time**: v0.12.0 and earlier lack this feature; install v0.13.0 or later manually once.

## Persisted tool outputs and attachments

Claude Code stores very large tool outputs in `projects/<dir>/<session id>/tool-results/*.txt` and leaves a `<persisted-output>` block with the absolute path of the machine that produced it. The conversation view re-resolves that path under the current projects directory, first through the session's own directory and then through the part after `projects/`, accepting both `/` and `\`; when the file exists a "View full output" button appears, otherwise the original preview stays. Exports that include tool calls inline the full output and note its source file. Transcripts are never rewritten.

Files referenced with @ or uploaded are recorded as `attachment` lines; they render as a collapsed "Attachment: file name" block right after the user message and are exported when tool calls are included. Thinking blocks from cloud sessions carry only a signature with an empty body; such blocks are hidden.

</details>

## Development and release checks

Use Node.js 22, pnpm 10 and stable Rust to match the [release workflow](./.github/workflows/release.yml). See the [architecture overview](./技术栈总览.md), [developer guide](./开发文档.md) and [release guide](./发布指南.md) in Chinese.

```bash
pnpm install
pnpm tauri dev

cd src-tauri
cargo fmt --check
cargo test
cd ..
pnpm exec tsc --noEmit
pnpm build
```

Tests use synthetic fixtures only; Grok Build's databases, DeepSeek Harness's compressed logs and Freehand's session directories are generated in a temporary directory by the tests. Real Claude/Codex data is allowed solely for a read-only smoke test and must never be committed or printed in a report.

## License

[MIT](./LICENSE)
