// Token 用量页：参照 ccusage 的统计维度，按日、周、月或 Harness 汇总模型调用的 Token 与估算成本。
// Harness 可多选，另可按文件夹与模型筛选；范围与视图选项本机保存，与概览页互不影响。

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDownUp, BarChart3, Layers3, Settings } from "lucide-react";
import { useEnabledAgents, useUsageReport } from "@/hooks/queries";
import { useStore } from "@/store";
import { useT, type DictKey } from "@/i18n";
import { RangeControl } from "@/components/RangeControl";
import { AGENT_DOT, AGENT_LABEL } from "@/components/AgentBadge";
import { HarnessCards, UsageChart, UsageTable } from "@/components/UsageReport";
import { UsageQualityNotes } from "@/components/UsageQuality";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CenterMessage,
  Skeleton,
} from "@/components/ui";
import { errMessage } from "@/lib/api";
import {
  persistStatsRange,
  readStatsRange,
  resolveRange,
  USAGE_RANGE_KEY,
  type StatsRange,
} from "@/lib/statsRange";
import { cn, formatTokens, isAgent, pathBasename } from "@/lib/utils";
import type { Agent, UsagePeriod, UsageReport, UsageReportQuery } from "@/lib/types";

const VIEW_KEY = "cchv-usage-view";

const PERIODS: { value: UsagePeriod; labelKey: DictKey }[] = [
  { value: "day", labelKey: "usagePeriodDay" },
  { value: "week", labelKey: "usagePeriodWeek" },
  { value: "month", labelKey: "usagePeriodMonth" },
  { value: "agent", labelKey: "usagePeriodAgent" },
];

const COST_NOTE: Record<Agent, DictKey> = {
  claude: "costNoteClaude",
  codex: "costNoteCodex",
  antigravity: "costNoteAntigravity",
  grok: "costNoteGrok",
  deepseek: "costNoteDeepSeek",
  freehand: "costNoteFreehand",
};

/** 本机保存的视图选项；文件夹与模型不保存，它们随数据变化可能已不存在 */
interface UsageView {
  period: UsagePeriod;
  /** 选中的 Harness；空为全部 */
  agents: Agent[];
  newestFirst: boolean;
  splitModels: boolean;
}

const DEFAULT_VIEW: UsageView = {
  period: "day",
  agents: [],
  newestFirst: true,
  splitModels: false,
};

function readView(): UsageView {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    if (!raw) return DEFAULT_VIEW;
    const parsed = JSON.parse(raw) as Partial<UsageView>;
    const period = PERIODS.some((item) => item.value === parsed.period)
      ? (parsed.period as UsagePeriod)
      : DEFAULT_VIEW.period;
    const agents = Array.isArray(parsed.agents) ? parsed.agents.filter(isAgent) : [];
    return {
      period,
      agents,
      newestFirst: parsed.newestFirst !== false,
      splitModels: parsed.splitModels === true,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

const selectClass =
  "h-8 min-w-0 max-w-[260px] rounded-lg border border-border bg-surface px-2 text-xs text-foreground outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-ring/20";

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; labelKey: DictKey }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const t = useT();
  return (
    <div
      className="inline-flex items-center rounded-lg border border-border bg-background p-0.5"
      role="group"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
            value === option.value
              ? "bg-accent text-accent-fg"
              : "text-muted hover:text-foreground"
          )}
        >
          {t(option.labelKey)}
        </button>
      ))}
    </div>
  );
}

/** Harness 多选：每个启用的来源一个开关，「全部」清空选择 */
function HarnessPicker({
  enabled,
  selected,
  onChange,
}: {
  enabled: Agent[];
  selected: Agent[];
  onChange: (next: Agent[]) => void;
}) {
  const t = useT();
  const toggle = (agent: Agent) =>
    onChange(
      selected.includes(agent)
        ? selected.filter((item) => item !== agent)
        : enabled.filter((item) => item === agent || selected.includes(item))
    );
  const chip = (active: boolean) =>
    cn(
      "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
      active ? "bg-accent text-accent-fg" : "text-muted hover:text-foreground"
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-muted" title={t("usageHarnessHint")}>
        {t("usageHarnessLabel")}
      </span>
      <div
        className="inline-flex flex-wrap items-center rounded-lg border border-border bg-background p-0.5"
        role="group"
        aria-label={t("usageHarnessLabel")}
        title={t("usageHarnessHint")}
        data-usage-harness
      >
        <button
          type="button"
          aria-pressed={selected.length === 0}
          onClick={() => onChange([])}
          className={chip(selected.length === 0)}
        >
          <Layers3 size={13} aria-hidden />
          {t("agentAll")}
        </button>
        {enabled.map((agent) => (
          <button
            key={agent}
            type="button"
            aria-pressed={selected.includes(agent)}
            onClick={() => toggle(agent)}
            className={chip(selected.includes(agent))}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", AGENT_DOT[agent])} aria-hidden />
            {t(AGENT_LABEL[agent])}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 成本说明：只有一个 Harness 时用它自己的，多个时用总说明，含 DeepSeek 时补上它的计价方式 */
function CostNotes({ report }: { report: UsageReport }) {
  const t = useT();
  const present = report.byAgent.map((slice) => slice.agent);
  const keys: DictKey[] = present.length === 1 ? [COST_NOTE[present[0]]] : ["costNoteAll"];
  if (present.length > 1 && present.includes("deepseek")) keys.push("costNoteDeepSeek");
  return (
    <div className="space-y-1">
      {keys.map((key) => (
        <p key={key} className="text-[11px] text-muted">
          {t(key)}
        </p>
      ))}
      {report.totals.unknownModelTokens > 0 && (
        <p className="text-[11px] text-warning">
          {t("unknownModelNote", { value: formatTokens(report.totals.unknownModelTokens) })}
        </p>
      )}
      <UsageQualityNotes
        estimatedTokens={report.totals.estimatedTokens}
        approxPriceTokens={report.totals.approxPriceTokens}
      />
    </div>
  );
}

export function Usage() {
  const t = useT();
  const { openSettings } = useStore();
  const enabled = useEnabledAgents();

  const [range, setRange] = useState<StatsRange>(() => readStatsRange(USAGE_RANGE_KEY));
  const [view, setView] = useState<UsageView>(readView);
  const [project, setProject] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);

  useEffect(() => {
    persistStatsRange(range, USAGE_RANGE_KEY);
  }, [range]);
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(view));
    } catch {
      /* 忽略持久化失败 */
    }
  }, [view]);

  // 停用的来源不参与筛选；选中的全被停用时等于全部
  const agents = useMemo(
    () => view.agents.filter((agent) => enabled.includes(agent)),
    [enabled, view.agents]
  );
  const resolvedRange = useMemo(() => resolveRange(range), [range]);
  const query = useMemo<UsageReportQuery>(
    () => ({
      agents,
      startDate: resolvedRange.start,
      endDate: resolvedRange.end,
      project,
      model,
      period: view.period,
    }),
    [agents, model, project, resolvedRange.end, resolvedRange.start, view.period]
  );
  const reportQ = useUsageReport(query);
  const report = reportQ.data;

  const patchView = (next: Partial<UsageView>) =>
    setView((current) => ({ ...current, ...next }));

  // 当前选中的文件夹或模型不在候选里（换了 Harness 或日期）时仍列出来，方便取消
  const projectOptions = useMemo(() => {
    const options = report?.projects ?? [];
    if (project && !options.some((option) => option.path === project)) {
      return [...options, { path: project, name: pathBasename(project), totalTokens: 0 }];
    }
    return options;
  }, [project, report?.projects]);
  const modelOptions = useMemo(() => {
    const options = report?.models ?? [];
    if (model && !options.some((option) => option.model === model)) {
      return [...options, { model, agents: [], totalTokens: 0 }];
    }
    return options;
  }, [model, report?.models]);

  const timeGrouped = view.period !== "agent";
  const empty = !!report && report.totals.messages === 0;

  return (
    <div className="page-content space-y-5 py-6">
      <header>
        <h1 className="text-xl font-semibold text-foreground">{t("usagePageTitle")}</h1>
        <p className="mt-0.5 text-xs text-muted">{t("usagePageSubtitle")}</p>
      </header>

      <div className="space-y-3" data-usage-filters>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <RangeControl value={range} onChange={setRange} />
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted">{t("usagePeriodLabel")}</span>
            <Segmented
              label={t("usagePeriodLabel")}
              options={PERIODS}
              value={view.period}
              onChange={(period) => patchView({ period })}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <HarnessPicker
            enabled={enabled}
            selected={agents}
            onChange={(next) => patchView({ agents: next })}
          />
          <label className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-xs font-medium text-muted">
              {t("usageFolderLabel")}
            </span>
            <select
              value={project ?? ""}
              onChange={(event) => setProject(event.target.value || null)}
              className={selectClass}
              title={project ?? undefined}
            >
              <option value="">{t("allFolders")}</option>
              {projectOptions.map((option) => (
                <option key={option.path} value={option.path}>
                  {option.name} · {formatTokens(option.totalTokens)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-xs font-medium text-muted">
              {t("usageModelLabel")}
            </span>
            <select
              value={model ?? ""}
              onChange={(event) => setModel(event.target.value || null)}
              className={selectClass}
            >
              <option value="">{t("usageAllModels")}</option>
              {modelOptions.map((option) => (
                <option key={option.model} value={option.model}>
                  {option.model} · {formatTokens(option.totalTokens)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {reportQ.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : reportQ.isError ? (
        <CenterMessage
          icon={<AlertTriangle size={28} />}
          title={t("cannotLoadData")}
          hint={t("cannotLoadDataHint", { error: errMessage(reportQ.error) })}
          action={
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void reportQ.refetch()}>
                {t("retry")}
              </Button>
              <Button size="sm" onClick={openSettings}>
                <Settings size={14} />
                {t("openSettings")}
              </Button>
            </div>
          }
        />
      ) : empty ? (
        <CenterMessage
          icon={<BarChart3 size={28} />}
          title={t("usageEmpty")}
          hint={t("usageEmptyHint")}
        />
      ) : report ? (
        <div
          className={cn(
            "space-y-5 transition-opacity duration-200",
            reportQ.isPlaceholderData && "opacity-60"
          )}
        >
          <HarnessCards report={report} />

          {timeGrouped && (
            <Card>
              <CardHeader>
                <CardTitle>{t("usageChartTitle")}</CardTitle>
                <p className="mt-1 text-xs text-muted">{t("usageChartSub")}</p>
              </CardHeader>
              <CardContent>
                <UsageChart report={report} period={view.period} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{t("usageTableTitle")}</CardTitle>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={view.splitModels}
                    onChange={(event) => patchView({ splitModels: event.target.checked })}
                    className="accent-[var(--accent)]"
                  />
                  {t("usageSplitModels")}
                </label>
                {timeGrouped && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => patchView({ newestFirst: !view.newestFirst })}
                  >
                    <ArrowDownUp size={13} />
                    {view.newestFirst ? t("sortNewest") : t("sortOldest")}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <UsageTable
                report={report}
                period={view.period}
                newestFirst={view.newestFirst}
                splitModels={view.splitModels}
              />
              <CostNotes report={report} />
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
