// 打开会话的链接：点击（或中键）在新标签打开，已经开着时切过去。

import type { MouseEvent, ReactNode } from "react";
import type { SessionTarget } from "@/lib/tabs";
import { useTabs, type OpenSessionOptions } from "./TabsProvider";

function hrefFor(target: SessionTarget): string {
  return target.kind === "conversation"
    ? `#/conversation/${target.agent}/${encodeURIComponent(target.sessionId)}`
    : `#/external/${encodeURIComponent(target.id)}`;
}

export function SessionLink({
  target,
  options,
  className,
  tooltip,
  children,
}: {
  target: SessionTarget;
  /** 加载前显示的标题、要定位的消息等 */
  options?: OpenSessionOptions;
  className?: string;
  /** 悬停提示 */
  tooltip?: string;
  children: ReactNode;
}) {
  const { openSession } = useTabs();
  const open = (event: MouseEvent) => {
    event.preventDefault();
    openSession(target, options);
  };
  return (
    <a
      href={hrefFor(target)}
      title={tooltip}
      className={className}
      onClick={open}
      onAuxClick={(event) => {
        if (event.button === 1) open(event);
      }}
    >
      {children}
    </a>
  );
}
