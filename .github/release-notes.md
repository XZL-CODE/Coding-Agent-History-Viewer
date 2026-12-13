## v0.22.0 更新内容 / What's new

- **新增 Freehand 来源**：Freehand（`freehand`）在 `~/.freehand` 留下的会话可以浏览、搜索和导出，Token 与估算成本计入概览和 Token 用量页。数据目录默认是 `~/.freehand`（或 `FREEHAND_HOME`），可以在设置里改。
- **来源开关更好找**：侧栏「文件夹来源」旁新增「管理」，点开就能开关各来源，勾选即生效。设置分成「来源」「索引与导入」「更新」三个页签，每个来源一张卡片，保存按钮固定在弹窗底部，不用再往下翻。
- **导出会话更好找**：文件夹页分「会话」「Prompt」两个页签，默认显示会话；侧栏「导出」页可以跨文件夹挑选会话导出。导出选项在按钮旁直接弹出，只选一个会话时导出成一个文件，默认包含工具调用。顶栏的导入按钮改名为「导入云端会话」。
- **修复新版 Codex 会话的显示**：新版 Codex 会话的 Prompt 能正常读出、显示和搜索；图片标签不再混进 Prompt 正文，`/side` 旁支会话的分界提示也不再当作 Prompt。
- **只装一个产品也能用**：只有 Freehand、Grok Build、DeepSeek Harness 或 Antigravity、没有 Claude Code 和 Codex 的数据时，建立索引不再报错。

- **New source: Freehand**: sessions that Freehand (`freehand`) leaves in `~/.freehand` can be browsed, searched and exported, and their tokens and estimated cost count in Overview and on the Token usage page. The data directory defaults to `~/.freehand` (or `FREEHAND_HOME`) and can be changed in Settings.
- **Source switches are easier to find**: "Manage" next to "Folder source" in the sidebar turns each source on or off, taking effect as soon as you tick it. Settings is split into Sources, Index & import and Updates tabs with one card per source, and the Save button stays at the bottom of the dialog, so there is no more scrolling for it.
- **Session export is easier to find**: a folder page has Sessions and Prompts tabs and opens on Sessions; the Export page in the sidebar lets you pick sessions across folders. Export options pop up right next to the button, a single selected session exports as one file, and tool calls are included by default. The import button in the toolbar is now "Import cloud sessions".
- **Fixed how new Codex sessions are shown**: prompts in new Codex sessions are read, shown and searched again; image labels no longer leak into the prompt text, and the boundary note of a `/side` conversation is no longer shown as a prompt.
- **One product is enough**: with only Freehand, Grok Build, DeepSeek Harness or Antigravity data and no Claude Code or Codex history, building the index no longer fails.
