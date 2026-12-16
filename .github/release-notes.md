## v0.23.0 更新内容 / What's new

- **会话内容宽度可选**：会话详情的工具条新增「标准 / 宽 / 超宽」，标准与原来一样，宽最多 1440 像素，超宽铺满窗口，选择会被记住，外部会话也适用。窗口不够宽、某一档看起来和更窄的一档一样时，这一档会标淡并在悬停提示里说明；用户轮次大纲按内容区实际宽度显示或收起，侧栏拖宽或窗口变窄时自动适配。
- **长行自动换行**：命令、代码块、diff 与补丁里的长行自动换行，不用再左右拖动；diff 换行后的续行与正文对齐。
- **补充 GPT-6.3 Astra 价格**：Codex、Grok Build、DeepSeek Harness 与 Freehand 里 GPT-6.3 Astra 的调用有了估算成本，不再显示「—」。价格于 2026-12-16 对照 OpenAI 官方定价页核对，与 GPT-6.2 Astra 相同：每百万 Token 输入 8 美元、缓存输入 0.40 美元、输出 40 美元；输入超过 272K 时按长上下文价计（16 / 0.80 / 60 美元）。Grok Build 按其价格页的同一价格计，缓存写 10 美元。

- **Choose the session content width**: the session toolbar has a new "Standard / Wide / Extra wide" switch. Standard is the width you had before, Wide goes up to 1440 px and Extra wide fills the window; the choice is remembered and applies to external sessions too. When the window is too narrow for a choice to look any different from a narrower one, that choice is dimmed and its tooltip says why. The user-turn outline shows or hides based on how wide the content area actually is, so it adapts when you widen the sidebar or shrink the window.
- **Long lines wrap**: long lines in commands, code blocks, diffs and patches wrap instead of making you scroll sideways; wrapped diff lines stay aligned with the code.
- **Prices for GPT-6.3 Astra**: GPT-6.3 Astra calls in Codex, Grok Build, DeepSeek Harness and Freehand now have an estimated cost instead of "—". The rates, checked against OpenAI's pricing page on 2026-12-16, match GPT-6.2 Astra: $8 input, $0.40 cached input and $40 output per million tokens, and $16 / $0.80 / $60 once input passes 272K tokens. Grok Build uses the same rates from its own price page, with cache writes at $10.
