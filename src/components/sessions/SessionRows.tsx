// 会话列表的一行：文件夹页的会话页签与「导出」页共用。

import { Clock, Folder, GitBranch } from "lucide-react";
import { AgentBadge } from "@/components/AgentBadge";
import { Badge } from "@/components/ui";
import { useT } from "@/i18n";
import { clipChars, plainSummary } from "@/lib/plainText";
import { SessionLink } from "@/components/tabs/SessionLink";
import type { SessionRef, SessionSummary } from "@/lib/types";
import {
  absoluteTime,
  cn,
  formatDuration,
  formatNumber,
  formatTokens,
  formatUsageCost,
  pathBasename,
} from "@/lib/utils";

/** 选择集的键：同一 session ID 可能同时存在于两个产品，必须带 agent */
export function sessionKey(session: SessionRef): string {
  return `${session.agent}:${session.sessionId}`;
}

export function sessionDuration(session: SessionSummary): number {
  return Math.max(session.endedAt - session.startedAt, 0);
}

function SessionRowContent({
  session,
  showAgentBadge,
  showProject,
}: {
  session: SessionSummary;
  showAgentBadge: boolean;
  showProject: boolean;
}) {
  const t = useT();
  const duration = sessionDuration(session);
  const tokens = session.usage.totalTokensIncludingCache;
  return (
    <>
      <div className="line-clamp-2 text-sm font-medium text-foreground">
        {plainSummary(session.title) || t("untitledSession")}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
        {showAgentBadge && <AgentBadge agent={session.agent} />}
        {showProject && session.project && (
          <span
            className="flex max-w-[min(100%,16rem)] items-center gap-1"
            title={session.project}
          >
            <Folder size={11} className="shrink-0" />
            <span className="truncate">{pathBasename(session.project)}</span>
          </span>
        )}
        <span>{absoluteTime(session.startedAt)}</span>
        <span>
          {t("messagesCount", { count: formatNumber(session.messageCount) })}
        </span>
        {duration > 0 && (
          <span className="flex items-center gap-1">
            <Clock size={11} />
            {formatDuration(duration)}
          </span>
        )}
        {tokens > 0 && (
          <span
            className="font-medium text-foreground"
            title={t("tokenTotalSuffix", { value: formatNumber(tokens) })}
          >
            {t("tokensUnit", { value: formatTokens(tokens) })} ·{" "}
            {formatUsageCost(session.usage)}
            {session.usage.estimatedTokens > 0 && ` · ${t("estimatedTag")}`}
          </span>
        )}
        {session.gitBranch && (
          <span className="flex items-center gap-1">
            <GitBranch size={11} />
            {session.gitBranch}
          </span>
        )}
        {session.cliVersion && (
          <Badge tone="muted">CLI {session.cliVersion}</Badge>
        )}
        {session.models.length > 0 && (
          <span
            className="max-w-[min(100%,20rem)] truncate"
            title={session.models.join(", ")}
          >
            {session.models.join(", ")}
          </span>
        )}
        {session.source && <Badge tone="outline">{session.source}</Badge>}
      </div>
    </>
  );
}

const rowClass =
  "block rounded-lg border bg-surface p-3.5 transition-[border-color,box-shadow] hover:border-accent/40 hover:shadow-sm";

/** 普通模式是进入详情的链接；选择模式下整行变成一个复选框 */
export function SessionRow({
  session,
  showAgentBadge,
  showProject = false,
  selectable,
  selected,
  onToggle,
}: {
  session: SessionSummary;
  showAgentBadge: boolean;
  /** 跨文件夹的列表里显示会话所在的文件夹 */
  showProject?: boolean;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
}) {
  const content = (
    <SessionRowContent
      session={session}
      showAgentBadge={showAgentBadge}
      showProject={showProject}
    />
  );
  if (!selectable) {
    return (
      <SessionLink
        target={{
          kind: "conversation",
          agent: session.agent,
          sessionId: session.sessionId,
        }}
        options={{
          title: clipChars(plainSummary(session.title), 90),
          project: session.project,
        }}
        className={cn(rowClass, "border-border")}
      >
        {content}
      </SessionLink>
    );
  }
  return (
    <div
      role="checkbox"
      aria-checked={selected}
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          onToggle();
        }
      }}
      className={cn(
        rowClass,
        "flex cursor-pointer select-none items-start gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        selected ? "border-accent/60 bg-accent/5" : "border-border"
      )}
    >
      <input
        type="checkbox"
        checked={selected}
        readOnly
        tabIndex={-1}
        className="pointer-events-none mt-0.5 shrink-0 accent-[var(--accent)]"
      />
      <div className="min-w-0 flex-1">{content}</div>
    </div>
  );
}
