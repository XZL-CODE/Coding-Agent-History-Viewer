## v0.21.0 更新内容 / What's new

- **新增「Token 用量」页**：侧栏多了「Token 用量」，参照 ccusage 按日、按周、按月或按 Harness 汇总各来源的 Token 与估算成本。Harness 可以多选，还能按日期范围、文件夹和模型筛选；每个 Harness 一张合计卡片，柱状图按 Harness 分色堆叠，明细表可按模型拆分，可切换最新或最早在前。
- **新增 DeepSeek Harness 来源**：DeepSeek Harness（`dsh`）在 `~/.dsh` 留下的会话可以浏览、搜索和导出，子代理的用量并入主会话。成本按 DeepSeek 官方 API 价格估算，一律按高峰价计，非高峰时段的实际扣费更低。数据目录默认是 `~/.dsh`（或 `DSH_HOME`），可以在设置里改。
- **可以停用不需要的来源**：设置里新增「显示的来源」，关掉的来源不再扫描，也不出现在筛选、统计、文件夹列表、搜索与导出里；重新打开后直接从缓存恢复。至少保留一个来源。

- **New "Token usage" page**: a new sidebar page totals each source's tokens and estimated cost by day, week, month or harness, in the spirit of ccusage. Pick any number of harnesses and narrow by date range, folder and model; each harness gets a summary card, the chart stacks harnesses by color, and the table can split rows by model and show newest or oldest first.
- **New source: DeepSeek Harness**: sessions that DeepSeek Harness (`dsh`) leaves in `~/.dsh` can be browsed, searched and exported, with sub-agent usage rolled into the main session. Cost is estimated from DeepSeek's API list prices, always at the peak rate; off-peak calls actually cost less. The data directory defaults to `~/.dsh` (or `DSH_HOME`) and can be changed in Settings.
- **Turn off sources you don't use**: "Shown sources" in Settings turns a source off: it is no longer scanned and leaves every filter, statistic, folder list, search and export; turning it back on restores it from the cache. At least one source stays on.
