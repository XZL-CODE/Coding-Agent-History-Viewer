// 存在 localStorage 里的界面偏好（渲染方式、内容宽度等）。同一偏好可能同时显示在几个保持渲染的会话
// 标签里，一处改了其余各处立即跟着变，所以经由这里读写，而不是各自在挂载时读一次。

import { useCallback, useSyncExternalStore } from "react";

const listeners = new Map<string, Set<() => void>>();

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 读写一个字符串偏好；parse 把存的原值（没有时为 null）转成可用的值 */
export function useStoredPreference<T extends string>(
  key: string,
  parse: (raw: string | null) => T
): [T, (next: T) => void] {
  const subscribe = useCallback(
    (notify: () => void) => {
      let set = listeners.get(key);
      if (!set) {
        set = new Set();
        listeners.set(key, set);
      }
      set.add(notify);
      return () => {
        set.delete(notify);
      };
    },
    [key]
  );
  const raw = useSyncExternalStore(subscribe, () => readRaw(key));
  const update = useCallback(
    (next: T) => {
      try {
        localStorage.setItem(key, next);
      } catch {
        /* 忽略持久化失败 */
      }
      listeners.get(key)?.forEach((notify) => notify());
    },
    [key]
  );
  return [parse(raw), update];
}
