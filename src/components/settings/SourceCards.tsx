// 设置「来源」页签：每个来源一张卡片，开关、数据目录与实际读取的路径放在一起。

import type { ChangeEvent } from "react";
import { useT, type DictKey } from "@/i18n";
import type { Agent, ResolvedPaths, SettingsInput } from "@/lib/types";
import { cn } from "@/lib/utils";
import { AGENT_DOT } from "@/components/AgentBadge";
import { Badge, Input, Switch } from "@/components/ui";

/** 需要点「保存」的那部分设置：各数据目录与导入映射（来源开关即点即生效，不在表单里） */
export type PathForm = Omit<SettingsInput, "hiddenAgents">;
export type PathField = Exclude<keyof PathForm, "importPathMappings">;

interface FieldSpec {
  key: PathField;
  label: DictKey;
  placeholder: DictKey;
}

interface ResolvedSpec {
  label: DictKey;
  path: string;
  exists: boolean;
}

interface SourceSpec {
  agent: Agent;
  title: DictKey;
  fields: FieldSpec[];
  /** 折叠在「高级」里的单项覆盖 */
  advanced?: FieldSpec[];
  /** 按已保存的设置解析出的实际路径；后端没有返回该来源时为空 */
  resolved: (paths: ResolvedPaths) => ResolvedSpec[];
}

const SOURCE_SPECS: SourceSpec[] = [
  {
    agent: "claude",
    title: "claudeDataSource",
    fields: [
      {
        key: "claudeDataDir",
        label: "claudeDataDirLabel",
        placeholder: "claudeDataDirPlaceholder",
      },
    ],
    advanced: [
      { key: "historyFile", label: "historyFileLabel", placeholder: "overridePlaceholder" },
      { key: "projectsDir", label: "projectsDirLabel", placeholder: "overridePlaceholder" },
      { key: "sessionsDir", label: "sessionsDirLabel", placeholder: "overridePlaceholder" },
    ],
    resolved: ({ claude }) =>
      claude
        ? [
            { label: "historyFileShort", path: claude.history, exists: claude.historyExists },
            { label: "projectsDirShort", path: claude.projects, exists: claude.projectsExists },
            { label: "sessionsDirShort", path: claude.sessions, exists: claude.sessionsExists },
          ]
        : [],
  },
  {
    agent: "codex",
    title: "codexDataSource",
    fields: [
      {
        key: "codexDataDir",
        label: "codexDataDirLabel",
        placeholder: "codexDataDirPlaceholder",
      },
    ],
    resolved: ({ codex }) =>
      codex
        ? [
            { label: "rootDirShort", path: codex.root, exists: codex.rootExists },
            { label: "historyFileShort", path: codex.history, exists: codex.historyExists },
            { label: "sessionsDirShort", path: codex.sessions, exists: codex.sessionsExists },
            {
              label: "archivedSessionsDirShort",
              path: codex.archivedSessions,
              exists: codex.archivedSessionsExists,
            },
          ]
        : [],
  },
  {
    agent: "antigravity",
    title: "geminiDataSource",
    fields: [
      {
        key: "geminiDataDir",
        label: "geminiDataDirLabel",
        placeholder: "geminiDataDirPlaceholder",
      },
    ],
    resolved: ({ gemini }) =>
      gemini
        ? [
            { label: "rootDirShort", path: gemini.root, exists: gemini.rootExists },
            {
              label: "antigravityConversationsShort",
              path: gemini.antigravityConversations,
              exists: gemini.antigravityConversationsExists,
            },
            {
              label: "geminiCliSessionsShort",
              path: gemini.geminiCliSessions,
              exists: gemini.geminiCliSessionsExists,
            },
          ]
        : [],
  },
  {
    agent: "grok",
    title: "grokDataSource",
    fields: [
      { key: "grokDataDir", label: "grokDataDirLabel", placeholder: "grokDataDirPlaceholder" },
      {
        key: "cursorDataDir",
        label: "cursorDataDirLabel",
        placeholder: "cursorDataDirPlaceholder",
      },
      {
        key: "cursorAppDataDir",
        label: "cursorAppDataDirLabel",
        placeholder: "cursorAppDataDirPlaceholder",
      },
    ],
    resolved: ({ grok }) =>
      grok
        ? [
            { label: "grokRootShort", path: grok.grokRoot, exists: grok.grokRootExists },
            { label: "cursorRootShort", path: grok.cursorRoot, exists: grok.cursorRootExists },
            { label: "desktopDbShort", path: grok.desktopDb, exists: grok.desktopDbExists },
          ]
        : [],
  },
  {
    agent: "deepseek",
    title: "dshDataSource",
    fields: [
      { key: "dshDataDir", label: "dshDataDirLabel", placeholder: "dshDataDirPlaceholder" },
    ],
    resolved: ({ deepseek }) =>
      deepseek
        ? [
            { label: "rootDirShort", path: deepseek.root, exists: deepseek.rootExists },
            {
              label: "sessionsDirShort",
              path: deepseek.sessions,
              exists: deepseek.sessionsExists,
            },
          ]
        : [],
  },
  {
    agent: "freehand",
    title: "freehandDataSource",
    fields: [
      {
        key: "freehandDataDir",
        label: "freehandDataDirLabel",
        placeholder: "freehandDataDirPlaceholder",
      },
    ],
    resolved: ({ freehand }) =>
      freehand
        ? [
            { label: "rootDirShort", path: freehand.root, exists: freehand.rootExists },
            {
              label: "sessionsDirShort",
              path: freehand.sessions,
              exists: freehand.sessionsExists,
            },
          ]
        : [],
  },
];

function FormField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      <Input
        value={value}
        placeholder={placeholder}
        onChange={onChange}
        spellCheck={false}
      />
    </label>
  );
}

function ResolvedRow({ label, path, exists }: { label: string; path: string; exists: boolean }) {
  const t = useT();
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-24 shrink-0 text-muted">{label}</span>
      <span className="min-w-0 flex-1 truncate text-foreground" title={path}>
        {path}
      </span>
      <Badge tone={exists ? "success" : "warning"}>
        {exists ? t("exists") : t("notExists")}
      </Badge>
    </div>
  );
}

function SourceCard({
  spec,
  shown,
  locked,
  switchDisabled,
  onToggle,
  form,
  onFieldChange,
  resolved,
}: {
  spec: SourceSpec;
  shown: boolean;
  /** 只剩它一个显示，不可再关 */
  locked: boolean;
  switchDisabled: boolean;
  onToggle: () => void;
  form: PathForm;
  onFieldChange: (key: PathField, value: string) => void;
  resolved: ResolvedPaths | undefined;
}) {
  const t = useT();
  const title = t(spec.title);
  const rows = resolved ? spec.resolved(resolved) : [];
  const field = ({ key, label, placeholder }: FieldSpec) => (
    <FormField
      key={key}
      label={t(label)}
      value={form[key]}
      placeholder={t(placeholder)}
      onChange={(event) => onFieldChange(key, event.target.value)}
    />
  );

  return (
    <section
      data-source-card={spec.agent}
      className={cn("rounded-lg border border-border", !shown && "bg-surface-2/40")}
    >
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span
          className="flex shrink-0"
          title={locked ? t("shownSourcesKeepOne") : undefined}
        >
          <Switch
            checked={shown}
            disabled={switchDisabled}
            onClick={onToggle}
            aria-label={t("sourceSwitchLabel", { name: title })}
          />
        </span>
        <span
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            AGENT_DOT[spec.agent],
            !shown && "opacity-50"
          )}
          aria-hidden
        />
        <h3
          className={cn(
            "min-w-0 flex-1 truncate text-xs font-semibold",
            shown ? "text-foreground" : "text-muted"
          )}
        >
          {title}
        </h3>
        {!shown && <Badge tone="muted">{t("sourceHiddenTag")}</Badge>}
      </div>

      {/* 停用的来源只留标题行；已填的目录保留在表单里，重新打开后还在 */}
      {shown && (
        <div className="space-y-3 border-t border-border px-3 pb-3 pt-3">
          {spec.fields.map(field)}

          {spec.advanced && (
            <details className="rounded-lg border border-border">
              <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-muted">
                {t("advancedOverrides")}
              </summary>
              <div className="space-y-3 px-3 pb-3 pt-1">{spec.advanced.map(field)}</div>
            </details>
          )}

          {rows.length > 0 && (
            <div className="space-y-2 rounded-lg bg-surface-2/60 p-2.5" data-resolved-paths>
              <div className="text-[11px] font-medium text-muted">
                {t("sourceReadsFrom")}
              </div>
              {rows.map((row) => (
                <ResolvedRow
                  key={row.label}
                  label={t(row.label)}
                  path={row.path}
                  exists={row.exists}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function SourcesTab({
  form,
  onFieldChange,
  resolved,
  isShown,
  isLocked,
  switchesDisabled,
  onToggle,
  toggleError,
}: {
  form: PathForm;
  onFieldChange: (key: PathField, value: string) => void;
  resolved: ResolvedPaths | undefined;
  isShown: (agent: Agent) => boolean;
  isLocked: (agent: Agent) => boolean;
  /** 设置未读到，或正有一次写入在进行 */
  switchesDisabled: boolean;
  onToggle: (agent: Agent) => void;
  toggleError: string | null;
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      <p className="text-[11px] leading-relaxed text-muted">{t("sourcesTabHint")}</p>
      {toggleError && (
        <p className="text-xs text-danger" role="alert">
          {t("sourceToggleFailed", { error: toggleError })}
        </p>
      )}
      {SOURCE_SPECS.map((spec) => (
        <SourceCard
          key={spec.agent}
          spec={spec}
          shown={isShown(spec.agent)}
          locked={isLocked(spec.agent)}
          switchDisabled={switchesDisabled || isLocked(spec.agent)}
          onToggle={() => onToggle(spec.agent)}
          form={form}
          onFieldChange={onFieldChange}
          resolved={resolved}
        />
      ))}
    </div>
  );
}
