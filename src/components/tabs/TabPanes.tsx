// 标签的内容区：「浏览」与每个保持渲染的会话标签各有一个自己的滚动区，不显示的隐藏起来而不卸载，
// 切回来时内容、展开状态与滚动位置原样都在。会话页面按需加载。

import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { Skeleton } from "@/components/ui";
import type { SessionTab } from "@/lib/tabs";
import type { SessionMeta } from "@/components/conversation/memory";
import { TabActiveContext } from "./TabActive";
import { useTabs } from "./TabsProvider";

// 会话详情带着 Markdown 渲染与语法高亮，单独拆包按需加载
const ConversationDetail = lazy(() =>
  import("@/pages/ConversationDetail").then((module) => ({
    default: module.ConversationDetail,
  }))
);

// 外部会话详情复用同一套对话查看器，同样按需加载
const ExternalConversation = lazy(() =>
  import("@/pages/ExternalConversation").then((module) => ({
    default: module.ExternalConversation,
  }))
);

function ConversationFallback() {
  return (
    <div className="mx-auto max-w-6xl space-y-3 px-4 py-6 sm:px-6">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton key={index} className="h-28 w-full" />
      ))}
    </div>
  );
}

/**
 * 一个标签的滚动区。隐藏时记下滚动位置，再显示时放回去：有的 WebView 在元素隐藏（display: none）
 * 后会把滚动位置归零。页面里需要滚动区的组件用 `[data-scroll-root]` 找到它。
 */
export function ScrollPane({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const savedTop = useRef(0);
  // 只在显示时记录滚动位置（隐藏后读到的可能已经归零），重新显示时放回去
  useLayoutEffect(() => {
    const element = ref.current;
    if (active && element && element.scrollTop !== savedTop.current) {
      element.scrollTop = savedTop.current;
    }
  }, [active]);
  return (
    <div
      ref={ref}
      data-scroll-root
      hidden={!active}
      onScroll={(event) => {
        if (active) savedTop.current = event.currentTarget.scrollTop;
      }}
      className="h-full min-w-0 overflow-y-auto"
    >
      <TabActiveContext.Provider value={active}>{children}</TabActiveContext.Provider>
    </div>
  );
}

function SessionPane({ tab, active }: { tab: SessionTab; active: boolean }) {
  const { jumps, memoryFor, scheduleSave, updateMeta } = useTabs();
  const onLoaded = useCallback(
    (meta: SessionMeta) => updateMeta(tab.key, meta),
    [tab.key, updateMeta]
  );
  const shared = {
    jump: jumps[tab.key] ?? null,
    memory: memoryFor(tab.key),
    onMemoryChange: scheduleSave,
    onLoaded,
  };
  return (
    <ScrollPane active={active}>
      <Suspense fallback={<ConversationFallback />}>
        {tab.target.kind === "conversation" ? (
          <ConversationDetail
            agent={tab.target.agent}
            sessionId={tab.target.sessionId}
            {...shared}
          />
        ) : (
          <ExternalConversation id={tab.target.id} {...shared} />
        )}
      </Suspense>
    </ScrollPane>
  );
}

/** 保持渲染的会话标签，按标签栏的顺序排列（顺序不变，切换时不会移动 DOM） */
export function SessionPanes() {
  const { tabs, active, rendered } = useTabs();
  return (
    <>
      {tabs
        .filter((tab) => rendered.has(tab.key))
        .map((tab) => (
          <SessionPane key={tab.key} tab={tab} active={tab.key === active} />
        ))}
    </>
  );
}
