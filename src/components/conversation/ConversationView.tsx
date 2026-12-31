// 对话消息查看器：渲染方式、全部展开 / 折叠、会话内查找（⌘/Ctrl+F）、跳到指定消息与
// 跟随滚动的大纲。只渲染视口附近的消息，见 WindowedList。本机会话详情与外部会话详情共用，
// 页头内容（标题、元信息、用量面板等）由调用方通过 header 传入。
// 在会话标签里时，打开时要定位的消息（jump）与标签记住的状态（memory：阅读位置、查找词、
// 折叠块的展开状态）由标签传入，见 components/tabs 与 memory.ts。

import {
  useCallback,
  useEffect,
  useLayoutEffect,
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
import type { JumpTarget } from "@/lib/tabs";
import { cn, isMac } from "@/lib/utils";
import { buildTokenRegex } from "@/lib/textMatch";
import { useStoredPreference } from "@/hooks/useStoredPreference";
import { useTabActive } from "@/components/tabs/TabActive";
import {
  BlockMemoryContext,
  CollapseContext,
  type CollapseSignal,
} from "./Collapsible";
import { ContentWidthSwitch } from "./ContentWidth";
import { countMessageHits } from "./countHits";
import { estimateMessageHeight } from "./estimateHeight";
import { FindBar } from "./FindBar";
import { MessageBubble, type RenderMode } from "./MessageBubble";
import type { SubagentCardUsage } from "./SubagentUsage";
import { buildOutline, Outline } from "./Outline";
import { createConversationMemory, type ConversationMemory } from "./memory";
import { useFindHits, type FindStart } from "./useFindHits";
import { WindowedList, type WindowedListHandle } from "./WindowedList";

const RENDER_MODE_KEY = "cchv-md-render";
/**
 * WebKit（macOS 的 WebView）每换一批消息就把屏幕上没变的消息也重画一遍，滚动会一顿一顿；
 * 每条消息单独成层就不用重画。Chromium 没有这个问题，单独成层反而会让低分屏上的文字发虚。
 */
const ITEM_CLASS = cn("pb-3", isMac && "will-change-transform");

function parseRenderMode(raw: string | null): RenderMode {
  return raw === "raw" ? "raw" : "rendered";
}

function messageKey(message: ChatMessage, index: number): string {
  return `${index}:${message.uuid}`;
}

/** 打开时要定位到第几条消息：uuid 优先，其次时间最近的一条 */
function findJumpIndex(messages: ChatMessage[], jump: JumpTarget): number | null {
  if (jump.uuid) {
    const found = messages.findIndex((message) => message.uuid === jump.uuid);
    if (found >= 0) return found;
  }
  if (!jump.timestamp) return null;
  const target = jump.timestamp;
  let best: number | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;
  messages.forEach((message, index) => {
    const diff = Math.abs(message.timestamp - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = index;
    }
  });
  return best;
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

  const listRef = useRef<WindowedListHandle>(null);
  const containerRef = useRef<HTMLDivElement>(null);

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
  // 从哪里找第一处命中：输入查找词时从头找并滚过去；恢复阅读位置时从那里往下找，不滚动，
  // 免得把视口从原来的位置拉走；从搜索结果打开时见下面的定位
  const [findStart, setFindStart] = useState<FindStart>(() => ({
    index: mem.anchor?.index ?? 0,
    follow: mem.anchor || freshJump ? "never" : "always",
  }));
  const changeFindQuery = (query: string) => {
    setFindStart({ index: 0, follow: "always" });
    setFindQuery(query);
  };
  const regex = useMemo(
    () => (findOpen ? buildTokenRegex(findQuery.split(/\s+/)) : null),
    [findOpen, findQuery]
  );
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
  const [highlightIdx, setHighlightIdx] = useState<number | null>(null);
  const highlightTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(highlightTimer.current), []);
  const jumpTo = useCallback((index: number) => {
    listRef.current?.scrollTo(index);
    setHighlightIdx(index);
    window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightIdx(null), 2500);
  }, []);

  // 打开时定位到目标消息；没有目标时回到记住的阅读位置。赶在第一次画出来之前，不闪一下开头
  const restoreChecked = useRef(false);
  useLayoutEffect(() => {
    if (messages.length === 0) return;
    const restoring = !restoreChecked.current;
    restoreChecked.current = true;
    if (jump && mem.jumpNonce !== jump.nonce) {
      mem.jumpNonce = jump.nonce;
      const index = findJumpIndex(messages, jump);
      if (jump.query) {
        setFindOpen(true);
        setFindQuery(jump.query);
        // 目标消息里就有命中时对准它；命中在折叠着的块里时停在目标消息上
        setFindStart({ index: index ?? 0, follow: index === null ? "always" : "inside" });
      }
      if (index !== null) jumpTo(index);
    } else if (restoring && mem.anchor && mem.anchor.index < messages.length) {
      listRef.current?.scrollTo(mem.anchor.index, {
        kind: "offset",
        offset: mem.anchor.offset,
      });
    }
  }, [jump, messages, mem, jumpTo]);

  // ---- 查找命中 ----
  const countHits = useMemo(
    () =>
      regex
        ? (index: number) =>
            countMessageHits(messages[index], index, {
              regex,
              renderMode,
              blocks: mem.blocks,
              collapse,
              t,
            })
        : null,
    [regex, messages, renderMode, mem, collapse, t]
  );
  const find = useFindHits({
    count: messages.length,
    countHits,
    start: findStart,
    list: listRef,
    container: containerRef,
  });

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

  // ---- 随滚动更新：大纲的当前轮次；停下后把阅读位置记到标签上 ----
  const [activeTurn, setActiveTurn] = useState<number | null>(null);
  const saveTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(saveTimer.current), []);
  const onView = useCallback(
    (index: number | null) => {
      // 视口正中那条消息所属的一轮
      let turn: number | null = null;
      for (const { index: first } of outline) {
        if (index === null || first > index) break;
        turn = first;
      }
      setActiveTurn(turn);
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        const anchor = listRef.current?.anchor();
        if (!anchor) return;
        if (mem.anchor?.index === anchor.index && mem.anchor.offset === anchor.offset) return;
        mem.anchor = anchor;
        memoryChanged.current?.();
      }, 250);
    },
    [mem, outline]
  );

  // 每次「全部展开 / 折叠」都换一个函数，没渲染的消息随之重新预估
  const estimate = useCallback(
    (message: ChatMessage, width: number) =>
      estimateMessageHeight(message, width, collapse.forced === "open"),
    [collapse]
  );
  const renderMessage = useCallback(
    (message: ChatMessage, index: number) => (
      <MessageBubble
        message={message}
        index={index}
        highlighted={highlightIdx === index}
        renderMode={renderMode}
        regex={regex}
        subagentCards={subagentCards}
      />
    ),
    [highlightIdx, renderMode, regex, subagentCards]
  );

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
                current={find.current}
                total={find.total}
                counting={find.counting}
                onPrev={() => find.move(-1)}
                onNext={() => find.move(1)}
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
                  <div ref={containerRef}>
                    <WindowedList
                      ref={listRef}
                      items={messages}
                      keyOf={messageKey}
                      estimate={estimate}
                      render={renderMessage}
                      onView={onView}
                      itemClassName={ITEM_CLASS}
                    />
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
