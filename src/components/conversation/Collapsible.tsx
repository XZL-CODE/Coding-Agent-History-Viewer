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

/**
 * 会话里各个块记住的状态：折叠块是否展开（键是「消息序号:块序号」），以及 useBlockState 记下的
 * 其他状态。滚出视口的消息会卸载，标签也会卸载，再渲染时从这里恢复；不在会话里时为 null。
 */
export type BlockMemory = Map<string, unknown>;

export const BlockMemoryContext = createContext<BlockMemory | null>(null);

/** 折叠块重新渲染时是否展开：记住的状态优先，其次是最近一次「全部展开 / 折叠」，再次是默认值 */
export function isBlockOpen(
  memory: BlockMemory | null,
  signal: CollapseSignal,
  blockKey: string | null,
  defaultOpen = false
): boolean {
  const remembered = blockKey === null ? undefined : memory?.get(blockKey);
  if (typeof remembered === "boolean") return remembered;
  return signal.forced ? signal.forced === "open" : defaultOpen;
}

/** 块里名为 name 的状态在 BlockMemory 里的键 */
export function blockStateKey(blockKey: string, name: string): string {
  return `${blockKey}/${name}`;
}

/** 和 useState 一样，但块卸载后重新渲染时保留原值 */
export function useBlockState<T>(name: string, initial: T): [T, (value: T) => void] {
  const blockKey = useContext(BlockKeyContext);
  const memory = useContext(BlockMemoryContext);
  const key = blockKey === null ? null : blockStateKey(blockKey, name);
  const [value, setValue] = useState<T>(() =>
    key !== null && memory?.has(key) ? (memory.get(key) as T) : initial
  );
  const change = (next: T) => {
    setValue(next);
    if (key !== null) memory?.set(key, next);
  };
  return [value, change];
}

/** 折叠块。正文只在展开时渲染，因此上千个工具调用的会话不会一次性把所有 JSON 塞进 DOM。 */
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
  const [open, setOpen] = useState(() => isBlockOpen(memory, signal, blockKey, defaultOpen));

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
