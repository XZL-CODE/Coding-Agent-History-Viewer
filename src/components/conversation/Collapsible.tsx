import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** 「全部展开 / 全部折叠」广播：version 变化时每个折叠块按 forced 重置自身状态 */
export interface CollapseSignal {
  forced: "open" | "closed" | null;
  version: number;
}

export const CollapseContext = createContext<CollapseSignal>({
  forced: null,
  version: 0,
});

/** 折叠块在会话里的位置（「消息序号:块序号」），用来在标签里记住它的展开状态 */
export const BlockKeyContext = createContext<string | null>(null);

/** 会话标签记住的折叠块展开状态；不在标签里时为 null，折叠块只用自己的状态 */
export const BlockMemoryContext = createContext<Map<string, boolean> | null>(null);

/**
 * 折叠块。正文只在展开时渲染，因此上千个工具调用的会话不会一次性把所有 JSON 塞进 DOM。
 * 在会话标签里时，展开状态记在标签上：标签被卸载后重新渲染也保持原样。
 */
export function Collapsible({
  summary,
  defaultOpen = false,
  children,
  className,
}: {
  summary: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const signal = useContext(CollapseContext);
  const blockKey = useContext(BlockKeyContext);
  const memory = useContext(BlockMemoryContext);
  // 记住的状态优先；其次是挂载前最近一次「全部展开 / 折叠」；都没有时用默认值
  const [open, setOpen] = useState(() => {
    const remembered = blockKey === null ? undefined : memory?.get(blockKey);
    if (remembered !== undefined) return remembered;
    return signal.forced ? signal.forced === "open" : defaultOpen;
  });

  // 只响应挂载之后的「全部展开 / 折叠」；挂载前的那次已经体现在初始状态里
  const seenVersion = useRef(signal.version);
  useEffect(() => {
    if (signal.version === seenVersion.current) return;
    seenVersion.current = signal.version;
    if (signal.forced) setOpen(signal.forced === "open");
  }, [signal.version, signal.forced]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (blockKey !== null) memory?.set(blockKey, next);
  };

  return (
    <div
      className={cn("rounded-lg border border-border bg-background", className)}
      data-collapsible={open ? "open" : "closed"}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-xs font-medium text-muted transition-colors hover:text-foreground"
      >
        <ChevronRight
          size={12}
          className={cn("shrink-0 transition-transform", open && "rotate-90")}
        />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">{summary}</span>
      </button>
      {open && <div className="border-t border-border">{children}</div>}
    </div>
  );
}
