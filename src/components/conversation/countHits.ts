// 不渲染就算出一条消息里有多少处查找命中。只渲染视口附近的消息时，总数和「下一个」靠它。
// 口径与 MessageBubble 画出来的高亮一致：折叠着的块只算标题行，展开的才算正文。
// 改动消息里哪些文字会高亮时，这里要一起改。

import type { DictKey } from "@/i18n";
import type { ChatMessage, ContentBlock, PersistedOutputText } from "@/lib/types";
import { countMatches } from "@/lib/textMatch";
import { pathBasename } from "@/lib/utils";
import {
  blockStateKey,
  isBlockOpen,
  type BlockMemory,
  type CollapseSignal,
} from "./Collapsible";
import { countMarkdownHits } from "./Markdown";
import { rendersMarkdown, thinkingPreview, type RenderMode } from "./MessageBubble";
import { describeTool, FULL_OUTPUT_STATE, toolResultView } from "./ToolBlock";

export interface HitContext {
  regex: RegExp;
  renderMode: RenderMode;
  blocks: BlockMemory;
  collapse: CollapseSignal;
  t: (key: DictKey, vars?: Record<string, string | number>) => string;
}

function countBlockHits(
  block: ContentBlock,
  blockKey: string,
  markdown: boolean,
  { regex, renderMode, blocks, collapse, t }: HitContext
): number {
  const plain = (text: string) => countMatches(text, regex);
  const prose = (text: string, rendered: boolean) =>
    rendered ? countMarkdownHits(text, regex) : plain(text);
  const open = () => isBlockOpen(blocks, collapse, blockKey);
  const toolMarkdown = renderMode === "rendered";
  const text = block.text ?? "";
  switch (block.kind) {
    case "text":
      return prose(text, markdown);
    case "thinking":
      return plain(thinkingPreview(text)) + (open() ? prose(text, markdown) : 0);
    case "tool_use": {
      const name = block.toolName ?? "tool";
      const view = describeTool(name, block.toolInput, t, { markdown: toolMarkdown, regex });
      const body = view.prose && open() ? prose(view.prose, toolMarkdown) : 0;
      return plain(name) + plain(view.hint) + body;
    }
    case "tool_result": {
      const view = toolResultView(block, t("imageFallback"), toolMarkdown);
      if (!open()) return plain(view.preview);
      const full = blocks.get(blockStateKey(blockKey, FULL_OUTPUT_STATE)) as
        | PersistedOutputText
        | null
        | undefined;
      return plain(view.preview) + prose(full ? full.text : view.shown, view.prose);
    }
    case "attachment":
      return (
        plain(block.toolName ? pathBasename(block.toolName) : "") + (open() ? plain(text) : 0)
      );
    default:
      return 0;
  }
}

export function countMessageHits(
  message: ChatMessage,
  index: number,
  context: HitContext
): number {
  const markdown = rendersMarkdown(message, context.renderMode);
  return message.blocks.reduce(
    (sum, block, blockIndex) =>
      sum + countBlockHits(block, `${index}:${blockIndex}`, markdown, context),
    0
  );
}
