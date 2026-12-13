# Agent Note: 第六个来源 Freehand

Status: proposed

## Problem

用户要求增加 Freehand（Microsoft Research 开源的 Agent Harness，命令 `freehand`）作为来源。它把每个会话写成
`<FREEHAND_HOME>/sessions/<会话 id>/` 下的一个目录：`session.json`（工作目录、所选文件夹、创建时间、标题）、
`config.json`、只追加的 `log/journal.jsonl`、每条命令一个文件的 `log/outputs/`、`.state/meta.json`，以及模型当前的
上下文 `transcript.json`。没有单独的 Prompt 历史文件。格式以官方仓库源码（0.1.5）与用户提供的一份真实会话目录
为准。

需要决定：对话从哪份文件还原，工具输出从哪里读，用量与成本怎么计，`/fork` 与撤回怎么处理。

## Proposal

- 来源名为 Freehand，内部 ID 为 `freehand`，会话的「来源」显示 `freehand`。理由：与其他来源一样用产品名；内部 ID 是
  稳定 ID、路由与缓存键的一部分，以后不改。
- 数据目录：设置 `freehandDataDir` → 环境变量 `FREEHAND_HOME` → `~/.freehand`，只读 `sessions/`，不读 `trash/` 与
  凭据，不写入。理由：根目录与 Freehand 自己的 `FREEHAND_HOME` 一致；`trash/` 里是用户已经删掉的会话。
- 以 `log/journal.jsonl` 为准还原对话，思考摘要显示为思考块。理由：journal 是只追加的完整记录，压缩上下文、编辑
  上下文都不会改它。
- 工具输出读 `log/outputs/` 的完整输出，`transcript.json` 只作回退。理由：`transcript.json` 是模型可删改的上下文，
  超长输出在里面是截过的，压缩后还会消失；journal 本身只记输出文件的路径。
- 每条 `model_call` 记一次调用，模型取该条记录，推理档位取 `config.json`。理由：一条 `model_call` 就是一次计费的
  请求，带着实际运行的模型；journal 不逐条记档位。
- 成本用本应用的价格表。理由：各来源的成本是同一个口径；journal 里的 `cost_usd` 是 Freehand 按它自己的价格表算的。
- `/fork` 复制来的调用只计入原会话。理由：与其他来源的 fork / resume 规则一致，各会话之和等于总量。
- 撤回的消息不显示、不算 Prompt，已花的 Token 照计。理由：与 Freehand 自己的界面一致；撤回不退钱。
- 文件夹取 `project`，否则取 `cwd`。理由：`project` 是用户选的文件夹；worktree 会话的 `cwd` 是临时的 worktree 目录。
- CLI 版本读 `.state/meta.json`，分支只有 worktree 会话有。理由：只有这两处记了这些信息，Freehand 不记普通会话
  所在的 git 分支。
- Resume 命令为 `freehand --resume <ID>`。理由：这是 Freehand 公开的参数，ID 就是会话目录名。
- 没有子代理。理由：Freehand 没有子代理机制。

## Consequences

- 没选文件夹的会话，`cwd` 是 Freehand 给它建的 `<FREEHAND_HOME>/workspaces/<会话 id>`，每个这样的会话在文件夹
  列表里各占一项。
- 同一次调用的成本可能与 Freehand 自己显示的不同：本应用的价格表里没有的模型不计价，显示「—」。
- fork 出来的会话显示它继承的全部历史，但这些调用在它的用量里是 0，在用量明细里灰显；原会话被删进 `trash/` 后，
  这些调用改归 fork。

## 待确认

实现时在已确认的条目之外做的选择，等用户确认：

- **从没发过消息的目录不列出**：Freehand 在第一条消息之前就建好会话目录。没有 journal 也没有 `task.md` 的目录
  不扫描；journal 里没有任何用户消息和模型调用的也不算会话。
- **`context_only` 的记录**（用 `!命令` 分享给模型的输出）显示为用户消息，不算 Prompt，撤回时不计数。
- **无界面运行的任务**：`freehand -p` 的任务只写在 `task.md` 里，不进 journal。读它作为第一条用户消息与 Prompt，
  时间取会话创建时间。Freehand 自己的导出不显示这条任务。
- **命令的退出状态**：工具输出末尾附一行 `[exit 0, 0.5s]` 或 `[killed (timeout), 30.0s]`，写法取自 Freehand 的
  Markdown 导出；展示截断时这一行保留。
- **fork 的命令输出**：`/fork` 不复制 `log/outputs/`，继承来的记录仍指向原会话的文件。路径指明的是另一个会话时，
  到 `sessions/` 下同级的那个会话目录里按文件名找，找不到再回到本会话目录与 transcript。记录里的绝对路径本身
  从不打开。
- **fork 继承的判定**：时间早于新会话 `created` 的记录算继承来的（journal 里没有继承到哪一行的标记）。继承的
  Prompt 不算 fork 的；`created` 读不出时无法区分，继承的 Prompt 也算作 fork 的，调用仍只计一次。
- **transcript 回退的对应方式**：journal 与 transcript 没有共同的调用 ID，按「工具名 + 参数 + 第几次相同调用」
  对应。transcript 被压缩或编辑过时，同一命令执行多次可能对到另一次的输出。
- **不显示的记录**：`turn_end`、`interrupt`、`refusal`、`compaction`、`transcript_edit`、`changes` 等不显示；压缩
  上下文的那次调用没有可显示的内容，只出现在用量里。
- **会话标题**：与其他来源一样用第一条 Prompt；没有 Prompt 时（只发了图片，或没打过字的 fork）用继承的第一条
  Prompt，再没有用 `session.json` 的 `title`。
- **模型名**：经网关改名的模型（`my-gateway-claude-opus-5-5`、`openai/gpt-…@…`）按 Freehand 自己的规则还原成
  模型名后查价格表。
- **0.1 之前的 journal**：截断的工具参数原样显示；被截到 4000 字的回复不从 transcript 补全。

## Risks

- 格式跟着 Freehand 版本走，目前只核对过 0.1.5。新的 `kind` 会被忽略，不影响已有记录的读取。
- 判断会话是否变化只看 `session.json`、`config.json`、`task.md`、`log/journal.jsonl`、`.state/meta.json`。输出文件
  写完后不再变，所以不在其中；输出文件事后被删时，详情改用 transcript 回退，不需要重建索引。
- 只装了 Freehand、没有 Claude Code 与 Codex 数据的机器，建立索引时仍会报「找不到 Claude 或 Codex 历史」。这是
  各新增来源共有的既有限制，本 Note 不处理。

## Verification

- `tests/freehand_index.rs` 在临时目录里生成合成的 `~/.freehand`（主会话、它的 fork、worktree 会话、无界面任务、
  只有图片的会话、没用过的目录、没有 `session.json` 的目录、`trash/`），钉住：
  - 会话、Prompt 与文件夹：开头的 `<context>` 去掉而正文里的保留，排队的消息与任务是 Prompt，分享的输出、撤回的
    消息与只有图片的消息不是，标题回退，worktree 分支，CLI 版本，`trash/` 与无 `session.json` 的目录不读。
  - 用量与成本：每条 `model_call` 计一次，含压缩上下文的调用与被撤回那一轮的调用；`input_tokens` 含缓存读写；
    成本按本应用价格而不是 `cost_usd`；网关改名的 Claude 模型按 Claude 价；fork 复制的调用只计入原会话；Token
    用量报表的合计等于统计。
  - 详情：消息顺序与块，撤回的内容不出现，journal 里不存在的绝对路径按文件名读到输出，fork 读到原会话的输出，
    输出文件缺失时回退到 transcript，都没有时只剩退出状态；展示截断保留状态行，导出完整。
  - 容错：`config.json`、`.state/`、`transcript.json`、输出目录缺失，`session.json` 损坏，journal 里的坏行与写到
    一半的行，都不丢会话。
  - 全文搜索命中的消息 ID 与详情一致，撤回的消息与上下文块搜不到；停用后不扫描、重新打开从缓存恢复；只重解析
    文件有变化的会话。
- `freehand_parser` 单元测试钉住创建时间的时区写法、上下文块的去除、用量字段的包含关系、退出状态行、输出路径
  只取文件名与同级会话且不能越出 `sessions/`、命令行前缀的去除与读取上限、参数规范化、transcript 的三种写法。
  `pricing` 单元测试钉住网关前缀、服务商路由与版本后缀下的价格匹配。`state` 单元测试钉住根目录的解析顺序。
- 用户提供的真实会话目录（Freehand 0.1.5，不入库）只读核对：1 个会话、1 条 Prompt、20 次调用，含缓存总量
  328,481（输入 310,608，其中缓存读 267,136；输出 17,873，其中推理 5,675），成本 $1.16955，与该会话
  `.state/meta.json` 的累计值逐项相同；模型 `gpt-6.2-astra`、档位 `high`、CLI 0.1.5；19 条命令输出都按文件名
  读到，journal 里记的是另一台机器上的绝对路径。

## Related notes

- [在设置中停用来源](./2026-12-09-hidden-sources.md)
- [第五个来源 DeepSeek Harness](./2026-12-09-deepseek-harness-source.md)
- [Token 用量页](./2026-12-09-token-usage-report.md)
