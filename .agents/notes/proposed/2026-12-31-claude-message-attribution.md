# Agent Note: Claude 会话里哪些消息算用户发的

Status: proposed

## Problem

Claude Code 把自己写入的内容也记成 `type: "user"`：上下文写满后的摘要、图片尺寸说明、技能正文、后台任务通知、
用量限额恢复后的自动「继续」等。原来凡是 `user` 行都算用户发的，长会话的大纲里大多数「用户轮次」并不是用户写的，
Prompt 数偏多，每轮平均成本偏低。反过来，用户在 Claude 工作途中发的消息记在 `queued_command` 附件里，原来不显示。

需要决定：怎样判断一条记录是不是用户写的，不是的那些怎么显示、怎么计。

## Proposal

- Claude Code 自己写入的内容留在对话里，标为「系统」。理由：它们是上下文的一部分，看对话时有用，但不是用户说的。
- 这些内容不进用户轮次大纲，不计入 Prompt 数，也不参与每轮成本的划分。理由：大纲用来找用户说过的话，每轮成本
  按用户的提问划分才有意义。
- 用户在 Claude 工作途中发的消息显示为用户消息，算一个轮次。理由：是用户发的，漏掉会让后面的回复看不出缘由。

## 实现中的选择（待确认）

- 只认记录里的标记，不猜内容：`isMeta`、`isCompactSummary`、`limitContinue`、`origin.kind` 不是 `human`；没有标记的
  旧版本只认固定开头（命令输出、任务通知、中断说明）。都没有时算用户写的。判断集中在 `parser.rs` 的
  `written_by_person`，索引、详情、全文搜索与导入时的标题共用。
- 只有工具结果的 `user` 行在数据里仍是 `user`（API 里就是这个角色，导出格式也依赖它），界面上不标「用户」。
- 有输出的本地命令（如 `/model`）与它的输出合成一条，标「命令」，不进大纲；仍计入命令数。
- 途中发送的消息与已有的 `user` 行是同一条时（`source_uuid` 相同）不重复显示；排队的任务通知与子代理消息仍不显示。
- 导出时系统消息的标题是「⚙️ 系统」/「⚙️ System」，外部会话认得。这个标题出现之前的版本读这类导出文件时，会把
  系统消息并进上一条消息的正文。

## Verification

- `tests/golden.rs` 的 `attribution_golden` 用合成会话钉住每种标记的归属、Prompt 列表、途中发送的消息、去重、附件
  并入与命令输出的合并；`content_search.rs` 的 `claude_hits_name_who_wrote_the_message` 钉住搜索结果的角色；
  `external.rs` 的往返测试包含系统消息。

## Related notes

- [对话详情的 Token 用量明细](../implemented/2026-09-28-conversation-usage-breakdown.md)
- [外部会话——临时导入他人导出的 Markdown](../implemented/2026-10-10-external-markdown-sessions.md)
