// 会话内查找的命中：每条消息有几处由 countHits 从数据里算，分成小段算，不卡界面；
// 已经渲染的消息以画出来的高亮为准。当前命中记成「第几条消息的第几处」，消息没渲染也能指到。

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { WindowedListHandle } from "./WindowedList";

/** 每段最多算多久 */
const SLICE_MS = 10;
/** 算的过程中隔多久更新一次总数 */
const PUBLISH_MS = 120;
const HIT = "mark.find-hit";
const ACTIVE_CLASS = "find-hit-active";

/** 从哪条消息开始找第一处命中，找到后是否滚过去 */
export interface FindStart {
  index: number;
  /** always 滚过去；inside 只在命中就在这条消息里时滚；never 只标出来 */
  follow: "always" | "inside" | "never";
}

interface ActiveHit {
  message: number;
  ordinal: number;
}

interface FindSummary {
  total: number;
  /** 当前命中是第几处，从 0 数 */
  current: number;
  counting: boolean;
}

const EMPTY: FindSummary = { total: 0, current: 0, counting: false };

export function useFindHits({
  count,
  countHits,
  start,
  list,
  container,
}: {
  /** 消息条数 */
  count: number;
  /** 第 index 条消息的命中数；没在查找时为 null。查找词、显示方式变了就换一个函数 */
  countHits: ((index: number) => number) | null;
  /** 换一个对象时，从新的位置重新找第一处命中 */
  start: FindStart;
  list: RefObject<WindowedListHandle>;
  /** 消息列表的外层元素 */
  container: RefObject<HTMLElement>;
}) {
  const [summary, setSummary] = useState<FindSummary>(EMPTY);
  const counts = useRef<Int32Array>(new Int32Array(0));
  const counting = useRef(false);
  const active = useRef<ActiveHit | null>(null);

  const publish = useCallback(() => {
    let total = 0;
    let current = 0;
    counts.current.forEach((value, index) => {
      if (active.current?.message === index) {
        current = total + Math.min(active.current.ordinal, Math.max(0, value - 1));
      }
      total += value;
    });
    const next = { total, current, counting: counting.current };
    setSummary((old) =>
      old.total === next.total && old.current === next.current && old.counting === next.counting
        ? old
        : next
    );
  }, []);

  /** 给当前命中加上样式；它所在的消息没渲染时什么也不做 */
  const paint = useCallback(() => {
    const hit = active.current;
    const marks = hit && list.current?.element(hit.message)?.querySelectorAll(HIT);
    const target = marks?.[Math.min(hit?.ordinal ?? 0, marks.length - 1)] ?? null;
    container.current?.querySelectorAll(`.${ACTIVE_CLASS}`).forEach((mark) => {
      if (mark !== target) mark.classList.remove(ACTIVE_CLASS);
    });
    target?.classList.add(ACTIVE_CLASS);
  }, [list, container]);

  const activate = useCallback(
    (hit: ActiveHit, follow: boolean) => {
      active.current = hit;
      paint();
      if (!follow) return;
      list.current?.scrollTo(hit.message, {
        kind: "within",
        find: (item) => item.querySelectorAll<HTMLElement>(HIT)[hit.ordinal] ?? null,
      });
    },
    [list, paint]
  );

  const known = useRef<{ start: FindStart; count: number } | null>(null);
  useEffect(() => {
    if (!countHits || count === 0) {
      counts.current = new Int32Array(0);
      counting.current = false;
      active.current = null;
      known.current = null;
      setSummary(EMPTY);
      return;
    }
    // 只是展开状态或显示方式变了：重新数，当前命中留在原处
    if (known.current?.start !== start || known.current.count !== count) active.current = null;
    known.current = { start, count };
    counts.current = new Int32Array(count);
    counting.current = true;

    const first = Math.min(start.index, count - 1);
    let done = 0;
    let timer = 0;
    let published = performance.now();
    const step = () => {
      const until = performance.now() + SLICE_MS;
      while (done < count && performance.now() < until) {
        const index = (first + done) % count;
        counts.current[index] = countHits(index);
        done += 1;
        if (!active.current && counts.current[index] > 0) {
          const inside = start.follow === "inside" && index === first;
          activate({ message: index, ordinal: 0 }, start.follow === "always" || inside);
        }
      }
      counting.current = done < count;
      if (counting.current) timer = window.setTimeout(step);
      if (!counting.current || performance.now() - published > PUBLISH_MS) {
        published = performance.now();
        publish();
      }
    };
    step();
    return () => window.clearTimeout(timer);
  }, [countHits, count, start, activate, publish]);

  // 渲染内容变了（滚到新的消息、开合折叠块）：以画出来的为准，并重新标出当前命中
  const searching = countHits !== null;
  useEffect(() => {
    const element = container.current;
    if (!element || !searching) return;
    const reconcile = () => {
      let changed = false;
      element.querySelectorAll<HTMLElement>("[data-msg-index]").forEach((item) => {
        const index = Number(item.dataset.msgIndex);
        const value = item.querySelectorAll(HIT).length;
        if (index >= counts.current.length || counts.current[index] === value) return;
        counts.current[index] = value;
        changed = true;
      });
      paint();
      if (changed && !counting.current) publish();
    };
    const observer = new MutationObserver(reconcile);
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [searching, container, paint, publish]);

  /** 移到下一处（1）或上一处（-1），到头后从另一头接着找 */
  const move = useCallback(
    (step: 1 | -1) => {
      const values = counts.current;
      if (!values.some((value) => value > 0)) return;
      const from = active.current ?? { message: 0, ordinal: -1 };
      const ordinal = Math.min(from.ordinal, values[from.message] - 1) + step;
      if (ordinal >= 0 && ordinal < values[from.message]) {
        activate({ message: from.message, ordinal }, true);
      } else {
        let message = from.message;
        do {
          message = (message + step + values.length) % values.length;
        } while (values[message] === 0);
        activate({ message, ordinal: step > 0 ? 0 : values[message] - 1 }, true);
      }
      publish();
    },
    [activate, publish]
  );

  return { ...summary, move };
}
