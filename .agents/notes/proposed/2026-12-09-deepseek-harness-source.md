# Agent Note: 第五个来源 DeepSeek Harness

Status: proposed

## Problem

用户要求增加 DeepSeek Harness（命令 `dsh`）的统计。它把会话写在 `<DSH_HOME>/sessions/--<工作目录>--/<会话 id>/`
下，当前格式是 `session.v4.jsonl.zstd`：只追加的事件日志，首行会话头，之后每行一个事件，用 zstd 分帧压缩（配置
`compression: none` 时是纯文本 `.jsonl`）。没有单独的 Prompt 历史文件，也没有公开的按 id 恢复会话的参数。格式
以官方仓库源码为准，第三方介绍与之不一致处不采用。

## Proposal

- 来源名为 DeepSeek Harness，内部 ID 为 `deepseek`，会话的「来源」显示 `dsh`。理由：与其他来源一样用产品名；内部
  ID 是稳定 ID、路由与缓存键的一部分，以后不改。
- 数据目录：设置 `dshDataDir` → 环境变量 `DSH_HOME` → `~/.dsh`；读 `sessions/`，另查各 `profiles/<名称>/sessions/`。
  同一会话目录里留有历代格式时只读版本号最高的一份，同版本优先压缩的。理由：根目录与 dsh 的 `DSH_HOME` 一致；
  dsh 升级格式后写新版本号的文件，旧文件可能留在原处。
- 只读日志，用纯 Rust 的 zstd 解码（`ruzstd`），逐帧解压；最后一帧不完整（正在写入）时保留它之前的完整行。不读
  `session.lock`、配置与凭据，不写入 `~/.dsh`。
- Prompt 只取 `source.kind` 为 `user`（用户输入）与 `schedule`（用户设定的定时输入）的用户消息，其余注入的上下文
  不显示；子代理发回的报告显示为 `subagent` 工具结果。
- 用量：`assistant/message` 的 `usage` 是一次模型调用，字段互不包含（输入只含未命中缓存的部分，输出含推理）；
  重试前那次调用（`assistant/attempt` 后跟 `llm/retry-started`）另计一次。fork 复制来的历史（`session/end-seed`
  之前）不计入本会话的 Prompt 与用量，在详情里灰显。子代理（`origin` 为 `subagent` 或 `side`）不单独列出，用量
  逐级并入根会话。
- 成本：DeepSeek 自家模型按官方 API 价格一律以高峰（标准）价计，不按调用时间套用非高峰半价；DeepSeek 不收缓存
  写入费，记录里有缓存写时按非缓存输入计。经其他服务商调用的 Claude、OpenAI、Gemini 模型用各自的价格表。理由：
  用户选择一律按高峰价。
- 不提供 Resume 命令。理由：dsh 没有公开的按会话 id 恢复参数，给出猜测的命令会误导。

## 待确认

- 本机没有真实的 `~/.dsh` 样本，全部按官方源码实现，用合成样本测试；`assistant/attempt` 的用量字段位置按源码
  推断，三种位置都读。
- `profiles/<名称>/sessions/` 是否真的存在会话，用真实数据核对。

## Risks

- 日志格式带版本号（v4），升级后旧版本号的文件仍可读，新版本号需要跟进。
- 只读版本号最高的一份：升级迁移只迁移了一部分会话时，旧格式里独有的内容不会显示。

## Verification

- `tests/deepseek_index.rs` 在临时目录里生成合成的 `~/.dsh`（压缩与不压缩、历代格式并存、重试、工具调用与结果、
  子代理与嵌套子代理、fork 继承的历史），钉住：会话、Prompt 与项目，用量合计与成本，子代理并入根会话，继承的
  调用不重复计，详情与按调用明细，全文搜索，Token 用量报表与统计一致，停用后不扫描。
- `deepseek_parser` 单元测试钉住格式版本排序、逐帧解码与截断的最后一帧、用量字段互不包含；`pricing` 单元测试
  钉住高峰价、旧模型名别名与带服务商前缀的模型名。

## Related notes

- [Token 用量页](./2026-12-09-token-usage-report.md)
- [在设置中停用来源](./2026-12-09-hidden-sources.md)
- [第四个来源 Grok Build](./2026-12-03-grok-build-source.md)
