// 会话详情的内容宽度：标准 / 宽 / 超宽，选择记在本机，本机会话与外部会话共用。
// 外框按所选一档限制最大宽度，窗口比它窄时铺满主内容区；外框同时实时量出主内容区的可用宽度，
// 窗口不够宽、某一档看起来与更窄的一档相同时，选择器里把它标淡并说明原因。

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useT, type DictKey } from "@/i18n";
import { cn } from "@/lib/utils";

export type ContentWidth = "standard" | "wide" | "ultra";

const CONTENT_WIDTHS: ContentWidth[] = ["standard", "wide", "ultra"];
const STORAGE_KEY = "cchv-content-width";

/** 各档外框的最大宽度（含左右内边距）；超宽不设上限，铺满主内容区 */
const MAX_WIDTH_PX: Record<ContentWidth, number | null> = {
  standard: 1152,
  wide: 1440,
  ultra: null,
};

const LABEL_KEY: Record<ContentWidth, DictKey> = {
  standard: "contentWidthStandard",
  wide: "contentWidthWide",
  ultra: "contentWidthUltra",
};

function readWidth(): ContentWidth {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return CONTENT_WIDTHS.find((width) => width === saved) ?? "standard";
  } catch {
    return "standard";
  }
}

/** 主内容区宽 available 像素时，这一档实际呈现的外框宽度 */
function renderedWidth(width: ContentWidth, available: number): number {
  const max = MAX_WIDTH_PX[width];
  return max === null ? available : Math.min(max, available);
}

interface ContentWidthState {
  width: ContentWidth;
  setWidth: (width: ContentWidth) => void;
  /** 主内容区的可用宽度；还没量到时为 null */
  available: number | null;
}

const ContentWidthContext = createContext<ContentWidthState | null>(null);

/** 会话详情页的外框：按所选宽度限制最大宽度，并向选择器提供可用宽度 */
export function ContentWidthFrame({ children }: { children: ReactNode }) {
  const [width, setWidthState] = useState<ContentWidth>(readWidth);
  const [available, setAvailable] = useState<number | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  // 量父元素（主内容区）而不是外框自己：外框已被最大宽度限制住，量不出窗口还能放多宽
  useEffect(() => {
    const parent = frameRef.current?.parentElement;
    if (!parent) return;
    const measure = () => setAvailable(parent.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);

  const setWidth = useCallback((next: ContentWidth) => {
    setWidthState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* 忽略持久化失败 */
    }
  }, []);

  const state = useMemo(
    () => ({ width, setWidth, available }),
    [width, setWidth, available]
  );
  const max = MAX_WIDTH_PX[width];

  return (
    <ContentWidthContext.Provider value={state}>
      <div
        ref={frameRef}
        className="mx-auto px-4 py-5 sm:px-6 sm:py-6"
        style={{ maxWidth: max === null ? undefined : `${max}px` }}
      >
        {children}
      </div>
    </ContentWidthContext.Provider>
  );
}

/** 工具条上的宽度选择器；不在 ContentWidthFrame 里时不显示 */
export function ContentWidthSwitch() {
  const state = useContext(ContentWidthContext);
  const t = useT();
  if (!state) return null;
  const { width, setWidth, available } = state;

  return (
    <div
      className="flex items-center rounded-lg border border-border bg-surface p-0.5"
      role="group"
      aria-label={t("contentWidthTitle")}
      title={t("contentWidthTitle")}
    >
      {CONTENT_WIDTHS.map((option) => {
        // 与它呈现宽度相同的最窄一档；不是它自己，说明窗口不够宽，选了也看不出区别
        const sameAs =
          available === null
            ? option
            : CONTENT_WIDTHS.find(
                (other) =>
                  renderedWidth(other, available) >=
                  renderedWidth(option, available) - 1
              ) ?? option;
        const limited = sameAs !== option;
        const selected = width === option;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={selected}
            onClick={() => setWidth(option)}
            title={
              limited
                ? t("contentWidthSameAs", { width: t(LABEL_KEY[sameAs]) })
                : undefined
            }
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
              selected
                ? "bg-accent text-accent-fg"
                : "text-muted hover:text-foreground",
              limited && (selected ? "opacity-70" : "opacity-50")
            )}
          >
            {t(LABEL_KEY[option])}
          </button>
        );
      })}
    </div>
  );
}
