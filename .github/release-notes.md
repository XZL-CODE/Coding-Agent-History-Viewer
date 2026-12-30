## v0.24.1 更新内容 / What's new

- **修复 Codex 会话缺少前面的内容**：在 Codex 里编辑（回退）先前的消息后，Codex 会把后面的对话写进一个新文件，应用原来只打开这个新文件，编辑点之前的对话在会话里全部看不到。现在会把各个文件接起来，会话内容、导出和全文搜索都与 Codex 当前显示的对话一致，标题、开始时间和消息数也按整段对话计算。被编辑替换掉的轮次不在会话里显示，但仍保留在 Prompt 列表，用量也仍计入该会话。
- **分叉出来的 Codex 会话带上分叉之前的历史**：原来只显示分叉之后的内容，现在从来源会话的开头显示起；继承来的调用仍归来源会话，不重复计入用量。
- 升级后首次启动会重建一次索引。

- **Codex sessions no longer lose their earlier part**: after you edit (rewind to) an earlier message, Codex writes the rest of the conversation to a new file. The app opened only that new file, so everything before the edit was missing from the session. It now joins the files, so the session view, exports and conversation search match the conversation Codex currently shows, and the title, start time and message count cover all of it. Turns replaced by an edit are not shown in the session, but they stay in the prompt list and their usage still counts toward the session.
- **Forked Codex sessions include the history before the fork**: they used to show only what came after the fork and now start from the beginning of the source session. Inherited calls still belong to the source session and are not counted twice.
- The index is rebuilt once on the first launch after updating.
