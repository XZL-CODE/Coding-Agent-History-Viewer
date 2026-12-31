// 一个会话标签记住的查看状态。对象归标签所有、可变：ConversationView 挂载时从中恢复，
// 之后直接改写字段（不触发重新渲染）。标签被卸载后再打开时靠它回到原来的位置与展开状态。

import type { Agent } from "@/lib/types";
import type { FindState, JumpTarget, ScrollAnchor } from "@/lib/tabs";
import type { BlockMemory, CollapseSignal } from "./Collapsible";

export interface ConversationMemory {
  /** 记住的状态属于哪一组消息；消息序号变了（如外部会话切换显示范围）时其余字段作废 */
  scope: string | null;
  /** 折叠块的展开状态等，见 BlockMemory */
  blocks: BlockMemory;
  /** 最近一次「全部展开 / 折叠」 */
  collapse: CollapseSignal;
  anchor: ScrollAnchor | null;
  find: FindState;
  /** 已经跳过去的定位目标（JumpTarget.nonce）；标签重新渲染时不再跳，改为回到阅读位置 */
  jumpNonce: number | null;
}

export function createConversationMemory(
  saved?: { anchor: ScrollAnchor | null; find: FindState }
): ConversationMemory {
  return {
    scope: null,
    blocks: new Map(),
    collapse: { forced: null, version: 0 },
    anchor: saved?.anchor ?? null,
    find: saved?.find ?? { open: false, query: "" },
    jumpNonce: null,
  };
}

/** 会话标签里的页面加载出会话后报给标签的信息：标题、所在文件夹与来源 */
export interface SessionMeta {
  title: string;
  project: string;
  agent: Agent;
}

/** 会话标签传给会话页面（本机会话、外部会话）的东西 */
export interface SessionPageProps {
  jump: JumpTarget | null;
  memory: ConversationMemory;
  onMemoryChange: () => void;
  onLoaded: (meta: SessionMeta) => void;
}
