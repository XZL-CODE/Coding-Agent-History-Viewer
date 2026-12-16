// 对话消息查看器：渲染方式、全部展开 / 折叠、会话内查找（⌘/Ctrl+F）、分批渲染、
// 跳到指定消息与跟随滚动的大纲。本机会话详情与外部会话详情共用，页头内容（标题、元信息、
// 用量面板等）由调用方通过 header 传入。
// 在会话标签里时，打开时要定位的消息（jump）与标签记住的状态（memory：阅读位置、查找词、
// 折叠块的展开状态）由标签传入，见 components/tabs 与 memory.ts。

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  MessageSquare,
  Search,
} from "lucide-react";
import { useT } from "@/i18n";
import { Button, CenterMessage } from "@/components/ui";
import type { ChatMessage } from "@/lib/types";
import type { JumpTarget, ScrollAnchor } from "@/lib/tabs";
import { cn, formatNumber, isMac } from "@/lib/utils";
import { buildTokenRegex } from "@/lib/textMatch";
import { useStoredPreference } from "@/hooks/useStoredPreference";
import { useTabActive } from "@/components/tabs/TabActive";
import {
  BlockMemoryContext,
  CollapseContext,
  type CollapseSignal,
} from "./Collapsible";
import { ContentWidthSwitch } from "./ContentWidth";
import { FindBar } from "./FindBar";
import { MessageBubble, type RenderMode } from "./MessageBubble";
import type { SubagentCardUsage } from "./SubagentUsage";
import { buildOutline, Outline } from "./Outline";
import { createConversationMemory, type ConversationMemory } from "./memory";

const BATCH_SIZE = 60;
const RENDER_MODE_KEY = "cchv-md-render";

function parseRenderMode(raw: string | null): RenderMode {
  return raw === "raw" ? "raw" : "rendered";
}

function sameElements(a: HTMLElement[], b: HTMLElement[]): boolean {
  return a.length === b.length && a.every((element, index) => element === b[index]);
}

/** 消息列表里第 index 条消息的外框；还没渲染时为 null */
function messageElement(list: HTMLElement | null, index: number): HTMLElement | null {
  const element = list?.children[index];
  return element instanceof HTMLElement && element.dataset.msgIndex === String(index)
    ? element
    : null;
}

/** 当前阅读位置：视口顶边所在的那条消息，以及顶边在它里面往下多少像素（在它上方时为负） */
function readAnchor(root: HTMLElement, list: HTMLElement): ScrollAnchor | null {
  const rootTop = root.getBoundingClientRect().top;
  const items = Array.from(list.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.dataset.msgIndex !== undefined
  );
  if (items.length === 0) return null;
  // 第一条底边低于视口顶边的消息；消息按顺序排列，二分查找
  let low = 0;
  let high = items.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (items[middle].getBoundingClientRect().bottom > rootTop) high = middle;
    else low = middle + 1;
  }
  const element = items[low];
  return {
    index: Number(element.dataset.msgIndex),
    offset: Math.round(rootTop - element.getBoundingClientRect().top),
  };
}

/** 页头渲染时可用的上下文：用量面板需要轮次数、跳转函数与调用指纹索引 */
export interface ConversationViewHeaderContext {
  /** 大纲中的用户轮次数 */
  turns: number;
  /** 滚动到第 index 条消息并短暂高亮 */
  jumpTo: (index: number) => void;
  /** 调用指纹 → 承载该次调用的消息下标 */
  callIndexByKey: Map<string, number>;
  /** 消息 uuid → 消息下标，用于从「按子代理」表跳到派出它的工具卡片 */
  messageIndexByUuid: Map<string, number>;
}

export function ConversationView({
  messages,
  subagentCards,
  header,
  toolbarExtra,
  jump,
  memory,
  onMemoryChange,
  stateScope,
}: {
  messages: ChatMessage[];
  /** 工具卡片键 → 这次调用派出的子代理用量，见 SubagentUsage */
  subagentCards?: Map<string, SubagentCardUsage>;
  /** 渲染在工具条上方 */
  header?: (ctx: ConversationViewHeaderContext) => ReactNode;
  /** 追加到工具条末尾 */
  toolbarExtra?: ReactNode;
  /** 打开时要定位的消息：uuid 优先，其次时间最近的一条；query 预填查找。nonce 变化时再定位一次 */
  jump?: JumpTarget | null;
  /** 标签记住的状态；挂载时从中恢复，之后随时写回 */
  memory?: ConversationMemory;
  /** memory 有变化（阅读位置、查找词）时调用，标签据此保存到本机 */
  onMemoryChange?: () => void;
  /** 区分同一会话的不同消息组（如外部会话的「完整 / 只看对话」）；变了时记住的展开状态与位置作废 */
  stateScope?: string;
}) {
  const t = useT();
  const active = useTabActive();

  // ---- 标签记住的状态 ----
  const [mem] = useState(() => memory ?? createConversationMemory());
  const memoryChanged = useRef(onMemoryChange);
  memoryChanged.current = onMemoryChange;
  // 记住的状态按消息序号记录；换了一组消息时作废（首次挂载只登记，不清空，以便恢复）
  const scope = `${stateScope ?? ""}|${messages[0]?.uuid ?? ""}`;
  if (messages.length > 0 && mem.scope !== scope) {
    if (mem.scope !== null) {
      mem.blocks.clear();
      mem.anchor = null;
    }
    mem.scope = scope;
  }

  // 这次挂载时还没跳过去的定位目标；标签被卸载前已经跳过的不再跳，改为回到记住的阅读位置
  const [freshJump] = useState(() =>
    jump && jump.nonce !== mem.jumpNonce ? jump : null
  );

  // ---- 渲染方式：助手回复按 Markdown 渲染或显示原文 ----
  const [renderMode, chooseRenderMode] = useStoredPreference(
    RENDER_MODE_KEY,
    parseRenderMode
  );

  // ---- 全部展开 / 折叠 ----
  const [collapse, setCollapse] = useState<CollapseSignal>(() => mem.collapse);
  const applyCollapse = (forced: "open" | "closed") => {
    const next = { forced, version: collapse.version + 1 };
    mem.blocks.clear();
    mem.collapse = next;
    setCollapse(next);
  };
  const expandAll = () => applyCollapse("open");
  const collapseAll = () => applyCollapse("closed");

  // ---- 分批渲染 ----
  const [visible, setVisible] = useState(BATCH_SIZE);
  useEffect(() => {
    setVisible(BATCH_SIZE);
  }, [messages]);
  const ensureVisible = useCallback((index: number) => {
    setVisible((value) => Math.max(value, index + BATCH_SIZE));
  }, []);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useCallback((node: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible((value) => value + BATCH_SIZE);
        }
      },
      { rootMargin: "600px 0px" }
    );
    observer.observe(node);
    observerRef.current = observer;
  }, []);

  // ---- 会话内查找 ----
  const [findOpen, setFindOpen] = useState(
    () => mem.find.open || Boolean(freshJump?.query)
  );
  const [findQuery, setFindQuery] = useState(
    () => freshJump?.query ?? mem.find.query
  );
  const [findFocus, setFindFocus] = useState(0);
  useEffect(() => {
    if (mem.find.open === findOpen && mem.find.query === findQuery) return;
    mem.find = { open: findOpen, query: findQuery };
    memoryChanged.current?.();
  }, [mem, findOpen, findQuery]);
  // 命中变化时是否滚到当前命中：用户在查找（输入、上一个 / 下一个、从搜索结果打开）时跟随；
  // 恢复阅读位置时不跟随，免得把视口从原来的位置拉走
  const followHit = useRef(!mem.anchor || Boolean(freshJump?.query));
  const changeFindQuery = (query: string) => {
    followHit.current = true;
    setFindQuery(query);
  };
  const regex = useMemo(
    () => (findOpen ? buildTokenRegex(findQuery.split(/\s+/)) : null),
    [findOpen, findQuery]
  );
  // 查找时渲染全部消息，这样命中才能被定位；换了一组消息（如切换视图）时同样重新铺满，
  // 并且要排在上面的分批重置之后执行
  useEffect(() => {
    if (regex && messages.length > 0) setVisible(messages.length);
  }, [regex, messages]);
  const listRef = useRef<HTMLDivElement>(null);
  const [hits, setHits] = useState<HTMLElement[]>([]);
  const [activeHit, setActiveHit] = useState(0);
  useEffect(() => {
    setActiveHit(0);
  }, [regex, messages]);
  useEffect(() => {
    const container = listRef.current;
    if (!container || !regex) {
      setHits([]);
      return;
    }
    let frame = 0;
    const collect = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = Array.from(
          container.querySelectorAll<HTMLElement>("mark.find-hit")
        );
        setHits((current) => (sameElements(current, next) ? current : next));
      });
    };
    collect();
    const observer = new MutationObserver(collect);
    observer.observe(container, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [regex, messages, renderMode]);
  useEffect(() => {
    hits.forEach((element, index) =>
      element.classList.toggle("find-hit-active", index === activeHit)
    );
    if (followHit.current) hits[activeHit]?.scrollIntoView({ block: "center" });
  }, [hits, activeHit]);
  const nextHit = () => {
    followHit.current = true;
    if (hits.length > 0) setActiveHit((index) => (index + 1) % hits.length);
  };
  const prevHit = () => {
    followHit.current = true;
    if (hits.length > 0) {
      setActiveHit((index) => (index - 1 + hits.length) % hits.length);
    }
  };
  const openFind = useCallback(() => {
    setFindOpen(true);
    setFindFocus((token) => token + 1);
  }, []);
  // ⌘/Ctrl+F 只给正在显示的标签
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod && event.key.toLowerCase() === "f") {
        event.preventDefault();
        openFind();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openFind, active]);

  // ---- 定位目标消息（打开时的目标或大纲点击）----
  const [scrollTarget, setScrollTarget] = useState<{
    index: number;
    nonce: number;
  } | null>(null);
  const handledScroll = useRef<number | null>(null);
  const [highlightIdx, setHighlightIdx] = useState<number | null>(null);
  useEffect(() => {
    if (!jump || messages.length === 0 || mem.jumpNonce === jump.nonce) return;
    mem.jumpNonce = jump.nonce;
    if (jump.query) {
      followHit.current = true;
      setFindOpen(true);
      setFindQuery(jump.query);
    }
    let index: number | null = null;
    if (jump.uuid) {
      const found = messages.findIndex((message) => message.uuid === jump.uuid);
      if (found >= 0) index = found;
    }
    if (index === null && jump.timestamp) {
      const target = jump.timestamp;
      let bestDiff = Number.POSITIVE_INFINITY;
      messages.forEach((message, position) => {
        const diff = Math.abs(message.timestamp - target);
        if (diff < bestDiff) {
          bestDiff = diff;
          index = position;
        }
      });
    }
    if (index !== null) setScrollTarget({ index, nonce: Date.now() });
  }, [jump, messages, mem]);
  useEffect(() => {
    if (scrollTarget) ensureVisible(scrollTarget.index);
  }, [scrollTarget, ensureVisible]);
  useEffect(() => {
    if (
      !scrollTarget ||
      handledScroll.current === scrollTarget.nonce ||
      visible <= scrollTarget.index
    ) {
      return;
    }
    handledScroll.current = scrollTarget.nonce;
    const frame = requestAnimationFrame(() => {
      messageElement(listRef.current, scrollTarget.index)?.scrollIntoView({
        block: "center",
      });
    });
    setHighlightIdx(scrollTarget.index);
    const timer = window.setTimeout(() => setHighlightIdx(null), 2500);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [scrollTarget, visible]);
  const jumpTo = useCallback(
    (index: number) => setScrollTarget({ index, nonce: Date.now() }),
    []
  );

  // ---- 阅读位置：滚动停下后记到标签上；重新渲染时（没有要定位的消息）回到记住的位置 ----
  const hasMessages = messages.length > 0;
  const [pendingRestore, setPendingRestore] = useState<ScrollAnchor | null>(null);
  const restoreChecked = useRef(false);
  useEffect(() => {
    if (restoreChecked.current || !hasMessages) return;
    restoreChecked.current = true;
    const anchor = mem.anchor;
    if (freshJump || !anchor || anchor.index >= messages.length) return;
    setPendingRestore(anchor);
    ensureVisible(anchor.index);
  }, [hasMessages, freshJump, mem, messages.length, ensureVisible]);
  useEffect(() => {
    if (!pendingRestore || visible <= pendingRestore.index) return;
    // 离屏消息先按预估高度占位（cv-auto），滚过去几帧后才按实际高度排版，位置会跟着变：
    // 每帧重新量一次，连续几帧都对准才算完，最多量半秒左右
    let frame = 0;
    let attempts = 0;
    let steady = 0;
    const align = () => {
      const list = listRef.current;
      const root = list?.closest<HTMLElement>("[data-scroll-root]");
      const element = messageElement(list ?? null, pendingRestore.index);
      if (!root || !element) {
        setPendingRestore(null);
        return;
      }
      const delta =
        element.getBoundingClientRect().top -
        root.getBoundingClientRect().top +
        pendingRestore.offset;
      attempts += 1;
      steady = Math.abs(delta) < 1 ? steady + 1 : 0;
      if (steady >= 4 || attempts > 30) {
        setPendingRestore(null);
        return;
      }
      if (steady === 0) root.scrollTop += delta;
      frame = requestAnimationFrame(align);
    };
    frame = requestAnimationFrame(align);
    return () => cancelAnimationFrame(frame);
  }, [pendingRestore, visible]);
  const restoring = pendingRestore !== null;
  useEffect(() => {
    const list = listRef.current;
    const root = list?.closest<HTMLElement>("[data-scroll-root]");
    if (!list || !root || restoring) return;
    let timer = 0;
    const save = () => {
      const anchor = readAnchor(root, list);
      if (!anchor) return;
      if (
        mem.anchor?.index === anchor.index &&
        mem.anchor.offset === anchor.offset
      ) {
        return;
      }
      mem.anchor = anchor;
      memoryChanged.current?.();
    };
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 250);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(timer);
      root.removeEventListener("scroll", onScroll);
    };
  }, [hasMessages, restoring, mem]);

  const outline = useMemo(() => buildOutline(messages), [messages]);
  // 调用指纹 → 消息下标：用量面板的图表点击后跳到承载该次调用的消息
  const callIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    messages.forEach((message, index) => {
      if (message.usage) map.set(message.usage.callKey, index);
    });
    return map;
  }, [messages]);
  const messageIndexByUuid = useMemo(() => {
    const map = new Map<string, number>();
    messages.forEach((message, index) => {
      if (message.uuid && !map.has(message.uuid)) map.set(message.uuid, index);
    });
    return map;
  }, [messages]);

  // 大纲跟随滚动：视口内最靠上的用户轮次为当前轮次；没有用户轮次在视口内时沿用上一个
  const [activeTurn, setActiveTurn] = useState<number | null>(null);
  useEffect(() => {
    if (outline.length === 0) return;
    const elements = outline
      .filter((turn) => turn.index < visible)
      .map((turn) => messageElement(listRef.current, turn.index))
      .filter((element): element is HTMLElement => element !== null);
    if (elements.length === 0) return;
    const inView = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.msgIndex);
          if (entry.isIntersecting) inView.add(index);
          else inView.delete(index);
        }
        if (inView.size > 0) setActiveTurn(Math.min(...inView));
      },
      { rootMargin: "-10% 0px -60% 0px" }
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [outline, visible]);

  const shown = Math.min(visible, messages.length);
  const modKey = isMac ? "⌘" : "Ctrl+";

  return (
    <>
      {header?.({ turns: outline.length, jumpTo, callIndexByKey, messageIndexByUuid })}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div
          className="flex items-center rounded-lg border border-border bg-surface p-0.5"
          role="group"
          aria-label={t("renderModeTitle")}
          title={t("renderModeTitle")}
        >
          {(["rendered", "raw"] as RenderMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={renderMode === mode}
              onClick={() => chooseRenderMode(mode)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                renderMode === mode
                  ? "bg-accent text-accent-fg"
                  : "text-muted hover:text-foreground"
              )}
            >
              {mode === "rendered" ? t("renderMarkdown") : t("renderRaw")}
            </button>
          ))}
        </div>
        <ContentWidthSwitch />
        <Button variant="outline" size="sm" onClick={expandAll}>
          <ChevronsUpDown size={13} />
          {t("expandAll")}
        </Button>
        <Button variant="outline" size="sm" onClick={collapseAll}>
          <ChevronsDownUp size={13} />
          {t("collapseAll")}
        </Button>
        <Button variant="outline" size="sm" onClick={openFind}>
          <Search size={13} />
          {t("findButton")}
          <kbd className="rounded border border-border bg-background px-1 font-sans text-[10px] text-muted">
            {modKey}F
          </kbd>
        </Button>
        {toolbarExtra}
      </div>

      {/* 大纲按这块区域自身的宽度显示或收起，跟随侧栏宽度、窗口宽度与内容宽度选择变化 */}
      <div className="@container">
        <div className="grid gap-5 @min-[880px]:grid-cols-[minmax(0,1fr)_224px] @min-[880px]:items-start">
          <div className="min-w-0">
            {findOpen && (
              <FindBar
                query={findQuery}
                onQueryChange={changeFindQuery}
                current={hits.length > 0 ? activeHit : 0}
                total={hits.length}
                onPrev={prevHit}
                onNext={nextHit}
                onClose={() => setFindOpen(false)}
                focusToken={findFocus}
              />
            )}
            {messages.length === 0 ? (
              <CenterMessage
                icon={<MessageSquare size={28} />}
                title={t("noMessagesInSession")}
              />
            ) : (
              <CollapseContext.Provider value={collapse}>
                <BlockMemoryContext.Provider value={mem.blocks}>
                  <div ref={listRef} className="space-y-3">
                    {messages.slice(0, visible).map((message, index) => (
                      <div
                        key={message.uuid || index}
                        data-msg-index={index}
                        className="cv-auto"
                      >
                        <MessageBubble
                          message={message}
                          index={index}
                          highlighted={highlightIdx === index}
                          renderMode={renderMode}
                          regex={regex}
                          subagentCards={subagentCards}
                        />
                      </div>
                    ))}
                    {shown < messages.length && (
                      <>
                        <div ref={sentinelRef} aria-hidden className="h-px" />
                        <div className="flex items-center justify-center gap-3 py-2 text-[11px] text-muted">
                          <span>
                            {t("loadedMessages", {
                              shown: formatNumber(shown),
                              total: formatNumber(messages.length),
                            })}
                          </span>
                          <button
                            type="button"
                            onClick={() => setVisible(messages.length)}
                            className="font-medium text-accent hover:underline"
                          >
                            {t("showAllMessages")}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </BlockMemoryContext.Provider>
              </CollapseContext.Provider>
            )}
          </div>
          <Outline
            turns={outline}
            activeIndex={highlightIdx ?? activeTurn}
            onJump={jumpTo}
          />
        </div>
      </div>
    </>
  );
}
