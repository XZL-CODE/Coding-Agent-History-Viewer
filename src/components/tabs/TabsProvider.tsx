// 会话标签页的状态：一个固定的「浏览」标签（路由里的各个页面）加上每个会话一个标签。
// 负责打开、切换与关闭，决定哪些会话标签保持渲染（最近看过的 5 个），保管每个标签记住的
// 查看状态，保存到本机并在重启后恢复，以及标签相关的快捷键与 macOS 菜单「Close Tab」。
// 设计决定见 .agents/notes/proposed/2026-12-16-session-tabs.md。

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
import { useLocation } from "react-router-dom";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api } from "@/lib/api";
import { isMac } from "@/lib/utils";
import {
  readStoredTabs,
  sessionKey,
  writeStoredTabs,
  type JumpTarget,
  type SessionTab,
  type SessionTarget,
} from "@/lib/tabs";
import {
  createConversationMemory,
  type ConversationMemory,
  type SessionMeta,
} from "@/components/conversation/memory";

/** 保持渲染的会话标签数；更早的标签切回来时重新渲染 */
const KEEP_RENDERED = 5;
/** macOS 菜单「Close Tab」（⌘W）发来的事件，见 src-tauri/src/app_menu.rs */
const MENU_CLOSE_TAB_EVENT = "menu-close-tab";
const SAVE_DELAY_MS = 400;

interface TabsState {
  tabs: SessionTab[];
  /** 当前标签的键；null 是「浏览」 */
  active: string | null;
  /** 最近显示过的标签，新的在前；null 是「浏览」 */
  history: (string | null)[];
  /** 打开时要定位的消息，按标签键 */
  jumps: Record<string, JumpTarget>;
}

export interface OpenSessionOptions {
  /** 会话加载出来之前先显示的标题 */
  title?: string;
  project?: string;
  /** 要定位的消息与预填的查找词 */
  jump?: Omit<JumpTarget, "nonce">;
}

interface TabsContextValue {
  tabs: SessionTab[];
  active: string | null;
  /** 保持渲染的会话标签键 */
  rendered: Set<string>;
  jumps: Record<string, JumpTarget>;
  /** 在新标签打开会话；已经开着时切过去（有 jump 时再定位一次） */
  openSession: (target: SessionTarget, options?: OpenSessionOptions) => void;
  /** 切到某个标签；null 是「浏览」 */
  activate: (key: string | null) => void;
  close: (key: string) => void;
  closeOthers: (key: string) => void;
  closeRight: (key: string) => void;
  /** 关闭某个会话的标签（会话被删除时） */
  closeTarget: (target: SessionTarget) => void;
  updateMeta: (key: string, meta: SessionMeta) => void;
  memoryFor: (key: string) => ConversationMemory;
  /** 标签记住的查看状态变了，稍后保存到本机 */
  scheduleSave: () => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

export function useTabs(): TabsContextValue {
  const value = useContext(TabsContext);
  if (!value) throw new Error("useTabs 必须在 TabsProvider 内使用");
  return value;
}

/** 把 key 移到最近显示过的最前面 */
function touch(history: (string | null)[], key: string | null): (string | null)[] {
  return [key, ...history.filter((item) => item !== key)];
}

/** 关掉一批标签；当前标签被关掉时回到最近看过、仍开着的标签（或「浏览」） */
function removeTabs(
  state: TabsState,
  removed: Set<string>,
  fallback?: string
): TabsState {
  if (!state.tabs.some((tab) => removed.has(tab.key))) return state;
  const tabs = state.tabs.filter((tab) => !removed.has(tab.key));
  const history = state.history.filter(
    (key) => key === null || !removed.has(key)
  );
  let active = state.active;
  if (active !== null && removed.has(active)) {
    active = fallback ?? history.find((key) => key === null || !removed.has(key)) ?? null;
  }
  const jumps = Object.fromEntries(
    Object.entries(state.jumps).filter(([key]) => !removed.has(key))
  );
  return { tabs, active, history: touch(history, active), jumps };
}

export function TabsProvider({ children }: { children: ReactNode }) {
  const [stored] = useState(readStoredTabs);
  const [state, setState] = useState<TabsState>(() => ({
    tabs: stored.tabs.map((tab) => ({
      key: sessionKey(tab.target),
      target: tab.target,
      title: tab.title,
      project: tab.project,
      agent: tab.agent,
    })),
    active: stored.active,
    history: stored.active === null ? [null] : [stored.active, null],
    jumps: {},
  }));
  const stateRef = useRef(state);
  stateRef.current = state;

  // 每个标签记住的查看状态；恢复的标签带着上次保存的阅读位置与查找词
  const memories = useRef<Map<string, ConversationMemory> | null>(null);
  if (memories.current === null) {
    memories.current = new Map(
      stored.tabs.map((tab) => [
        sessionKey(tab.target),
        createConversationMemory({ anchor: tab.anchor, find: tab.find }),
      ])
    );
  }
  const memoryFor = useCallback((key: string) => {
    const map = memories.current as Map<string, ConversationMemory>;
    let memory = map.get(key);
    if (!memory) {
      memory = createConversationMemory();
      map.set(key, memory);
    }
    return memory;
  }, []);

  // ---- 保存到本机 ----
  const saveTimer = useRef<number | null>(null);
  const save = useCallback(() => {
    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const { tabs, active } = stateRef.current;
    writeStoredTabs({
      tabs: tabs.map((tab) => {
        const memory = memories.current?.get(tab.key);
        return {
          target: tab.target,
          title: tab.title,
          project: tab.project,
          agent: tab.agent,
          anchor: memory?.anchor ?? null,
          find: memory?.find ?? { open: false, query: "" },
        };
      }),
      active,
    });
  }, []);
  const scheduleSave = useCallback(() => {
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(save, SAVE_DELAY_MS);
  }, [save]);
  useEffect(() => {
    scheduleSave();
  }, [state.tabs, state.active, scheduleSave]);
  // 关闭窗口前把还没写下的改动写掉
  useEffect(() => {
    const flush = () => {
      if (saveTimer.current !== null) save();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, [save]);

  // ---- 打开、切换、关闭 ----
  const nonce = useRef(0);
  const openSession = useCallback(
    (target: SessionTarget, options: OpenSessionOptions = {}) => {
      const key = sessionKey(target);
      setState((current) => {
        const existing = current.tabs.find((tab) => tab.key === key);
        const tabs = existing
          ? current.tabs
          : [
              ...current.tabs,
              {
                key,
                target,
                title: options.title ?? "",
                project: options.project ?? "",
                agent: target.kind === "conversation" ? target.agent : null,
              },
            ];
        const jumps = options.jump
          ? { ...current.jumps, [key]: { ...options.jump, nonce: ++nonce.current } }
          : current.jumps;
        return { tabs, jumps, active: key, history: touch(current.history, key) };
      });
    },
    []
  );

  const activate = useCallback((key: string | null) => {
    setState((current) => {
      if (current.active === key) return current;
      if (key !== null && !current.tabs.some((tab) => tab.key === key)) return current;
      return { ...current, active: key, history: touch(current.history, key) };
    });
  }, []);

  const forget = (keys: Iterable<string>) => {
    for (const key of keys) memories.current?.delete(key);
  };

  const close = useCallback((key: string) => {
    setState((current) => removeTabs(current, new Set([key])));
    forget([key]);
  }, []);

  const closeOthers = useCallback((key: string) => {
    const others = stateRef.current.tabs
      .map((tab) => tab.key)
      .filter((other) => other !== key);
    setState((current) => removeTabs(current, new Set(others), key));
    forget(others);
  }, []);

  const closeRight = useCallback((key: string) => {
    const { tabs } = stateRef.current;
    const index = tabs.findIndex((tab) => tab.key === key);
    if (index < 0) return;
    const right = tabs.slice(index + 1).map((tab) => tab.key);
    setState((current) => removeTabs(current, new Set(right), key));
    forget(right);
  }, []);

  const closeTarget = useCallback(
    (target: SessionTarget) => close(sessionKey(target)),
    [close]
  );

  const updateMeta = useCallback((key: string, meta: SessionMeta) => {
    setState((current) => {
      const tab = current.tabs.find((item) => item.key === key);
      if (!tab) return current;
      const title = meta.title || tab.title;
      if (
        tab.title === title &&
        tab.project === meta.project &&
        tab.agent === meta.agent
      ) {
        return current;
      }
      return {
        ...current,
        tabs: current.tabs.map((item) =>
          item.key === key
            ? { ...item, title, project: meta.project, agent: meta.agent }
            : item
        ),
      };
    });
  }, []);

  // ---- 浏览里的任何跳转（侧栏、搜索框、页面里的链接）都切回「浏览」----
  const location = useLocation();
  const lastLocation = useRef(location.key);
  useEffect(() => {
    if (location.key === lastLocation.current) return;
    lastLocation.current = location.key;
    activate(null);
  }, [location.key, activate]);

  // ---- 重启后恢复：上次运行里临时导入、没有保留的外部会话已经不在了，不再恢复 ----
  useEffect(() => {
    const external = stored.tabs.filter((tab) => tab.target.kind === "external");
    if (external.length === 0) return;
    let cancelled = false;
    api
      .listExternalSessions()
      .then((list) => {
        if (cancelled) return;
        const ids = new Set(list.sessions.map((session) => session.id));
        const gone = external
          .map((tab) => tab.target)
          .filter((target) => target.kind === "external" && !ids.has(target.id))
          .map(sessionKey);
        if (gone.length === 0) return;
        setState((current) => removeTabs(current, new Set(gone)));
        forget(gone);
      })
      .catch(() => {
        /* 读不到列表时照常保留，打开时由页面显示无法加载 */
      });
    return () => {
      cancelled = true;
    };
  }, [stored]);

  // ---- 快捷键：⌘/Ctrl+1–9、Ctrl+Tab、Ctrl+W（macOS 的 ⌘W 走菜单）----
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { tabs, active } = stateRef.current;
      if (tabs.length === 0) return;
      const order: (string | null)[] = [null, ...tabs.map((tab) => tab.key)];
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod && !event.shiftKey && !event.altKey && /^[1-9]$/.test(event.key)) {
        const position = Number(event.key);
        const target = position === 9 ? order[order.length - 1] : order[position - 1];
        if (target === undefined) return;
        event.preventDefault();
        activate(target);
        return;
      }
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key === "Tab") {
        event.preventDefault();
        const step = event.shiftKey ? -1 : 1;
        const index = order.indexOf(active);
        activate(order[(index + step + order.length) % order.length]);
        return;
      }
      if (
        !isMac &&
        event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "w" &&
        active !== null
      ) {
        event.preventDefault();
        close(active);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activate, close]);

  // macOS 菜单的 ⌘W：有会话标签开着就关当前会话标签，只剩「浏览」时照旧关窗口
  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    listen(MENU_CLOSE_TAB_EVENT, () => {
      const { active } = stateRef.current;
      if (active !== null) {
        close(active);
        return;
      }
      getCurrentWindow()
        .close()
        .catch(() => {
          /* 关不掉时什么也不做 */
        });
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {
        /* 非 Tauri 环境（如纯浏览器预览）没有事件通道 */
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [close]);

  const rendered = useMemo(() => {
    const open = new Set(state.tabs.map((tab) => tab.key));
    return new Set(
      state.history
        .filter((key): key is string => key !== null && open.has(key))
        .slice(0, KEEP_RENDERED)
    );
  }, [state.tabs, state.history]);

  const value = useMemo<TabsContextValue>(
    () => ({
      tabs: state.tabs,
      active: state.active,
      rendered,
      jumps: state.jumps,
      openSession,
      activate,
      close,
      closeOthers,
      closeRight,
      closeTarget,
      updateMeta,
      memoryFor,
      scheduleSave,
    }),
    [
      state.tabs,
      state.active,
      state.jumps,
      rendered,
      openSession,
      activate,
      close,
      closeOthers,
      closeRight,
      closeTarget,
      updateMeta,
      memoryFor,
      scheduleSave,
    ]
  );

  return <TabsContext.Provider value={value}>{children}</TabsContext.Provider>;
}
