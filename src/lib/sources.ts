// 来源（Harness）的设置辅助：保存用的输入、固定顺序，以及本机是否发现了某个来源的数据。

import type { Agent, ResolvedPaths, SettingsInput, SettingsView } from "./types";
import { AGENTS } from "./utils";

/** 按固定来源顺序去重，便于比较与保存 */
export function orderedAgents(agents: readonly Agent[]): Agent[] {
  return AGENTS.filter((agent) => agents.includes(agent));
}

/** 后端返回的设置里可保存的那部分；旧版本没有的字段按空值补齐 */
export function settingsInputOf(view: SettingsView): SettingsInput {
  return {
    claudeDataDir: view.claudeDataDir,
    codexDataDir: view.codexDataDir,
    geminiDataDir: view.geminiDataDir ?? "",
    grokDataDir: view.grokDataDir ?? "",
    cursorDataDir: view.cursorDataDir ?? "",
    cursorAppDataDir: view.cursorAppDataDir ?? "",
    dshDataDir: view.dshDataDir ?? "",
    freehandDataDir: view.freehandDataDir ?? "",
    hiddenAgents: orderedAgents(view.hiddenAgents ?? []),
    historyFile: view.historyFile,
    projectsDir: view.projectsDir,
    sessionsDir: view.sessionsDir,
    importPathMappings: { ...(view.importPathMappings ?? {}) },
  };
}

/**
 * 本机是否发现了该来源的数据：它存放会话的位置里有一个存在即算发现（只有根目录而没有会话目录不算；
 * DeepSeek Harness 的会话还可能在各 profile 下，所以根目录存在也算）。
 * 设置还没读到，或后端没有返回该来源的路径时为 null（不下结论）。
 */
export function sourceHasData(
  resolved: ResolvedPaths | undefined,
  agent: Agent
): boolean | null {
  if (!resolved) return null;
  switch (agent) {
    case "claude": {
      const paths = resolved.claude;
      if (!paths) return null;
      return paths.historyExists || paths.projectsExists || paths.sessionsExists;
    }
    case "codex": {
      const paths = resolved.codex;
      if (!paths) return null;
      return paths.historyExists || paths.sessionsExists || paths.archivedSessionsExists;
    }
    case "antigravity": {
      const paths = resolved.gemini;
      if (!paths) return null;
      return paths.antigravityConversationsExists || paths.geminiCliSessionsExists;
    }
    case "grok": {
      const paths = resolved.grok;
      if (!paths) return null;
      return paths.grokRootExists || paths.cursorRootExists || paths.desktopDbExists;
    }
    case "deepseek": {
      const paths = resolved.deepseek;
      if (!paths) return null;
      return paths.rootExists || paths.sessionsExists;
    }
    case "freehand": {
      const paths = resolved.freehand;
      if (!paths) return null;
      return paths.sessionsExists;
    }
  }
}
