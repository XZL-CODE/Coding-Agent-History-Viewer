// 设置弹窗：标题与底栏固定，中间分「来源 / 索引与导入 / 更新」三个页签。
// 来源开关即点即生效；数据目录与导入映射的修改要点底栏的「保存」。

import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useSettings } from "@/hooks/queries";
import { useSourceToggles } from "@/hooks/useSourceToggles";
import { api, errMessage } from "@/lib/api";
import { useT, type DictKey } from "@/i18n";
import { settingsInputOf } from "@/lib/sources";
import type { SettingsView } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button, Spinner } from "@/components/ui";
import { UpdateSettingsSection } from "./AppUpdate";
import { IndexImportTab } from "./settings/IndexImportTab";
import { SourcesTab, type PathField, type PathForm } from "./settings/SourceCards";

type SettingsTab = "sources" | "index" | "updates";

const TABS: { id: SettingsTab; label: DictKey }[] = [
  { id: "sources", label: "settingsTabSources" },
  { id: "index", label: "settingsTabIndex" },
  { id: "updates", label: "settingsTabUpdates" },
];

const PATH_FIELDS: PathField[] = [
  "claudeDataDir",
  "codexDataDir",
  "geminiDataDir",
  "grokDataDir",
  "cursorDataDir",
  "cursorAppDataDir",
  "dshDataDir",
  "freehandDataDir",
  "historyFile",
  "projectsDir",
  "sessionsDir",
];

const EMPTY_FORM: PathForm = {
  claudeDataDir: "",
  codexDataDir: "",
  geminiDataDir: "",
  grokDataDir: "",
  cursorDataDir: "",
  cursorAppDataDir: "",
  dshDataDir: "",
  freehandDataDir: "",
  historyFile: "",
  projectsDir: "",
  sessionsDir: "",
  importPathMappings: {},
};

/** 后端当前值里需要点「保存」的那部分 */
function pathFormOf(view: SettingsView): PathForm {
  const { hiddenAgents: _hiddenAgents, ...paths } = settingsInputOf(view);
  return paths;
}

function sameMappings(a: Record<string, string>, b: Record<string, string>) {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  return keysA.length === keysB.length && keysA.every((key) => a[key] === b[key]);
}

function samePathForm(a: PathForm, b: PathForm) {
  return (
    PATH_FIELDS.every((key) => a[key] === b[key]) &&
    sameMappings(a.importPathMappings, b.importPathMappings)
  );
}

interface FormState {
  form: PathForm;
  /** 表单上次与后端对齐时的值；之后表单与它不同即为用户改过 */
  synced: PathForm | null;
}

export function SettingsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const t = useT();
  const settingsQ = useSettings(open);
  const data = settingsQ.data;
  const toggles = useSourceToggles();

  const [tab, setTab] = useState<SettingsTab>("sources");
  const [state, setState] = useState<FormState>({ form: EMPTY_FORM, synced: null });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState(false);
  const { form } = state;

  // 后端值变化时（首次读取、保存、切换来源开关）对齐表单；用户改过还没保存的内容保留不动
  useEffect(() => {
    if (!data) return;
    const next = pathFormOf(data);
    setState((current) => {
      const untouched =
        current.synced === null || samePathForm(current.form, current.synced);
      return { form: untouched ? next : current.form, synced: next };
    });
  }, [data]);

  // 每次打开回到「来源」页签，并清掉上次的提示
  useEffect(() => {
    if (open) {
      setTab("sources");
      setSaveError(null);
      setSavedMsg(false);
    }
  }, [open]);

  const dirty = useMemo(
    () => (data ? !samePathForm(form, pathFormOf(data)) : false),
    [form, data]
  );

  if (!open) return null;

  const editForm = (change: (form: PathForm) => PathForm) => {
    setSavedMsg(false);
    setState((current) => ({ ...current, form: change(current.form) }));
  };
  const setField = (key: PathField, value: string) =>
    editForm((current) => ({ ...current, [key]: value }));
  const removeMapping = (cloud: string) =>
    editForm((current) => {
      const next = { ...current.importPathMappings };
      delete next[cloud];
      return { ...current, importPathMappings: next };
    });

  // 一次只进行一个写入：保存与来源开关互相等待，避免后到的请求用旧值盖掉先到的修改
  const writing = saving || toggles.pending !== null;

  const handleSave = async () => {
    if (!dirty || writing || !data) return;
    setSaving(true);
    setSaveError(null);
    setSavedMsg(false);
    try {
      // 来源开关已即时保存，这里带上它当前的值，只改目录与映射
      const saved = queryClient.getQueryData<SettingsView>(["settings"]) ?? data;
      const next = await api.setSettings({
        ...form,
        hiddenAgents: settingsInputOf(saved).hiddenAgents,
      });
      const synced = pathFormOf(next);
      setState({ form: synced, synced });
      // 先用返回值刷新 resolved 显示，再全量失效让索引按新数据源懒重建
      queryClient.setQueryData(["settings"], next);
      await queryClient.invalidateQueries();
      setSavedMsg(true);
    } catch (e) {
      setSaveError(errMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const renderTab = () => {
    if (tab === "updates") return <UpdateSettingsSection />;
    if (settingsQ.isLoading) {
      return (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted">
          <Spinner /> {t("loadingSettings")}
        </div>
      );
    }
    if (settingsQ.isError) {
      return (
        <p className="py-6 text-center text-xs text-danger">
          {t("loadSettingsFailed", { error: errMessage(settingsQ.error) })}
        </p>
      );
    }
    if (tab === "index") {
      return (
        <IndexImportTab
          mappings={form.importPathMappings}
          onRemoveMapping={removeMapping}
        />
      );
    }
    return (
      <SourcesTab
        form={form}
        onFieldChange={setField}
        resolved={data?.resolved}
        isShown={toggles.isShown}
        isLocked={toggles.isLocked}
        switchesDisabled={!toggles.ready || writing}
        onToggle={toggles.toggle}
        toggleError={toggles.error}
      />
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* 遮罩 */}
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />

      {/* 卡片：固定高度，切换页签时不跳动；只有中间一段滚动 */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("settingsTitle")}
        data-settings-dialog
        className="relative flex h-[min(720px,calc(100vh-2rem))] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-2xl"
      >
        <header className="shrink-0 border-b border-border">
          <div className="flex items-center justify-between px-5 pb-1 pt-3">
            <h2 className="text-sm font-semibold text-foreground">{t("settingsTitle")}</h2>
            <Button variant="ghost" size="icon-sm" onClick={onClose} title={t("close")}>
              <X size={16} />
            </Button>
          </div>
          <div role="tablist" aria-label={t("settingsTitle")} className="flex gap-1 px-3.5">
            {TABS.map(({ id, label }) => {
              const selected = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-settings-tab={id}
                  onClick={() => setTab(id)}
                  className={cn(
                    "relative rounded-t-md px-2.5 pb-2 pt-1.5 text-xs font-medium transition-colors focus-visible:bg-surface-2 focus-visible:outline-none",
                    selected ? "text-accent" : "text-muted hover:text-foreground"
                  )}
                >
                  {t(label)}
                  {selected && (
                    <span
                      aria-hidden
                      className="absolute inset-x-2 bottom-0 h-0.5 rounded-t bg-accent"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </header>

        <div
          role="tabpanel"
          data-settings-body
          className="min-h-0 flex-1 overflow-y-auto px-5 py-4"
        >
          {renderTab()}
        </div>

        <footer className="shrink-0 space-y-2 border-t border-border px-5 py-3">
          {saveError && (
            <p className="text-xs text-danger" role="alert">
              {t("saveFailed", { error: saveError })}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span
              className="min-w-0 flex-1 truncate text-[11px] text-muted"
              title={data?.configPath}
            >
              {data ? t("configFileLabel", { path: data.configPath }) : ""}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              {dirty ? (
                <span
                  data-unsaved-hint
                  className="flex items-center gap-1.5 text-xs font-medium text-warning"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden />
                  {t("unsavedChanges")}
                </span>
              ) : (
                savedMsg && (
                  <span className="text-xs text-success">{t("savedMessage")}</span>
                )
              )}
              <Button variant="outline" size="sm" onClick={onClose}>
                {t("close")}
              </Button>
              <Button
                size="sm"
                onClick={handleSave}
                disabled={!dirty || writing || !data}
                data-settings-save
              >
                {saving && <Spinner className="border-accent-fg/40 border-t-accent-fg" />}
                {saving ? t("saving") : t("save")}
              </Button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
