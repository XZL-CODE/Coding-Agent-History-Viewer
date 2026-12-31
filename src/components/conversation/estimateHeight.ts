// 还没渲染的消息大约多高。只影响滚动条的长短与一次渲染多少条，渲染后以实际高度为准，不必精确。

import type { ChatMessage, ContentBlock } from "@/lib/types";

/** 外框、内边距、标题行与到下一条的间距 */
const FRAME = 82;
/** 折叠着的块 */
const CLOSED_BLOCK = 32;
/** 块与块的间距 */
const BLOCK_GAP = 8;
/** 展开的工具输出最高 32rem，超出的在里面滚动 */
const OUTPUT_MAX = 512;
const LINE = 22;
const CHAR_WIDTH = 8;
/** 长文字只数前面这么多换行，够估高度了 */
const MAX_LINES = 2000;

function textHeight(text: string, width: number): number {
  let lines = Math.ceil((text.length * CHAR_WIDTH) / Math.max(200, width - 34));
  for (let at = text.indexOf("\n"); at >= 0 && lines < MAX_LINES; at = text.indexOf("\n", at + 1)) {
    lines += 1;
  }
  return lines * LINE;
}

function blockHeight(block: ContentBlock, width: number, expanded: boolean): number {
  const text = block.text ?? "";
  if (block.kind === "text") return textHeight(text, width);
  if (block.kind === "image") return LINE;
  if (!expanded) return CLOSED_BLOCK;
  if (block.kind === "tool_use") return CLOSED_BLOCK + 120;
  const body = textHeight(text, width);
  return CLOSED_BLOCK + (block.kind === "thinking" ? body : Math.min(OUTPUT_MAX, body));
}

export function estimateMessageHeight(
  message: ChatMessage,
  width: number,
  expanded: boolean
): number {
  return message.blocks.reduce(
    (sum, block, index) =>
      sum + blockHeight(block, width, expanded) + (index > 0 ? BLOCK_GAP : 0),
    FRAME
  );
}
