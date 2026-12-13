// 设置「索引与导入」页签：增量刷新与全量重建，以及导入会话时记住的目录映射。

import { Trash2 } from "lucide-react";
import { useT } from "@/i18n";
import { useStore } from "@/store";
import { Button, Spinner } from "@/components/ui";
import { indexProgressLabel } from "@/components/IndexProgress";

export function IndexImportTab({
  mappings,
  onRemoveMapping,
}: {
  /** 云端根目录 → 本机目录；删除后要点「保存」才写入 */
  mappings: Record<string, string>;
  onRemoveMapping: (cloud: string) => void;
}) {
  const t = useT();
  const { refreshing, refreshIndex, indexProgress } = useStore();
  const entries = Object.entries(mappings);

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-lg border border-border p-3">
        <h3 className="text-xs font-semibold text-foreground">{t("indexMaintenance")}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="flex flex-col rounded-lg bg-surface-2/60 p-3">
            <div className="text-xs font-medium text-foreground">
              {t("incrementalRefresh")}
            </div>
            <p className="mt-1 flex-1 text-[11px] leading-relaxed text-muted">
              {t("incrementalRefreshHint")}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2 self-start"
              disabled={refreshing}
              onClick={() => void refreshIndex(false)}
            >
              {t("incrementalRefresh")}
            </Button>
          </div>
          <div className="flex flex-col rounded-lg bg-surface-2/60 p-3">
            <div className="text-xs font-medium text-foreground">{t("fullRebuild")}</div>
            <p className="mt-1 flex-1 text-[11px] leading-relaxed text-muted">
              {t("fullRebuildHint")}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2 self-start"
              disabled={refreshing}
              onClick={() => void refreshIndex(true)}
            >
              {t("fullRebuild")}
            </Button>
          </div>
        </div>
        {(refreshing || indexProgress) && (
          <p className="flex items-center gap-2 text-[11px] text-muted">
            <Spinner />
            {indexProgress ? indexProgressLabel(indexProgress, t) : t("indexingScanning")}
          </p>
        )}
      </section>

      <section className="space-y-2 rounded-lg border border-border p-3">
        <h3 className="text-xs font-semibold text-foreground">
          {t("importMappingsSection")}
        </h3>
        <p className="text-[11px] leading-relaxed text-muted">{t("importMappingsHint")}</p>
        {entries.length === 0 ? (
          <p className="text-[11px] text-muted">{t("importMappingsEmpty")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg bg-surface-2/60">
            {entries.map(([cloud, local]) => (
              <li key={cloud} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate" title={cloud}>
                  {cloud}
                </span>
                <span className="shrink-0 text-muted">→</span>
                <span className="min-w-0 flex-1 truncate text-foreground" title={local}>
                  {local}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onRemoveMapping(cloud)}
                  title={t("importMappingRemove")}
                >
                  <Trash2 size={13} />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
