// 导出会话：点按钮后在原地弹出选项。单个会话与批量导出共用同一套选项、进度与结果。

import { useEffect, useMemo, useRef, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { Check, Download, FolderOpen } from "lucide-react";
import { Button, Spinner } from "@/components/ui";
import { getCurrentLang, useT, type DictKey } from "@/i18n";
import { api, errMessage } from "@/lib/api";
import type { ExportProgress, SessionRef } from "@/lib/types";
import { cn, formatNumber, pathBasename } from "@/lib/utils";
import { sessionKey } from "./SessionRows";

/** 后端批量导出进度事件名，与 Rust `EXPORT_PROGRESS_EVENT` 一致 */
const EXPORT_PROGRESS_EVENT = "export-progress";

/** 要导出的一个会话；文件夹与消息数用于命名和「将导出」的提示 */
export interface ExportTarget extends SessionRef {
  project: string;
  messageCount: number;
}

interface ExportOutcome {
  /** 单个 .md 文件、每个会话一份的文件夹，或合成的一份 .md */
  kind: "single" | "folder" | "merged";
  path: string | null;
  sessionCount: number;
  messageCount: number;
  fileCount: number;
}

const layoutOptions: { merge: boolean; labelKey: DictKey }[] = [
  { merge: false, labelKey: "exportOnePerSession" },
  { merge: true, labelKey: "exportMergedFile" },
];

/** 选中的会话都在同一个文件夹时用它命名导出结果；跨文件夹时留空 */
function commonProject(targets: ExportTarget[]): string {
  const first = targets[0]?.project ?? "";
  return targets.every((target) => target.project === first) ? first : "";
}

async function runExport(
  targets: ExportTarget[],
  merge: boolean,
  includeTools: boolean
): Promise<ExportOutcome> {
  const lang = getCurrentLang();
  // 只有一个会话时导出成单个文件：它可以直接发给别人，也能在「外部会话」里导入
  if (targets.length === 1) {
    const [only] = targets;
    const response = await api.exportConversation({
      agent: only.agent,
      sessionId: only.sessionId,
      includeTools,
      write: true,
      lang,
    });
    return {
      kind: "single",
      path: response.path,
      sessionCount: 1,
      messageCount: response.messageCount,
      fileCount: 1,
    };
  }
  const response = await api.exportSessions({
    project: commonProject(targets),
    sessions: targets.map(({ agent, sessionId }) => ({ agent, sessionId })),
    merge,
    includeTools,
    lang,
  });
  return {
    kind: response.merged ? "merged" : "folder",
    path: response.path,
    sessionCount: response.sessionCount,
    messageCount: response.messageCount,
    fileCount: response.fileCount,
  };
}

export function SessionExportButton({
  targets,
  label,
  title,
  variant = "outline",
}: {
  targets: ExportTarget[];
  label: string;
  title?: string;
  variant?: "primary" | "outline";
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [merge, setMerge] = useState(false);
  const [includeTools, setIncludeTools] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [outcome, setOutcome] = useState<ExportOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);

  const many = targets.length > 1;
  const targetsKey = useMemo(
    () => targets.map(sessionKey).join("\n"),
    [targets]
  );
  const messageTotal = useMemo(
    () => targets.reduce((sum, target) => sum + target.messageCount, 0),
    [targets]
  );

  // 选择或选项一变，上一次的结果就不再对应当前配置
  useEffect(() => {
    setOutcome(null);
    setError(null);
  }, [targetsKey, merge, includeTools]);

  // 没有可导出的会话时收起
  useEffect(() => {
    if (targets.length === 0) setOpen(false);
  }, [targets.length]);

  // 点到浮层外面或按 Esc 收起；导出进行中保持打开，进度不被点没
  useEffect(() => {
    if (!open || exporting) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, exporting]);

  // 批量导出期间监听后端的解析进度
  useEffect(() => {
    if (!exporting) return;
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    listen<ExportProgress>(EXPORT_PROGRESS_EVENT, (event) => {
      setProgress(event.payload);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        /* 非 Tauri 环境没有事件通道 */
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [exporting]);

  const handleExport = async () => {
    if (exporting || targets.length === 0) return;
    setExporting(true);
    setError(null);
    setOutcome(null);
    setProgress(many ? { done: 0, total: targets.length } : null);
    try {
      setOutcome(await runExport(targets, merge, includeTools));
    } catch (exportError) {
      setError(errMessage(exportError));
    } finally {
      setExporting(false);
      setProgress(null);
    }
  };

  const reveal = async () => {
    if (!outcome?.path) return;
    try {
      await api.revealPath(outcome.path);
    } catch {
      /* 文件可能已被移动 */
    }
  };

  const determinate = exporting && progress !== null && progress.total > 0;

  return (
    <div ref={root} className="relative">
      <Button
        size="sm"
        variant={open ? "subtle" : variant}
        onClick={() => setOpen((value) => !value)}
        disabled={targets.length === 0}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={title}
        data-session-export-button
      >
        <Download size={13} />
        {label}
      </Button>

      {open && (
        <div
          role="dialog"
          aria-label={label}
          data-session-export-options
          className="absolute right-0 top-full z-30 mt-1.5 w-[min(22rem,calc(100vw-2rem))] space-y-3 rounded-lg border border-border bg-surface p-3 text-left shadow-xl"
        >
          {many && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted">
                  {t("exportLayoutLabel")}
                </span>
                <div className="flex items-center rounded-lg border border-border bg-background p-0.5">
                  {layoutOptions.map((option) => (
                    <button
                      key={option.labelKey}
                      type="button"
                      onClick={() => setMerge(option.merge)}
                      aria-pressed={merge === option.merge}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                        merge === option.merge
                          ? "bg-accent text-accent-fg"
                          : "text-muted hover:text-foreground"
                      )}
                    >
                      {t(option.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
              {merge && (
                <p className="text-[11px] leading-relaxed text-muted">
                  {t("exportMergedHint")}
                </p>
              )}
            </div>
          )}

          <div className="space-y-1">
            <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={includeTools}
                onChange={(event) => setIncludeTools(event.target.checked)}
                className="accent-[var(--accent)]"
              />
              {t("includeToolsLabel")}
            </label>
            <p className="pl-5 text-[11px] leading-relaxed text-muted">
              {t("includeToolsHint")}
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border pt-2.5">
            <span className="min-w-0 text-[11px] leading-relaxed text-muted">
              {many
                ? t("willExportSessions", {
                    sessions: formatNumber(targets.length),
                    messages: formatNumber(messageTotal),
                  })
                : t("willExportOneSession")}
            </span>
            <Button
              size="sm"
              className="shrink-0"
              onClick={handleExport}
              disabled={exporting}
              data-session-export-confirm
            >
              {exporting ? (
                <Spinner className="border-accent-fg/40 border-t-accent-fg" />
              ) : (
                <Download size={13} />
              )}
              {exporting
                ? determinate
                  ? t("exportingProgress", {
                      done: formatNumber(progress.done),
                      total: formatNumber(progress.total),
                    })
                  : t("exporting")
                : t("confirmExport")}
            </Button>
          </div>

          {determinate && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
              className="h-1 overflow-hidden rounded bg-accent/15"
            >
              <div
                className="h-full bg-accent transition-[width] duration-150"
                style={{
                  width: `${Math.min(100, (progress.done / progress.total) * 100)}%`,
                }}
              />
            </div>
          )}

          {error && (
            <p className="text-xs text-danger" role="alert">
              {t("exportFailed", { error })}
            </p>
          )}
          {outcome && (
            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
              data-session-export-result
            >
              <Check size={13} className="shrink-0 text-success" />
              <span className="min-w-0 break-all text-foreground">
                {outcome.kind === "single"
                  ? t("exportedMessages", {
                      count: formatNumber(outcome.messageCount),
                    })
                  : t("exportedSessionsTo", {
                      count: formatNumber(outcome.sessionCount),
                    })}{" "}
                <span className="font-medium" title={outcome.path ?? undefined}>
                  {outcome.path
                    ? pathBasename(outcome.path)
                    : t("notWrittenToFile")}
                </span>
                {outcome.kind === "folder" && (
                  <span className="text-muted">
                    {" "}
                    {t("exportedFolderNote", {
                      files: formatNumber(outcome.fileCount),
                    })}
                  </span>
                )}
              </span>
              {outcome.path && (
                <button
                  type="button"
                  onClick={reveal}
                  className="flex items-center gap-1 text-accent transition-colors hover:underline"
                >
                  <FolderOpen size={12} />
                  {t("revealInFinder")}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
