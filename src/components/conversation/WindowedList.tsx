// 只渲染视口附近几屏的长列表。没渲染的部分用两块占位撑出高度：量过的用实际高度，没量过的用预估。
// 视口上方的内容实际高度与记录不同时（第一次渲染、折叠块开合、页头变高），同步修正滚动位置，
// 正在看的内容不会跳动。滚动区是最近的 `[data-scroll-root]` 祖先。

import {
  forwardRef,
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import type { ScrollAnchor } from "@/lib/tabs";

/** 视口上下至少保持渲染这么多像素 */
const NEAR = 600;
/** 不够时一次渲染到这么远，免得每滚一点就重新渲染 */
const FAR = 1400;
/** 选中文字时为了不丢选区最多保持渲染的条数 */
const MAX_HELD = 400;
/** 定位时最多重新摆放几次：每次渲染出新内容后位置会变 */
const MAX_PLACE_TRIES = 10;

/** 把某一条放到视口的哪里 */
export type ListPlace =
  /** 正中；比视口高时从开头看起 */
  | { kind: "center" }
  /** 视口顶边在这一条里往下 offset 像素 */
  | { kind: "offset"; offset: number }
  /** 这一条里的某个元素放到正中；找不到时同 center */
  | { kind: "within"; find: (item: HTMLElement) => HTMLElement | null };

export interface WindowedListHandle {
  scrollTo: (index: number, place?: ListPlace) => void;
  /** 第 index 条的外框；没有渲染时为 null */
  element: (index: number) => HTMLElement | null;
  /** 当前阅读位置；正在定位或没有显示时为 null */
  anchor: () => ScrollAnchor | null;
}

interface Range {
  start: number;
  end: number;
}

/** 每条的高度与前缀和 */
class HeightIndex {
  private readonly heights: Float64Array;
  private readonly offsets: Float64Array;
  /** offsets[0..valid] 是对的 */
  private valid = 0;

  constructor(readonly count: number, heightOf: (index: number) => number) {
    this.heights = Float64Array.from({ length: count }, (_, index) => heightOf(index));
    this.offsets = new Float64Array(count + 1);
  }

  height(index: number): number {
    return this.heights[index];
  }

  set(index: number, height: number) {
    this.heights[index] = height;
    this.valid = Math.min(this.valid, index);
  }

  /** 第 index 条的顶边；index = count 时是总高度 */
  offset(index: number): number {
    for (; this.valid < index; this.valid += 1) {
      this.offsets[this.valid + 1] = this.offsets[this.valid] + this.heights[this.valid];
    }
    return this.offsets[index];
  }

  /** 位置 y 落在哪一条里；超出两端时取第一条或最后一条 */
  at(y: number): number {
    this.offset(this.count);
    let low = 0;
    let high = this.count - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.offsets[middle] <= y) low = middle;
      else high = middle - 1;
    }
    return Math.max(0, low);
  }
}

interface Store<T> {
  items: readonly T[];
  estimate: (item: T, width: number) => number;
  heights: HeightIndex;
}

function itemIndex(node: Node | null): number | null {
  const element = node instanceof Element ? node : node?.parentElement;
  const item = element?.closest<HTMLElement>("[data-msg-index]");
  return item ? Number(item.dataset.msgIndex) : null;
}

/** 选区两端所在的条目：它们要保持渲染，否则选区会丢 */
function selectedRange(list: HTMLElement): Range | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !list.contains(selection.anchorNode)) return null;
  const from = itemIndex(selection.anchorNode);
  const to = itemIndex(selection.focusNode) ?? from;
  if (from === null || to === null) return null;
  return { start: Math.min(from, to), end: Math.max(from, to) + 1 };
}

function placeItem(root: HTMLElement, item: HTMLElement, place: ListPlace) {
  const inner = place.kind === "within" ? place.find(item) : null;
  if (inner) {
    // 命中可能在自带滚动条的工具输出里，要连里面那层一起滚
    inner.scrollIntoView({ block: "center" });
    return;
  }
  const view = root.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  if (place.kind === "offset") {
    root.scrollTop += box.top - view.top + place.offset;
  } else if (box.height > view.height * 0.8) {
    root.scrollTop += box.top - view.top - view.height * 0.1;
  } else {
    root.scrollTop += box.top + box.height / 2 - (view.top + view.height / 2);
  }
}

interface WindowedListProps<T> {
  items: readonly T[];
  keyOf: (item: T, index: number) => string | number;
  /** 没渲染的条目大约多高（含条目之间的间距）；换一个函数时，没渲染的条目全部重新预估 */
  estimate: (item: T, width: number) => number;
  render: (item: T, index: number) => ReactNode;
  /** 视口正中是第几条；还在列表上方时为 null */
  onView?: (index: number | null) => void;
  /** 条目外框的样式；条目之间的间距用内边距，这样才算进高度 */
  itemClassName?: string;
}

function WindowedListInner<T>(
  { items, keyOf, estimate, render, onView, itemClassName }: WindowedListProps<T>,
  ref: React.ForwardedRef<WindowedListHandle>
) {
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement | null>(null);
  // 预估高度要用实际宽度，所以第一次只渲染外框来量宽度；所在标签没显示时一直等到显示
  const [width, setWidth] = useState<number | null>(null);
  const [range, setRange] = useState<Range>({ start: 0, end: 20 });
  const start = Math.min(range.start, items.length);
  const end = Math.min(range.end, items.length);
  const mounted = useRef<Range>({ start, end });
  const store = useRef<Store<T> | null>(null);
  /** 重新预估让上方占位变了多少，滚动位置要跟着补上 */
  const carry = useRef(0);
  if (width !== null && (store.current?.items !== items || store.current.estimate !== estimate)) {
    const old = store.current;
    const same = (index: number) =>
      old !== null &&
      index < old.items.length &&
      index < items.length &&
      keyOf(old.items[index], index) === keyOf(items[index], index);
    // 会话刷新后前面的消息不变，沿用量过的高度；预估方式变了时只有正渲染着的那些还算数
    const keep = (index: number) =>
      same(index) &&
      (old?.estimate === estimate ||
        (index >= mounted.current.start && index < mounted.current.end));
    const heights = new HeightIndex(items.length, (index) =>
      old && keep(index) ? old.heights.height(index) : estimate(items[index], width)
    );
    if (old && same(mounted.current.start)) {
      carry.current +=
        heights.offset(mounted.current.start) - old.heights.offset(mounted.current.start);
    }
    store.current = { items, estimate, heights };
  }

  /** 上次处理完时的滚动位置 */
  const lastTop = useRef<number | null>(null);
  /** 刚换了一批条目，还没量过 */
  const fresh = useRef(true);
  const pending = useRef<{ index: number; place: ListPlace; tries: number } | null>(null);
  /** 列表顶边在滚动内容里的位置；页头变高变矮时会变 */
  const listTop = useRef<number | null>(null);
  const view = useRef(onView);
  view.current = onView;

  const element = useCallback((index: number): HTMLElement | null => {
    const { start: first, end: last } = mounted.current;
    if (index < first || index >= last) return null;
    // 第一个子元素是上方占位
    const child = listRef.current?.children[index - first + 1];
    return child instanceof HTMLElement ? child : null;
  }, []);

  /** 量高度、修正滚动位置、算出该渲染哪些；需要换一批时调用 commit */
  const sync = useCallback(
    (commit: (next: Range) => void) => {
      const list = listRef.current;
      const root = rootRef.current;
      const heights = store.current?.heights;
      if (!list || !root || !heights || heights.count === 0 || root.clientHeight === 0) return;
      const { start: first, end: last } = mounted.current;

      const rootTop = root.getBoundingClientRect().top;
      const scrolled = root.scrollTop;
      const contentTop = list.getBoundingClientRect().top - rootTop + scrolled;
      // 内容变矮时浏览器会把滚动位置截到最底部，这时要从截断之前的位置算起。换一批条目是同步
      // 完成的，用户插不进来，期间的变化都是浏览器截的（WebKit 可能按中途的高度截）
      const known = lastTop.current ?? scrolled;
      const clamped =
        fresh.current ||
        (scrolled < known && scrolled >= root.scrollHeight - root.clientHeight - 1);
      const position = clamped ? known : scrolled;
      let moved = contentTop - (listTop.current ?? contentTop);
      if (Math.abs(moved) < 1) moved = 0;
      if (listTop.current === null || moved !== 0) listTop.current = contentTop;

      // 内容变化之前视口顶边在列表里的位置
      moved += carry.current;
      carry.current = 0;
      const before = position - contentTop + moved;
      const reading = heights.at(before);
      // 停在最底部时（End 键、把滚动条拖到底），新渲染的条目比预估高也仍然停在最底部
      const atEnd =
        fresh.current &&
        before > 0 &&
        before + root.clientHeight >= heights.offset(heights.count);
      fresh.current = false;
      const inside = before - heights.offset(reading);
      let shift = before > 0 ? moved : 0;
      for (let index = first; index < last; index += 1) {
        const height = element(index)?.getBoundingClientRect().height ?? 0;
        const change = height - heights.height(index);
        if (height === 0 || Math.abs(change) < 0.5) continue;
        if (atEnd || index < reading) shift += change;
        // 正在看的这一条变矮（全部折叠）：视口顶边停在它的末尾，不滑到后面几条去
        else if (index === reading && inside > height) shift += height - inside;
        heights.set(index, height);
      }

      const target = pending.current;
      const item = target ? element(target.index) : null;
      if (target && item) placeItem(root, item, target.place);
      else if (!target && position + shift !== scrolled) root.scrollTop = position + shift;
      lastTop.current = root.scrollTop;

      const top =
        target && !item
          ? heights.offset(target.index) - root.clientHeight / 2
          : root.scrollTop - contentTop;
      const bottom = top + root.clientHeight;
      if (first <= heights.at(top - NEAR) && last > heights.at(bottom + NEAR)) {
        pending.current = null;
      } else {
        if (target) {
          target.tries += 1;
          if (target.tries > MAX_PLACE_TRIES) pending.current = null;
        }
        const next = { start: heights.at(top - FAR), end: heights.at(bottom + FAR) + 1 };
        const held = selectedRange(list);
        if (held) {
          const both = {
            start: Math.min(next.start, held.start),
            end: Math.max(next.end, held.end),
          };
          if (both.end - both.start <= MAX_HELD) Object.assign(next, both);
        }
        commit(next);
      }
      if (!pending.current) {
        const middle = root.scrollTop - contentTop + root.clientHeight / 2;
        view.current?.(middle < 0 ? null : heights.at(middle));
      }
    },
    [element]
  );

  const observer = useRef<ResizeObserver | null>(null);
  const observed = useRef(new Set<Element>());
  useLayoutEffect(() => {
    const list = listRef.current;
    const root = list?.closest<HTMLElement>("[data-scroll-root]") ?? null;
    rootRef.current = root;
    if (!list || !root) return;
    // 滚动位置由 sync 修正，不让浏览器再修正一次
    root.style.overflowAnchor = "none";
    // 滚动与尺寸变化时立即渲染，赶在这一帧画出来之前
    const now = () => {
      if (list.clientWidth > 0) setWidth((value) => value ?? list.clientWidth);
      sync((next) => flushSync(() => setRange(next)));
    };
    const resize = new ResizeObserver(now);
    observer.current = resize;
    // 滚动区本身：窗口大小、标签的显示与隐藏；里面的内容：页头高度
    resize.observe(root);
    if (root.firstElementChild) resize.observe(root.firstElementChild);
    root.addEventListener("scroll", now, { passive: true });
    if (list.clientWidth > 0) setWidth(list.clientWidth);
    return () => {
      root.removeEventListener("scroll", now);
      resize.disconnect();
      observer.current = null;
      observed.current.clear();
      root.style.overflowAnchor = "";
    };
  }, [sync]);

  // 每次渲染之后：盯住新渲染的条目，量高度并对准位置
  useLayoutEffect(() => {
    if (mounted.current.start !== start || mounted.current.end !== end) fresh.current = true;
    mounted.current = { start, end };
    const list = listRef.current;
    if (!list || width === null) return;
    const current = new Set<Element>();
    for (let index = start; index < end; index += 1) {
      const item = element(index);
      if (!item) continue;
      current.add(item);
      if (!observed.current.has(item)) observer.current?.observe(item);
    }
    observed.current.forEach((item) => {
      if (!current.has(item)) observer.current?.unobserve(item);
    });
    observed.current = current;
    sync(setRange);
  });

  useImperativeHandle(
    ref,
    () => ({
      scrollTo: (index, place = { kind: "center" }) => {
        pending.current = { index, place, tries: 0 };
        setRange((value) => ({ ...value }));
      },
      element,
      anchor: () => {
        const list = listRef.current;
        const root = rootRef.current;
        const heights = store.current?.heights;
        if (!list || !root || !heights || heights.count === 0) return null;
        if (pending.current || root.clientHeight === 0) return null;
        const y = root.getBoundingClientRect().top - list.getBoundingClientRect().top;
        const index = heights.at(y);
        return { index, offset: Math.round(y - heights.offset(index)) };
      },
    }),
    [element]
  );

  const heights = store.current?.heights;
  return (
    <div ref={listRef}>
      {width !== null && heights && (
        <>
          <div aria-hidden style={{ height: heights.offset(start) }} />
          {items.slice(start, end).map((item, position) => (
            <div
              key={keyOf(item, start + position)}
              data-msg-index={start + position}
              className={itemClassName}
            >
              {render(item, start + position)}
            </div>
          ))}
          <div
            aria-hidden
            style={{ height: heights.offset(items.length) - heights.offset(end) }}
          />
        </>
      )}
    </div>
  );
}

export const WindowedList = memo(forwardRef(WindowedListInner)) as <T>(
  props: WindowedListProps<T> & { ref?: React.Ref<WindowedListHandle> }
) => ReactNode;
