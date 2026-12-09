// Token 用量页的三块内容：各 Harness 的合计卡片、按 Harness 堆叠的用量柱状图、明细表。

import { Fragment, useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useT, type DictKey } from "@/i18n";
import type {
  Agent,
  UsagePeriod,
  UsageReport,
  UsageReportRow,
  UsageSlice,
  UsageTotals,
} from "@/lib/types";
import {
  AGENTS,
  cn,
  formatNumber,
  formatPercent,
  formatTokens,
  formatUsageCost,
} from "@/lib/utils";
import { AGENT_COLOR, AGENT_LABEL, AgentBadge } from "./AgentBadge";
import { UsageQualityTags } from "./UsageQuality";

const AXIS = "var(--muted)";
const GRID = "var(--border)";
/** 堆叠段之间的空隙与柱顶圆角（px） */
const SEGMENT_GAP = 2;
const BAR_RADIUS = 4;

function shortModel(model: string): string {
  return model.replace(/^claude-/, "");
}

/** 明细表与图表横轴上的分组名：日期原样，月份原样，Harness 显示徽章 */
export function periodColumnKey(period: UsagePeriod): DictKey {
  switch (period) {
    case "week":
      return "usageColWeek";
    case "month":
      return "usageColMonth";
    case "agent":
      return "usageColHarness";
    default:
      return "usageColDay";
  }
}

/* ----------------------------- 合计卡片 ----------------------------- */

function TotalsLines({ totals, share }: { totals: UsageTotals; share?: number }) {
  const t = useT();
  return (
    <div className="mt-1 space-y-0.5 text-[11px] leading-relaxed text-muted">
      <div>
        <span className="font-medium text-foreground">{formatUsageCost(totals)}</span>
        {" · "}
        {t("usageCallsLine", { count: formatNumber(totals.messages) })}
      </div>
      <div>
        {t("inputOutputLine", {
          input: formatTokens(totals.uncachedInput),
          output: formatTokens(totals.output),
        })}
      </div>
      <div>
        {t("cacheReadLine", { value: formatTokens(totals.cacheRead) })}
        {" · "}
        {t("cacheCreationLine", { value: formatTokens(totals.cacheCreation) })}
      </div>
      {share !== undefined && (
        <div>{t("usageShareLine", { value: formatPercent(share) })}</div>
      )}
    </div>
  );
}

/** 合计一张，筛选后每个有调用的 Harness 一张，Token 多的在前 */
export function HarnessCards({ report }: { report: UsageReport }) {
  const t = useT();
  const total = report.totals.totalTokensIncludingCache;
  return (
    <div
      className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3"
      data-usage-cards
    >
      <div className="rounded-lg border border-accent/50 bg-accent/5 p-4">
        <div className="text-xs text-muted">{t("usageTotalCard")}</div>
        <div
          className="mt-1.5 text-2xl font-semibold text-foreground"
          title={formatNumber(total)}
        >
          {formatTokens(total)}
        </div>
        <TotalsLines totals={report.totals} />
      </div>
      {report.byAgent.map((slice) => (
        <div
          key={slice.agent}
          className="rounded-lg border border-border bg-surface p-4"
        >
          <AgentBadge agent={slice.agent} />
          <div
            className="mt-1.5 text-2xl font-semibold text-foreground"
            title={formatNumber(slice.totalTokensIncludingCache)}
          >
            {formatTokens(slice.totalTokensIncludingCache)}
          </div>
          <TotalsLines
            totals={slice}
            share={total > 0 ? slice.totalTokensIncludingCache / total : undefined}
          />
        </div>
      ))}
    </div>
  );
}

/* ----------------------------- 堆叠柱状图 ----------------------------- */

type ChartRow = { key: string; row: UsageReportRow } & Partial<Record<Agent, number>>;

interface SegmentProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
  payload?: ChartRow;
}

/**
 * 一个 Harness 在一根柱子里的一段：与下面一段之间留出空隙，整根柱子最上面那段圆角，
 * 贴着基线的一端保持直角。
 */
function segmentShape(agent: Agent, stack: readonly Agent[]) {
  // recharts 把形状参数声明为 unknown，这里按 Bar 实际传入的字段取用
  return function Segment(props: unknown) {
    const { x = 0, y = 0, width = 0, height = 0, fill, payload } = props as SegmentProps;
    if (!payload || height <= 0 || width <= 0) return <g />;
    const present = stack.filter((item) => (payload[item] ?? 0) > 0);
    const isTop = present[present.length - 1] === agent;
    const isBottom = present[0] === agent;
    const h = isBottom ? height : height - SEGMENT_GAP;
    if (h <= 0) return <g />;
    const r = isTop ? Math.min(BAR_RADIUS, width / 2, h) : 0;
    const bottom = y + h;
    const path = [
      `M${x},${bottom}`,
      `L${x},${y + r}`,
      r > 0 ? `Q${x},${y} ${x + r},${y}` : "",
      `L${x + width - r},${y}`,
      r > 0 ? `Q${x + width},${y} ${x + width},${y + r}` : "",
      `L${x + width},${bottom}`,
      "Z",
    ].join(" ");
    return <path d={path} fill={fill} />;
  };
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: { payload?: ChartRow }[];
  stack: readonly Agent[];
}

function UsageChartTooltip({ active, payload, stack }: ChartTooltipProps) {
  const t = useT();
  const data = payload?.[0]?.payload;
  if (!active || !data) return null;
  const row = data.row;
  // 与柱子自上而下的顺序一致
  const slices = [...stack]
    .reverse()
    .map((agent) => row.byAgent.find((slice) => slice.agent === agent))
    .filter((slice): slice is UsageSlice => !!slice);
  return (
    <div className="min-w-[190px] rounded-lg border border-border bg-surface px-2.5 py-2 text-xs shadow-lg">
      <div className="text-muted">{data.key}</div>
      <div className="mt-0.5 font-semibold text-foreground">
        {formatTokens(row.totalTokensIncludingCache)}
        <span className="ml-1.5 font-normal text-muted">{formatUsageCost(row)}</span>
      </div>
      <div className="mt-1.5 space-y-1">
        {slices.map((slice) => (
          <div key={slice.agent} className="flex items-center gap-2">
            <span
              className="h-0.5 w-3 shrink-0 rounded-full"
              style={{ background: AGENT_COLOR[slice.agent] }}
              aria-hidden
            />
            <span className="font-medium text-foreground">
              {formatTokens(slice.totalTokensIncludingCache)}
            </span>
            <span className="min-w-0 flex-1 truncate text-muted">
              {t(AGENT_LABEL[slice.agent])}
            </span>
            <span className="text-muted">{formatUsageCost(slice)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 按时间分组时的柱状图：每个分组一根柱子，按 Harness 堆叠，颜色跟随 Harness */
export function UsageChart({
  report,
  period,
}: {
  report: UsageReport;
  period: UsagePeriod;
}) {
  const t = useT();
  // 堆叠顺序固定为来源顺序，只放有调用的来源；颜色跟着来源走，不随筛选变化
  const stack = useMemo(
    () => AGENTS.filter((agent) => report.byAgent.some((slice) => slice.agent === agent)),
    [report.byAgent]
  );
  const data = useMemo<ChartRow[]>(
    () =>
      report.rows.map((row) => {
        const entry: ChartRow = { key: row.key, row };
        for (const slice of row.byAgent) {
          entry[slice.agent] = slice.totalTokensIncludingCache;
        }
        return entry;
      }),
    [report.rows]
  );
  const shapes = useMemo(
    () => Object.fromEntries(stack.map((agent) => [agent, segmentShape(agent, stack)])),
    [stack]
  );
  const tickFormatter = (key: string) => (period === "month" ? key : key.slice(5));

  return (
    <div>
      {stack.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted" data-usage-legend>
          {stack.map((agent) => (
            <span key={agent} className="flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 rounded-sm"
                style={{ background: AGENT_COLOR[agent] }}
                aria-hidden
              />
              {t(AGENT_LABEL[agent])}
            </span>
          ))}
        </div>
      )}
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -2 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="key"
            tick={{ fill: AXIS, fontSize: 10 }}
            tickFormatter={tickFormatter}
            interval="preserveStartEnd"
            minTickGap={24}
            stroke={GRID}
          />
          <YAxis
            tick={{ fill: AXIS, fontSize: 10 }}
            stroke={GRID}
            width={50}
            tickFormatter={(value: number) => formatTokens(value)}
          />
          <Tooltip
            content={<UsageChartTooltip stack={stack} />}
            cursor={{ fill: "var(--surface-2)" }}
            isAnimationActive={false}
          />
          {stack.map((agent) => (
            <Bar
              key={agent}
              dataKey={agent}
              stackId="tokens"
              fill={AGENT_COLOR[agent]}
              maxBarSize={24}
              shape={shapes[agent]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ----------------------------- 明细表 ----------------------------- */

function NumberCells({
  totals,
  strong = false,
}: {
  totals: UsageTotals;
  strong?: boolean;
}) {
  const cell = "px-2 py-2 text-right";
  const muted = strong ? "text-foreground" : "text-muted";
  const tokens = (value: number) => (
    <span title={formatNumber(value)}>{formatTokens(value)}</span>
  );
  return (
    <>
      <td className={cn(cell, muted)}>{formatNumber(totals.messages)}</td>
      <td className={cn(cell, muted)}>{tokens(totals.uncachedInput)}</td>
      <td className={cn(cell, muted)}>{tokens(totals.output)}</td>
      <td className={cn(cell, muted)}>{tokens(totals.cacheCreation)}</td>
      <td className={cn(cell, muted)}>{tokens(totals.cacheRead)}</td>
      <td className={cn(cell, "font-medium text-foreground")}>
        {tokens(totals.totalTokensIncludingCache)}
      </td>
      <td className="py-2 pl-2 text-right font-medium text-foreground">
        {formatUsageCost(totals)}
      </td>
    </>
  );
}

function ModelList({ slices }: { slices: UsageSlice[] }) {
  const t = useT();
  const names = [...new Set(slices.map((slice) => slice.model ?? ""))].filter(Boolean);
  const shown = names.slice(0, 3);
  return (
    <span className="block max-w-[240px] truncate text-muted" title={names.join("\n")}>
      {shown.map(shortModel).join(", ")}
      {names.length > shown.length &&
        ` ${t("usageModelsMore", { count: names.length - shown.length })}`}
    </span>
  );
}

export function UsageTable({
  report,
  period,
  newestFirst,
  splitModels,
}: {
  report: UsageReport;
  period: UsagePeriod;
  newestFirst: boolean;
  splitModels: boolean;
}) {
  const t = useT();
  const byAgent = period === "agent";
  // 按时间分组时可倒序；按 Harness 分组时保持 Token 多的在前
  const rows = useMemo(
    () => (!byAgent && newestFirst ? [...report.rows].reverse() : report.rows),
    [byAgent, newestFirst, report.rows]
  );
  const head = "px-2 pb-2 text-right font-medium";

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-xs" data-usage-table>
        <thead>
          <tr className="border-b border-border text-muted">
            <th className="pb-2 pr-2 text-left font-medium">{t(periodColumnKey(period))}</th>
            {!byAgent && (
              <th className="px-2 pb-2 text-left font-medium">{t("usageColHarness")}</th>
            )}
            <th className="px-2 pb-2 text-left font-medium">{t("usageColModels")}</th>
            <th className={head}>{t("usageColCalls")}</th>
            <th className={head}>{t("inputCol")}</th>
            <th className={head}>{t("outputCol")}</th>
            <th className={head}>{t("cacheCreationCol")}</th>
            <th className={head}>{t("cacheReadCol")}</th>
            <th className={head}>{t("totalTokensCol")}</th>
            <th className="pb-2 pl-2 text-right font-medium">{t("estCostCol")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Fragment key={row.key}>
              <tr className="border-b border-border/60">
                <td className="whitespace-nowrap py-2 pr-2 font-medium text-foreground">
                  {byAgent ? <AgentBadge agent={row.key as Agent} /> : row.key}
                </td>
                {!byAgent && (
                  <td className="px-2 py-2">
                    <span className="flex flex-wrap gap-1">
                      {row.byAgent.map((slice) => (
                        <AgentBadge key={slice.agent} agent={slice.agent} />
                      ))}
                    </span>
                  </td>
                )}
                <td className="px-2 py-2">
                  {splitModels ? null : <ModelList slices={row.byModel} />}
                </td>
                <NumberCells totals={row} />
              </tr>
              {splitModels &&
                row.byModel.map((slice) => (
                  <tr
                    key={`${row.key}:${slice.agent}:${slice.model}`}
                    className="border-b border-border/40 bg-surface-2/40"
                  >
                    <td className="py-1.5 pr-2" />
                    {!byAgent && (
                      <td className="px-2 py-1.5">
                        <AgentBadge agent={slice.agent} />
                      </td>
                    )}
                    <td className="px-2 py-1.5">
                      <span
                        className="block max-w-[240px] truncate text-foreground"
                        title={slice.model}
                      >
                        {shortModel(slice.model ?? "")}
                      </span>
                      {(slice.estimatedTokens > 0 || slice.approxPriceTokens > 0) && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          <UsageQualityTags
                            estimated={slice.estimatedTokens > 0}
                            approxPrice={slice.approxPriceTokens > 0}
                          />
                        </span>
                      )}
                    </td>
                    <NumberCells totals={slice} />
                  </tr>
                ))}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border font-medium">
            <td className="py-2 pr-2 text-foreground">{t("usageTotalRow")}</td>
            {!byAgent && <td className="px-2 py-2" />}
            <td className="px-2 py-2" />
            <NumberCells totals={report.totals} strong />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
