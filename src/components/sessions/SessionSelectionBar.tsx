// 导出会话时的工具条：已选数量、全选 / 清除，以及右端的「导出所选」。

import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import { useT } from "@/i18n";
import { formatNumber } from "@/lib/utils";
import { SessionExportButton, type ExportTarget } from "./SessionExport";

export function SessionSelectionBar({
  picked,
  total,
  onSelectAll,
  onClear,
  children,
}: {
  /** 已勾选的会话，按列表顺序 */
  picked: ExportTarget[];
  /** 当前列表里可勾选的会话数 */
  total: number;
  onSelectAll: () => void;
  onClear: () => void;
  /** 放在计数左侧的筛选控件 */
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2"
      data-session-selection-bar
    >
      {children}
      <span className="text-xs font-medium text-foreground">
        {picked.length === 0
          ? t("noSessionSelected")
          : t("selectedOfTotal", {
              count: formatNumber(picked.length),
              total: formatNumber(total),
            })}
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={onSelectAll}
        disabled={total === 0 || picked.length === total}
      >
        {t("selectAll")}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={onClear}
        disabled={picked.length === 0}
      >
        {t("clearSelection")}
      </Button>
      <div className="flex-1" />
      <SessionExportButton
        targets={picked}
        variant="primary"
        label={
          picked.length > 0
            ? `${t("exportSelected")} (${formatNumber(picked.length)})`
            : t("exportSelected")
        }
        title={t("exportSelectedTitle")}
      />
    </div>
  );
}
