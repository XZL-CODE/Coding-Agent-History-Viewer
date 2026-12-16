import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Folder,
  GitBranch,
  MessageSquare,
  Terminal,
} from "lucide-react";
import { useConversation } from "@/hooks/queries";
import { useCopy } from "@/hooks/useCopy";
import { useT } from "@/i18n";
import { Badge, Button, CenterMessage, Skeleton } from "@/components/ui";
import type { Agent, ChatMessage } from "@/lib/types";
import {
  absoluteTime,
  encodePath,
  formatDuration,
  formatNumber,
  prettyPath,
} from "@/lib/utils";
import { errMessage } from "@/lib/api";
import { AgentBadge } from "@/components/AgentBadge";
import { ContentWidthFrame } from "@/components/conversation/ContentWidth";
import { ConversationView } from "@/components/conversation/ConversationView";
import type { SessionPageProps } from "@/components/conversation/memory";
import { buildOutline } from "@/components/conversation/Outline";
import { useTabs } from "@/components/tabs/TabsProvider";
import { UsagePanel } from "@/components/conversation/UsagePanel";
import { buildSubagentCards } from "@/components/conversation/SubagentUsage";
import {
  SessionExportButton,
  type ExportTarget,
} from "@/components/sessions/SessionExport";

const EMPTY_MESSAGES: ChatMessage[] = [];

/**
 * 在终端中继续该会话的命令；Antigravity 与 Grok Build 来源按写入它的程序区分。
 * Grok Build 桌面应用与 DeepSeek Harness（没有公开的按 id 恢复参数）的会话没有命令，返回 null。
 */
function resumeCommandFor(
  agent: Agent,
  source: string | null,
  sessionId: string
): string | null {
  switch (agent) {
    case "codex":
      return `codex resume ${sessionId}`;
    case "antigravity":
      return source === "gemini-cli"
        ? `gemini --resume ${sessionId}`
        : `agy --conversation ${sessionId}`;
    case "grok":
      if (source === "grok-tui" || source === "grok-cli") return `grok --resume ${sessionId}`;
      if (source === "cursor-cli") return `cursor-agent --resume ${sessionId}`;
      return null;
    case "deepseek":
      return null;
    case "freehand":
      return `freehand --resume ${sessionId}`;
    default:
      return `claude --resume ${sessionId}`;
  }
}

/** 本机会话详情，显示在会话标签里 */
export function ConversationDetail({
  agent,
  sessionId,
  jump,
  memory,
  onMemoryChange,
  onLoaded,
}: { agent: Agent; sessionId: string } & SessionPageProps) {
  const t = useT();
  const { activate } = useTabs();
  const { data, isLoading, isError, error } = useConversation(agent, sessionId);
  const { copied, copy } = useCopy();

  // 加载出来后把标题（第一句 Prompt）、文件夹与来源报给标签
  useEffect(() => {
    if (!data) return;
    onLoaded({
      title: buildOutline(data.messages)[0]?.preview ?? "",
      project: data.project,
      agent: data.agent,
    });
  }, [data, onLoaded]);

  const messages = data?.messages ?? EMPTY_MESSAGES;
  const subagentCards = useMemo(
    () => buildSubagentCards(data?.usageBreakdown.bySubagent ?? []),
    [data]
  );

  // 导出按钮的目标：就是当前这一个会话
  const exportTargets = useMemo<ExportTarget[]>(
    () =>
      data
        ? [
            {
              agent: data.agent,
              sessionId: data.sessionId,
              project: data.project,
              messageCount: data.messages.length,
            },
          ]
        : [],
    [data]
  );

  // 在终端中恢复该会话的命令；没有命令的会话不显示按钮
  const resumeBase = data
    ? resumeCommandFor(data.agent, data.source, data.sessionId)
    : null;
  const resumeCommand =
    data && resumeBase
      ? [data.project ? `cd "${data.project}" && ` : "", resumeBase].join("")
      : "";

  return (
    <ContentWidthFrame>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => activate(null)}
        title={t("backToBrowse")}
        className="mb-4 -ml-2"
      >
        <ArrowLeft size={14} />
        {t("back")}
      </Button>

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : isError ? (
        <CenterMessage
          icon={<MessageSquare size={28} />}
          title={t("cannotLoadConversation")}
          hint={errMessage(error)}
        />
      ) : data ? (
        <ConversationView
          messages={messages}
          subagentCards={subagentCards}
          jump={jump}
          memory={memory}
          onMemoryChange={onMemoryChange}
          header={({ turns, jumpTo, callIndexByKey, messageIndexByUuid }) => (
            <div className="mb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-lg font-semibold text-foreground">
                  {t("conversationDetailTitle")}
                </h1>
                <div className="flex flex-wrap items-center gap-2">
                  {resumeCommand && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => copy(resumeCommand)}
                      title={resumeCommand}
                    >
                      {copied ? (
                        <Check size={13} className="text-success" />
                      ) : (
                        <Terminal size={13} />
                      )}
                      {copied ? t("copied") : t("copyResumeCommand")}
                    </Button>
                  )}
                  <SessionExportButton
                    targets={exportTargets}
                    label={t("exportSessionButton")}
                    title={t("exportSessionTitle")}
                  />
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted">
                <AgentBadge agent={data.agent} />
                {data.project && (
                  <Link
                    to={`/project/${encodePath(data.project)}`}
                    className="flex items-center gap-1 transition-colors hover:text-accent"
                    title={data.project}
                  >
                    <Folder size={11} />
                    {prettyPath(data.project)}
                  </Link>
                )}
                {data.gitBranch && (
                  <span className="flex items-center gap-1">
                    <GitBranch size={11} />
                    {data.gitBranch}
                  </span>
                )}
                {data.cliVersion && (
                  <Badge tone="muted">CLI {data.cliVersion}</Badge>
                )}
                {data.source && (
                  <span>{t("conversationSource", { source: data.source })}</span>
                )}
                {data.models.length > 0 && (
                  <span
                    className="max-w-[min(100%,24rem)] truncate"
                    title={data.models.join(", ")}
                  >
                    {t("conversationModels", {
                      models: data.models.join(", "),
                    })}
                  </span>
                )}
                <span>
                  {absoluteTime(data.startedAt)} ~ {absoluteTime(data.endedAt)}
                </span>
                <span>
                  · {t("messagesCount", { count: formatNumber(messages.length) })}
                </span>
                {data.endedAt > data.startedAt && (
                  <span>
                    ·{" "}
                    {t("conversationDuration", {
                      duration: formatDuration(data.endedAt - data.startedAt),
                    })}
                  </span>
                )}
              </div>

              <UsagePanel
                agent={data.agent}
                usage={data.usage}
                breakdown={data.usageBreakdown}
                turns={turns}
                callIndexByKey={callIndexByKey}
                messageIndexByUuid={messageIndexByUuid}
                onJump={jumpTo}
              />
            </div>
          )}
        />
      ) : null}
    </ContentWidthFrame>
  );
}
