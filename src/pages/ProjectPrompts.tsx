import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useParams } from "react-router-dom";
import { Download, Folder, ListTree, MessagesSquare, X } from "lucide-react";
import { useStore } from "@/store";
import {
  useProjectPrompts,
  useProjectSessions,
  useProjects,
} from "@/hooks/queries";
import { PromptList } from "@/components/PromptList";
import { Badge, Button, CenterMessage, Skeleton } from "@/components/ui";
import { useT, type DictKey } from "@/i18n";
import type { SessionSummary, SortMode } from "@/lib/types";
import { cn, formatNumber, pathBasename } from "@/lib/utils";
import { errMessage } from "@/lib/api";
import { AgentBadge, AgentFilterControl } from "@/components/AgentBadge";
import { SessionSelectionBar } from "@/components/sessions/SessionSelectionBar";
import {
  SessionRow,
  sessionDuration,
  sessionKey,
} from "@/components/sessions/SessionRows";

const sortOptions: { value: SortMode; labelKey: DictKey }[] = [
  { value: "newest", labelKey: "sortNewest" },
  { value: "oldest", labelKey: "sortOldest" },
  { value: "longest", labelKey: "sortLongest" },
];

type FolderTab = "sessions" | "prompts";

type SessionSort = "newest" | "cost" | "messages" | "duration";

const sessionSortOptions: { value: SessionSort; labelKey: DictKey }[] = [
  { value: "newest", labelKey: "sortNewest" },
  { value: "cost", labelKey: "sortByCost" },
  { value: "messages", labelKey: "sortByMessages" },
  { value: "duration", labelKey: "sortByDuration" },
];

function sortSessions(list: SessionSummary[], sort: SessionSort) {
  const sorted = [...list];
  switch (sort) {
    case "cost":
      sorted.sort(
        (a, b) =>
          b.usage.estCostUsd - a.usage.estCostUsd ||
          b.usage.totalTokensIncludingCache - a.usage.totalTokensIncludingCache
      );
      break;
    case "messages":
      sorted.sort((a, b) => b.messageCount - a.messageCount);
      break;
    case "duration":
      sorted.sort((a, b) => sessionDuration(b) - sessionDuration(a));
      break;
    default:
      sorted.sort((a, b) => b.startedAt - a.startedAt);
  }
  return sorted;
}

function ListSkeleton() {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-20 w-full" />
      ))}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  count,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  /** 该页签下的条数；还没读到时不显示 */
  count?: number;
  children: ReactNode;
}) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "bg-accent text-accent-fg"
          : "text-muted hover:text-foreground"
      )}
    >
      {icon}
      {children}
      {count !== undefined && (
        <span className={cn("tabular-nums", !active && "text-muted/80")}>
          {formatNumber(count)}
        </span>
      )}
    </button>
  );
}

function SortControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; labelKey: DictKey }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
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

export function ProjectPrompts() {
  const params = useParams();
  const projectPath = params.encoded ?? "";
  const name = pathBasename(projectPath);

  // 「当前文件夹」由 Layout 根据路由统一登记
  const { includeCommands, projectAgentFilter, setProjectAgentFilter } =
    useStore();
  const t = useT();
  const [sort, setSort] = useState<SortMode>("newest");
  const [sessionSort, setSessionSort] = useState<SessionSort>("newest");
  // 用户点过的页签；没点过时默认看会话，只有这个文件夹没有会话记录才默认看 Prompt
  const [chosenTab, setChosenTab] = useState<FolderTab | null>(null);

  // 导出模式：会话行变成勾选框，选择集只对当前列表有效
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const projectsQ = useProjects(projectAgentFilter);
  const info = projectsQ.data?.find((p) => p.path === projectPath);
  const tab: FolderTab =
    chosenTab ?? (info && !info.hasConversations ? "prompts" : "sessions");
  const promptsQ = useProjectPrompts(
    projectPath,
    sort,
    includeCommands,
    projectAgentFilter
  );
  const sessionsQ = useProjectSessions(
    tab === "sessions" ? projectPath : null,
    projectAgentFilter
  );

  // memo 保持引用稳定：PromptList 以 items 引用变化作为重置分批的信号
  const promptItems = useMemo(
    () => (promptsQ.data ?? []).map((entry) => ({ entry })),
    [promptsQ.data]
  );
  const sessions = useMemo(
    () => sortSessions(sessionsQ.data ?? [], sessionSort),
    [sessionsQ.data, sessionSort]
  );

  // 切换文件夹时回到默认页签；切换文件夹或离开会话页签时退出导出模式
  useEffect(() => {
    setChosenTab(null);
    setSelecting(false);
    setSelected(new Set());
  }, [projectPath]);
  useEffect(() => {
    if (tab !== "sessions") {
      setSelecting(false);
      setSelected(new Set());
    }
  }, [tab]);
  // 列表变化（如切换来源筛选）后，丢掉已不在列表里的选择
  useEffect(() => {
    const keys = new Set((sessionsQ.data ?? []).map(sessionKey));
    setSelected((previous) => {
      const next = new Set([...previous].filter((key) => keys.has(key)));
      return next.size === previous.size ? previous : next;
    });
  }, [sessionsQ.data]);

  const toggleSelecting = () => {
    setSelecting((value) => !value);
    setSelected(new Set());
  };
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
    <div className="page-content py-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[20rem] flex-1">
          <div className="flex items-center gap-2">
            <Folder size={18} className="shrink-0 text-accent" />
            <h1 className="min-w-0 break-words text-xl font-semibold text-foreground">
              {name}
            </h1>
          </div>
          <p className="mt-1 break-all text-xs text-muted">{projectPath}</p>
          {info && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {info.commandCount > 0 && (
                <Badge tone="muted">
                  {t("commandCountLabel", {
                    count: formatNumber(info.commandCount),
                  })}
                </Badge>
              )}
              {info.agents.map((agent) => (
                <AgentBadge key={agent} agent={agent} />
              ))}
            </div>
          )}
        </div>
        <div className="flex min-w-0 max-w-full items-center gap-2">
          <span className="shrink-0 text-xs font-medium text-muted max-[1080px]:hidden">
            {t("projectAgentSource")}
          </span>
          <AgentFilterControl
            value={projectAgentFilter}
            onChange={setProjectAgentFilter}
            ariaLabel={t("projectAgentSource")}
          />
        </div>
      </div>

      <div className="sticky top-0 z-10 -mx-2 mb-3 flex items-center justify-between gap-2 border-b border-border bg-background/95 px-2 py-3 backdrop-blur-sm">
        <div
          role="tablist"
          className="flex items-center rounded-lg border border-border bg-surface p-0.5"
        >
          <TabButton
            active={tab === "sessions"}
            onClick={() => setChosenTab("sessions")}
            icon={<MessagesSquare size={13} />}
            count={info?.sessionCount}
          >
            {t("sessionsTab")}
          </TabButton>
          <TabButton
            active={tab === "prompts"}
            onClick={() => setChosenTab("prompts")}
            icon={<ListTree size={13} />}
            count={promptsQ.data?.length ?? info?.promptCount}
          >
            {t("promptsTab")}
          </TabButton>
        </div>

        {tab === "prompts" ? (
          <SortControl options={sortOptions} value={sort} onChange={setSort} />
        ) : (
          <div className="flex items-center gap-2">
            <SortControl
              options={sessionSortOptions}
              value={sessionSort}
              onChange={setSessionSort}
            />
            {sessions.length > 0 && (
              <Button
                variant={selecting ? "subtle" : "outline"}
                size="sm"
                onClick={toggleSelecting}
                aria-pressed={selecting}
                title={selecting ? undefined : t("exportSessionsHint")}
                data-export-sessions-toggle
              >
                {selecting ? <X size={13} /> : <Download size={13} />}
                {t(selecting ? "exitExportMode" : "exportSessions")}
              </Button>
            )}
          </div>
        )}
      </div>

      {tab === "prompts" ? (
        promptsQ.isLoading ? (
          <ListSkeleton />
        ) : promptsQ.isError ? (
          <CenterMessage
            icon={<Folder size={28} />}
            title={t("loadFailed")}
            hint={errMessage(promptsQ.error)}
          />
        ) : promptItems.length > 0 ? (
          <PromptList
            items={promptItems}
            showAgentBadge={projectAgentFilter === "all"}
          />
        ) : (
          <CenterMessage
            icon={<Folder size={28} />}
            title={t("noPromptsInFolder")}
            hint={includeCommands ? undefined : t("noPromptsInFolderHint")}
          />
        )
      ) : sessionsQ.isLoading ? (
        <ListSkeleton />
      ) : sessionsQ.isError ? (
        <CenterMessage
          icon={<MessagesSquare size={28} />}
          title={t("loadFailed")}
          hint={errMessage(sessionsQ.error)}
        />
      ) : sessions.length > 0 ? (
        <>
          {selecting && (
            <div className="mb-3">
              <SessionSelectionBar
                picked={picked}
                total={sessions.length}
                onSelectAll={() =>
                  setSelected(new Set(sessions.map(sessionKey)))
                }
                onClear={() => setSelected(new Set())}
              />
            </div>
          )}
          <div className="space-y-2.5">
            {sessions.map((s) => {
              const key = sessionKey(s);
              return (
                <SessionRow
                  key={key}
                  session={s}
                  showAgentBadge={projectAgentFilter === "all"}
                  selectable={selecting}
                  selected={selected.has(key)}
                  onToggle={() => toggleSelected(key)}
                />
              );
            })}
          </div>
        </>
      ) : (
        <CenterMessage
          icon={<MessagesSquare size={28} />}
          title={t("noConversationsInFolder")}
          hint={t("noConversationsInFolderHint")}
        />
      )}
    </div>
  );
}
