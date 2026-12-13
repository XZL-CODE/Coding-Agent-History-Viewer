import { Layers3 } from "lucide-react";
import type { Agent, AgentFilter } from "@/lib/types";
import { useT, type DictKey } from "@/i18n";
import { useEnabledAgents } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { Badge } from "./ui";

export const AGENT_LABEL: Record<Agent, DictKey> = {
  claude: "agentClaude",
  codex: "agentCodex",
  antigravity: "agentAntigravity",
  grok: "agentGrok",
  deepseek: "agentDeepSeek",
  freehand: "agentFreehand",
};
const AGENT_TONE = {
  claude: "warning",
  codex: "success",
  antigravity: "info",
  grok: "grok",
  deepseek: "deepseek",
  freehand: "freehand",
} as const satisfies Record<Agent, string>;
export const AGENT_DOT: Record<Agent, string> = {
  claude: "bg-warning",
  codex: "bg-success",
  antigravity: "bg-info",
  grok: "bg-grok",
  deepseek: "bg-deepseek",
  freehand: "bg-freehand",
};
/** 图表里各来源的填充色，与徽章同色 */
export const AGENT_COLOR: Record<Agent, string> = {
  claude: "var(--warning)",
  codex: "var(--success)",
  antigravity: "var(--info)",
  grok: "var(--grok)",
  deepseek: "var(--deepseek)",
  freehand: "var(--freehand)",
};

export function AgentBadge({
  agent,
  className,
}: {
  agent: Agent;
  className?: string;
}) {
  const t = useT();
  return (
    <Badge tone={AGENT_TONE[agent]} className={className} data-agent-badge={agent}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {t(AGENT_LABEL[agent])}
    </Badge>
  );
}

export function AgentFilterControl({
  value,
  onChange,
  className,
  compact = false,
  ariaLabel,
}: {
  value: AgentFilter;
  onChange: (value: AgentFilter) => void;
  className?: string;
  compact?: boolean;
  ariaLabel?: string;
}) {
  const t = useT();
  // 只列设置里没有停用的来源
  const options: AgentFilter[] = [...useEnabledAgents(), "all"];
  return (
    <div
      className={cn(
        "inline-flex max-w-full items-center rounded-lg border border-border bg-background p-0.5",
        // 页面里的完整名称放不下一行时折成多行，每行按钮平分宽度；侧栏自带栅格
        !compact && "flex-wrap [&>button]:flex-auto",
        className
      )}
      role="group"
      aria-label={ariaLabel ?? t("agentFilterLabel")}
      data-agent-filter={ariaLabel ?? t("agentFilterLabel")}
    >
      {options.map((option) => {
        const fullLabel = option === "all" ? t("agentAll") : t(AGENT_LABEL[option]);
        const shortLabel =
          option === "claude"
            ? t("agentClaudeShort")
            : option === "deepseek"
              ? t("agentDeepSeekShort")
              : fullLabel;
        const label = compact ? shortLabel : fullLabel;

        return (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            title={compact ? fullLabel : undefined}
            className={cn(
              "flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors",
              value === option
                ? "bg-accent text-accent-fg"
                : "text-muted hover:text-foreground"
            )}
          >
            {option === "all" ? (
              <Layers3 size={13} aria-hidden />
            ) : (
              <span
                className={cn("h-1.5 w-1.5 shrink-0 rounded-full", AGENT_DOT[option])}
                aria-hidden
              />
            )}
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
