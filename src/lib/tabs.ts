// 会话标签页的数据结构、标识与本机持久化。状态管理与界面见 components/tabs。
// 设计决定见 .agents/notes/proposed/2026-12-16-session-tabs.md。

import type { Agent } from "./types";
import { isAgent } from "./utils";

/** 标签里打开的会话：本机会话或外部会话（导入的 Markdown） */
export type SessionTarget =
  | { kind: "conversation"; agent: Agent; sessionId: string }
  | { kind: "external"; id: string };

/** 打开会话时要定位的消息（搜索命中、Prompt 卡片）；nonce 让同一个会话可以再次定位 */
export interface JumpTarget {
  uuid?: string;
  timestamp?: number;
  /** 预填会话内查找 */
  query?: string;
  nonce: number;
}

/** 阅读位置：视口顶边所在消息的序号，以及视口顶边在这条消息里往下的像素数 */
export interface ScrollAnchor {
  index: number;
  offset: number;
}

/** 会话内查找的状态 */
export interface FindState {
  open: boolean;
  query: string;
}

export interface SessionTab {
  key: string;
  target: SessionTarget;
  /** 会话第一句 Prompt 的纯文本摘要；还没加载出来时为空 */
  title: string;
  /** 会话所在文件夹，悬停提示用；不知道时为空 */
  project: string;
  /** 写下会话的程序；外部会话加载后才知道 */
  agent: Agent | null;
}

/** 本机保存的一个标签：标签本身加上阅读位置与查找词 */
export interface StoredTab extends Omit<SessionTab, "key"> {
  anchor: ScrollAnchor | null;
  find: FindState;
}

export interface StoredTabs {
  tabs: StoredTab[];
  /** 当前标签的键；null 是「浏览」 */
  active: string | null;
}

const STORAGE_KEY = "cchv-tabs";

export function sessionKey(target: SessionTarget): string {
  return target.kind === "conversation"
    ? `conversation:${target.agent}:${target.sessionId}`
    : `external:${target.id}`;
}

function parseTarget(value: unknown): SessionTarget | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (
    record.kind === "conversation" &&
    isAgent(record.agent) &&
    typeof record.sessionId === "string" &&
    record.sessionId
  ) {
    return { kind: "conversation", agent: record.agent, sessionId: record.sessionId };
  }
  if (record.kind === "external" && typeof record.id === "string" && record.id) {
    return { kind: "external", id: record.id };
  }
  return null;
}

function parseAnchor(value: unknown): ScrollAnchor | null {
  if (!value || typeof value !== "object") return null;
  const { index, offset } = value as Record<string, unknown>;
  return typeof index === "number" &&
    Number.isInteger(index) &&
    index >= 0 &&
    typeof offset === "number" &&
    Number.isFinite(offset)
    ? { index, offset }
    : null;
}

function parseFind(value: unknown): FindState {
  if (!value || typeof value !== "object") return { open: false, query: "" };
  const { open, query } = value as Record<string, unknown>;
  return {
    open: open === true,
    query: typeof query === "string" ? query : "",
  };
}

/** 读出上次保存的标签；格式不对的条目跳过，同一个会话只留第一个 */
export function readStoredTabs(): StoredTabs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { tabs: [], active: null };
    const parsed = JSON.parse(raw) as { tabs?: unknown; active?: unknown };
    const seen = new Set<string>();
    const tabs: StoredTab[] = [];
    for (const item of Array.isArray(parsed.tabs) ? parsed.tabs : []) {
      const record = (item ?? {}) as Record<string, unknown>;
      const target = parseTarget(record.target);
      if (!target) continue;
      const key = sessionKey(target);
      if (seen.has(key)) continue;
      seen.add(key);
      tabs.push({
        target,
        title: typeof record.title === "string" ? record.title : "",
        project: typeof record.project === "string" ? record.project : "",
        agent: isAgent(record.agent) ? record.agent : null,
        anchor: parseAnchor(record.anchor),
        find: parseFind(record.find),
      });
    }
    const active =
      typeof parsed.active === "string" && seen.has(parsed.active)
        ? parsed.active
        : null;
    return { tabs, active };
  } catch {
    return { tabs: [], active: null };
  }
}

export function writeStoredTabs(value: StoredTabs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* 忽略持久化失败 */
  }
}
