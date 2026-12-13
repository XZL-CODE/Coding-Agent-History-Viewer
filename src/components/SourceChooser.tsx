// 来源选择：侧栏「文件夹来源」旁的「管理」按钮与它的浮层。勾选即生效，不需要保存。

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { SlidersHorizontal } from "lucide-react";
import { useSettings } from "@/hooks/queries";
import { useSourceToggles } from "@/hooks/useSourceToggles";
import { useT } from "@/i18n";
import { sourceHasData } from "@/lib/sources";
import { AGENTS, cn } from "@/lib/utils";
import { AGENT_DOT, AGENT_LABEL } from "./AgentBadge";
import { Badge, Spinner } from "./ui";

/** 浮层与窗口边缘的最小间距 */
const EDGE_GAP = 8;
const MIN_WIDTH = 280;
const MAX_WIDTH = 340;

/** 浮层挂在 body 上、固定定位：左缘对齐标题行，宽度取标题行的宽度并限制在上下限内，不被侧栏裁掉 */
function usePopoverStyle(anchor: RefObject<HTMLElement | null>): CSSProperties | null {
  const [style, setStyle] = useState<CSSProperties | null>(null);

  const place = useCallback(() => {
    const row = anchor.current?.parentElement;
    if (!row) return;
    const rect = row.getBoundingClientRect();
    const width = Math.min(
      Math.max(rect.width, MIN_WIDTH),
      MAX_WIDTH,
      window.innerWidth - EDGE_GAP * 2
    );
    const left = Math.max(
      EDGE_GAP,
      Math.min(rect.left, window.innerWidth - width - EDGE_GAP)
    );
    const top = rect.bottom + 6;
    setStyle({
      left,
      top,
      width,
      maxHeight: Math.max(160, window.innerHeight - top - EDGE_GAP),
    });
  }, [anchor]);

  useLayoutEffect(() => {
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [place]);

  return style;
}

function SourcePopover({
  anchor,
  onClose,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  onClose: (restoreFocus: boolean) => void;
}) {
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
  const style = usePopoverStyle(anchor);
  // 打开时重新读取设置，「未发现数据」按当前的目录状态显示
  const settings = useSettings(true).data;
  const toggles = useSourceToggles();

  const focusables = () =>
    Array.from(
      panel.current?.querySelectorAll<HTMLInputElement>("input:not(:disabled)") ?? []
    );

  // 打开后把焦点移进浮层（它挂在 body 末尾，Tab 顺序上不挨着按钮）
  const placed = style !== null;
  useEffect(() => {
    if (placed) (focusables()[0] ?? panel.current)?.focus();
  }, [placed]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // 捕获阶段拦下，不让同一次 Esc 再去清空搜索或关闭别的层
        event.preventDefault();
        event.stopPropagation();
        onClose(true);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = !panel.current?.contains(active);
      if (event.shiftKey && (active === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={t("shownSourcesSection")}
      tabIndex={-1}
      data-source-chooser
      style={style ?? { visibility: "hidden" }}
      className="fixed z-40 flex flex-col overflow-y-auto rounded-lg border border-border bg-surface p-2 shadow-xl outline-none"
    >
      <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5 pt-0.5">
        <span className="text-xs font-semibold text-foreground">
          {t("shownSourcesSection")}
        </span>
        {toggles.pending && <Spinner className="h-3.5 w-3.5" />}
      </div>

      <ul className="grid gap-0.5">
        {AGENTS.map((agent) => {
          const shown = toggles.isShown(agent);
          const locked = toggles.isLocked(agent);
          const disabled = !toggles.ready || locked || toggles.pending !== null;
          const noData = sourceHasData(settings?.resolved, agent) === false;
          return (
            <li key={agent}>
              <label
                title={locked ? t("shownSourcesKeepOne") : undefined}
                className={cn(
                  "flex min-h-8 select-none items-center gap-2 rounded-md px-1.5 py-1 text-xs font-medium transition-colors",
                  shown ? "text-foreground" : "text-muted",
                  locked
                    ? "cursor-not-allowed"
                    : "cursor-pointer hover:bg-surface-2/70"
                )}
              >
                <input
                  type="checkbox"
                  checked={shown}
                  disabled={disabled}
                  onChange={() => toggles.toggle(agent)}
                  className="shrink-0 accent-[var(--accent)]"
                />
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    AGENT_DOT[agent],
                    !shown && "opacity-50"
                  )}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{t(AGENT_LABEL[agent])}</span>
                {noData && (
                  <Badge
                    tone="muted"
                    className="shrink-0 font-normal"
                    title={t("sourceNoDataTitle")}
                  >
                    {t("sourceNoData")}
                  </Badge>
                )}
              </label>
            </li>
          );
        })}
      </ul>

      {toggles.error && (
        <p className="px-1.5 pt-1.5 text-[11px] leading-relaxed text-danger" role="alert">
          {t("sourceToggleFailed", { error: toggles.error })}
        </p>
      )}
      <p className="mt-1.5 border-t border-border px-1.5 pt-2 text-[11px] leading-relaxed text-muted">
        {t("sourceChooserHint")}
      </p>
    </div>,
    document.body
  );
}

export function SourceChooser() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) button.current?.focus();
  }, []);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("manageSourcesTitle")}
        title={t("manageSourcesTitle")}
        data-source-chooser-button
        className={cn(
          "flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          open
            ? "bg-accent/15 text-accent"
            : "text-muted hover:bg-surface-2 hover:text-foreground"
        )}
      >
        <SlidersHorizontal size={12} aria-hidden />
        {t("manageSources")}
      </button>
      {open && <SourcePopover anchor={button} onClose={close} />}
    </>
  );
}
