// 「导出」页：两个页签，「导出会话」在前，「导出 Prompt」在后；来源筛选两边共用。

import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, ListTree, MessagesSquare } from "lucide-react";
import { AgentFilterControl } from "@/components/AgentBadge";
import { useShownAgentFilter } from "@/hooks/queries";
import { useT, type DictKey } from "@/i18n";
import type { AgentFilter } from "@/lib/types";
import { cn } from "@/lib/utils";
import { PromptExportTab } from "./export/PromptExportTab";
import { SessionExportTab } from "./export/SessionExportTab";

type ExportTab = "sessions" | "prompts";

const TABS: { id: ExportTab; label: DictKey; icon: ReactNode }[] = [
  {
    id: "sessions",
    label: "exportTabSessions",
    icon: <MessagesSquare size={13} />,
  },
  { id: "prompts", label: "exportTabPrompts", icon: <ListTree size={13} /> },
];

export function Export() {
  const t = useT();
  const [chosenAgent, setAgentFilter] = useState<AgentFilter>("all");
  const agentFilter = useShownAgentFilter(chosenAgent);

  // 页签记在地址里（?tab=prompts），默认是导出会话
  const [params, setParams] = useSearchParams();
  const tab: ExportTab =
    params.get("tab") === "prompts" ? "prompts" : "sessions";
  const selectTab = (next: ExportTab) =>
    setParams(next === "prompts" ? { tab: "prompts" } : {}, { replace: true });

  // Prompt 页签第一次打开时才挂载（它一挂载就会请求预览），之后保留，切回来时填过的条件还在
  const [promptsMounted, setPromptsMounted] = useState(tab === "prompts");
  useEffect(() => {
    if (tab === "prompts") setPromptsMounted(true);
  }, [tab]);

  return (
    <div className="page-content space-y-4 py-6">
      <header className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
        <div className="min-w-[20rem] flex-1">
          <div className="flex items-center gap-2">
            <Download size={18} className="text-accent" />
            <h1 className="text-xl font-semibold text-foreground">
              {t("navExport")}
            </h1>
          </div>
          <p className="mt-1 text-xs text-muted">{t("exportPageIntro")}</p>
        </div>
        <div className="flex min-w-0 max-w-full items-center gap-2">
          <span className="shrink-0 text-xs font-medium text-muted max-[1080px]:hidden">
            {t("exportAgentSource")}
          </span>
          <AgentFilterControl
            value={agentFilter}
            onChange={setAgentFilter}
            ariaLabel={t("exportAgentSource")}
          />
        </div>
      </header>

      <div
        role="tablist"
        aria-label={t("navExport")}
        className="flex w-fit items-center rounded-lg border border-border bg-surface p-0.5"
      >
        {TABS.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-export-tab={id}
            onClick={() => selectTab(id)}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
              tab === id
                ? "bg-accent text-accent-fg"
                : "text-muted hover:text-foreground"
            )}
          >
            {icon}
            {t(label)}
          </button>
        ))}
      </div>

      <div role="tabpanel" hidden={tab !== "sessions"}>
        <SessionExportTab agentFilter={agentFilter} />
      </div>
      {promptsMounted && (
        <div role="tabpanel" hidden={tab !== "prompts"}>
          <PromptExportTab agentFilter={agentFilter} />
        </div>
      )}
    </div>
  );
}
