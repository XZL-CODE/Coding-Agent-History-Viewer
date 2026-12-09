# Agent Note: Token 用量页

Status: proposed

## Problem

来源越来越多，用户想分别查看各个 harness 的 Token 消耗，并像 ccusage 那样按时间等维度筛选与呈现。概览页的
「Token 用量与成本」一次只能看一个来源或全部合计，没有按周、按月汇总，也不能同时比较几个来源。同批需求还有：
新增 DeepSeek Harness 来源、在设置里停用不需要的来源，见 Related notes。

## Proposal

- 新建独立的「Token 用量」页（侧栏导航 `/usage`），概览页的 Token 区块保持不变。理由：用户选择新建页面；概览已
  经很长，报表需要自己的筛选行与明细表。
- 只做基础维度：按日、按周（周一起）、按月、按 Harness 分组。日期按本机时区。理由：用户跳过了「额外维度」
  的提问，未确认的会话报表、5 小时计费窗口、CSV/JSON 导出不做。
- 筛选：日期范围（与概览相同的预设与自定义，单独保存）、Harness 多选（都不选即全部）、文件夹、模型。文件夹
  候选不受文件夹筛选影响，模型候选不受模型筛选影响，避免选中一项后其余选项消失。理由：ccusage 的 since /
  until、project、breakdown 对应这几项；多选才能比较几个 harness。
- 呈现：合计与每个 Harness 一张卡片；按时间分组时一张按 Harness 堆叠的柱状图，颜色跟随来源、不随筛选变化；
  明细表列出调用次数、非缓存输入、输出、缓存写、缓存读、总 Token 与估算成本，可「按模型拆分」，可切换最新
  / 最早在前，末行合计。理由：对应 ccusage 的 daily / weekly / monthly 表与 `--breakdown`。
- 口径与概览完全相同：同一套去重后的调用（fork / resume 复制的只算一次，子代理并入父会话），同一套价格表与
  未知模型、估算、近似价格的提示。报表由后端 `get_usage_report` 从索引里的调用逐条汇总。理由：两处数字必须
  对得上。
- 停用的来源不出现在 Harness 选项与任何合计里，见 [停用来源](./2026-12-09-hidden-sources.md)。

## Verification

- `usage_report` 单元测试钉住按本地日、周（周一）、月与来源分组，筛选缩小行与候选，候选不受自身筛选影响。
- `tests/deepseek_index.rs` 钉住报表合计与 `get_stats` 的用量合计一致，DeepSeek 的行按高峰价计费。
- 界面用浏览器加模拟后端检查过：卡片、堆叠柱图与悬停、按周加按模型拆分、按 Harness 分组、暗色主题，以及
  保存的 Harness 选择指向已停用来源时回到「全部」。没有在打包后的应用里用真实数据检查。

## Related notes

- [第五个来源 DeepSeek Harness](./2026-12-09-deepseek-harness-source.md)
- [在设置中停用来源](./2026-12-09-hidden-sources.md)
- [会话 Token 用量明细](../implemented/2026-09-28-conversation-usage-breakdown.md)
