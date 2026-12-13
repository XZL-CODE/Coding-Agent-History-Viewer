// 来源开关：勾选即生效，不经过设置弹窗的「保存」。侧栏的来源浮层与设置里的开关共用这一份逻辑。

import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errMessage } from "@/lib/api";
import { orderedAgents, settingsInputOf } from "@/lib/sources";
import type { Agent, SettingsView } from "@/lib/types";
import { AGENTS } from "@/lib/utils";

const SETTINGS_KEY = ["settings"] as const;

export interface SourceToggles {
  /** 设置已读到，开关可用 */
  ready: boolean;
  isShown: (agent: Agent) => boolean;
  /** 只剩它一个显示：至少保留一个来源，不可再关 */
  isLocked: (agent: Agent) => boolean;
  /** 正在保存的那个来源；保存期间其余开关也暂不可用 */
  pending: Agent | null;
  /** 最近一次切换失败的原因 */
  error: string | null;
  toggle: (agent: Agent) => void;
}

export function useSourceToggles(): SourceToggles {
  const queryClient = useQueryClient();
  // 与 useSettings / useEnabledAgents 共用缓存，这里不随挂载重复请求
  const { data } = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: api.getSettings,
    staleTime: Infinity,
  });
  // 保存期间先按新值显示，失败时退回已保存的值
  const [optimistic, setOptimistic] = useState<Agent[] | null>(null);
  const [pending, setPending] = useState<Agent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saved = data?.hiddenAgents;
  const hidden = optimistic ?? saved ?? [];
  const shownCount = AGENTS.length - orderedAgents(hidden).length;

  const isShown = (agent: Agent) => !hidden.includes(agent);
  const isLocked = (agent: Agent) => isShown(agent) && shownCount <= 1;

  const toggle = useCallback(
    (agent: Agent) => {
      // 以最近一次保存的设置为底，只改停用列表：弹窗里没保存的目录修改不会被一起写入
      const current = queryClient.getQueryData<SettingsView>(SETTINGS_KEY);
      if (!current || pending) return;
      const base = settingsInputOf(current);
      const turningOff = !base.hiddenAgents.includes(agent);
      const next = orderedAgents(
        turningOff
          ? [...base.hiddenAgents, agent]
          : base.hiddenAgents.filter((item) => item !== agent)
      );
      if (next.length >= AGENTS.length) return;

      setOptimistic(next);
      setPending(agent);
      setError(null);
      api
        .setSettings({ ...base, hiddenAgents: next })
        .then((view) => {
          // 与设置弹窗的保存一致：先用返回值更新设置，再全量失效，让索引按新的来源重新加载
          queryClient.setQueryData(SETTINGS_KEY, view);
          void queryClient.invalidateQueries();
        })
        .catch((cause) => setError(errMessage(cause)))
        .finally(() => {
          setOptimistic(null);
          setPending(null);
        });
    },
    [queryClient, pending]
  );

  return { ready: Boolean(data), isShown, isLocked, pending, error, toggle };
}
