## v0.24.2 更新内容 / What's new

- **修复 Claude 会话里很多消息被算成用户发的**：Claude Code 会把自己写入的内容（上下文摘要、图片说明、技能正文、后台任务通知、限额恢复后的自动「继续」等）和用户消息记在一起，应用原来全部当成用户消息。现在这些内容标为「系统」，不进用户轮次大纲，也不计入 Prompt 数和每轮平均成本。在 Claude 工作途中发的消息原来不显示，现在照常显示为用户消息。只有工具结果的消息不再标「用户」，`/model` 这类命令和它的输出合成一条。
- **修复超长会话打开慢、滚动卡**：只显示视口附近的消息，上万条消息的会话也能流畅滚动，跳到某个轮次和会话内查找不用再等。要复制整段会话的文字，请用「导出会话」，「全选」只选得到视口附近的消息。
- **调用很多时用量图更易看**：超过 400 次调用时，每根柱子代表相邻的几次调用，显示其中用量最大的一次，点击跳到这一次。
- 导出的文件里，系统消息的标题是「⚙️ 系统」。更早的版本不认这个标题，打开新导出的文件时会把系统消息并进上一条消息。
- 升级后首次启动会重建一次索引。

- **Claude sessions no longer show many messages as yours**: Claude Code records what it writes itself (context summaries, image notes, skill text, background task notices, the automatic "continue" after a usage limit resets) together with user messages, and the app treated all of it as sent by you. It is now marked "System", stays out of the user-turn outline, and does not count towards prompts or average cost per turn. Messages you send while Claude is working used to be missing and now show as user messages. Messages that hold only tool results no longer carry the "User" badge, and a command such as `/model` is shown together with its output.
- **Very long sessions open and scroll smoothly**: only the messages near the visible area are drawn, so sessions with tens of thousands of messages scroll smoothly, and jumping to a turn or finding text no longer makes you wait. To copy the text of a whole session, use "Export session": Select all only reaches the messages near the visible area.
- **Easier usage chart for sessions with many calls**: above 400 calls, each bar covers a few neighbouring calls and shows the largest; click it to jump to that call.
- In exported files, system messages have the heading "⚙️ System". Earlier versions do not know this heading and merge those messages into the previous one when they open a newly exported file.
- The index is rebuilt once on the first launch after updating.
