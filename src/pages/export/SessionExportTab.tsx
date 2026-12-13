// 「导出」页的会话页签：所有文件夹的会话按时间从新到旧列出，勾选后导出。

import { useCallback, useEffect, useMemo, useState } from "react";
import { MessagesSquare } from "lucide-react";
import { SessionSelectionBar } from "@/components/sessions/SessionSelectionBar";
import { SessionRow, sessionKey } from "@/components/sessions/SessionRows";
import { Button, CenterMessage, Skeleton, Spinner } from "@/components/ui";
import { useProjects, useRecentSessions } from "@/hooks/queries";
import { useT } from "@/i18n";
import { errMessage } from "@/lib/api";
import type { AgentFilter, SessionSummary } from "@/lib/types";
import { formatNumber } from "@/lib/utils";

/** 一次读取的会话数；点「再显示」时按这个数追加 */
const PAGE_SIZE = 200;

const EMPTY_SESSIONS: SessionSummary[] = [];

export function SessionExportTab({ agentFilter }: { agentFilter: AgentFilter }) {
  const t = useT();
  const [project, setProject] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const projectsQ = useProjects(agentFilter);
  const folders = useMemo(
    () => (projectsQ.data ?? []).filter((item) => item.hasConversations),
    [projectsQ.data]
  );
  const sessionsQ = useRecentSessions(agentFilter, project || null, limit);
  const sessions = sessionsQ.data?.sessions ?? EMPTY_SESSIONS;
  const total = sessionsQ.data?.total ?? 0;

  // 选中的文件夹在当前来源下已经没有会话时，回到全部文件夹
  useEffect(() => {
    if (project && projectsQ.data && !folders.some((item) => item.path === project)) {
      setProject("");
    }
  }, [project, projectsQ.data, folders]);

  // 换来源或文件夹后从第一批重新读
  useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [agentFilter, project]);

  // 列表变化后，丢掉已不在列表里的选择
  useEffect(() => {
    if (!sessionsQ.data) return;
    const keys = new Set(sessionsQ.data.sessions.map(sessionKey));
    setSelected((previous) => {
      const next = new Set([...previous].filter((key) => keys.has(key)));
      return next.size === previous.size ? previous : next;
    });
  }, [sessionsQ.data]);

  const toggleSelected = useCallback((key: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const picked = useMemo(
    () => sessions.filter((session) => selected.has(sessionKey(session))),
    [sessions, selected]
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{t("exportSessionsIntro")}</p>

      <div className="sticky top-0 z-10 -mx-2 bg-background/95 px-2 py-2 backdrop-blur-sm">
        <SessionSelectionBar
          picked={picked}
          total={sessions.length}
          onSelectAll={() => setSelected(new Set(sessions.map(sessionKey)))}
          onClear={() => setSelected(new Set())}
        >
          <select
            value={project}
            onChange={(event) => setProject(event.target.value)}
            aria-label={t("folderScope")}
            className="h-7 max-w-[14rem] rounded-md border border-border bg-surface-2/60 px-2 text-xs text-foreground outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-ring/20"
          >
            <option value="">{t("allFolders")}</option>
            {folders.map((item) => (
              <option key={item.path} value={item.path}>
                {t("folderOption", {
                  name: item.name,
                  count: formatNumber(item.sessionCount),
                })}
              </option>
            ))}
          </select>
        </SessionSelectionBar>
      </div>

      {sessionsQ.isLoading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-20 w-full" />
          ))}
        </div>
      ) : sessionsQ.isError ? (
        <CenterMessage
          icon={<MessagesSquare size={28} />}
          title={t("loadFailed")}
          hint={errMessage(sessionsQ.error)}
        />
      ) : sessions.length === 0 ? (
        <CenterMessage
          icon={<MessagesSquare size={28} />}
          title={t("noSessionsToExport")}
          hint={t("noSessionsToExportHint")}
        />
      ) : (
        <>
          <div className="space-y-2.5">
            {sessions.map((session) => {
              const key = sessionKey(session);
              return (
                <SessionRow
                  key={key}
                  session={session}
                  showAgentBadge={agentFilter === "all"}
                  showProject={!project}
                  selectable
                  selected={selected.has(key)}
                  onToggle={() => toggleSelected(key)}
                />
              );
            })}
          </div>
          {total > sessions.length && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-xs text-muted">
              <span>
                {t("recentSessionsShown", {
                  shown: formatNumber(sessions.length),
                  total: formatNumber(total),
                })}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLimit((value) => value + PAGE_SIZE)}
                disabled={sessionsQ.isFetching}
              >
                {sessionsQ.isFetching && <Spinner className="h-3.5 w-3.5" />}
                {t("showMoreSessions", {
                  count: formatNumber(
                    Math.min(PAGE_SIZE, total - sessions.length)
                  ),
                })}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
