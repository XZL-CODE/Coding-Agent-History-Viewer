// 标签栏：固定的「浏览」加上每个会话一个标签。只有「浏览」时不显示。
// 点击切换，× 或鼠标中键关闭，右键「关闭 / 关闭其他 / 关闭右侧」，标签多了横向滚动。

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { Compass, X } from "lucide-react";
import { useT } from "@/i18n";
import { cn, isMac, modKeyLabel, prettyPath } from "@/lib/utils";
import type { SessionTab } from "@/lib/tabs";
import { AGENT_DOT, AGENT_LABEL } from "@/components/AgentBadge";
import { useTabs } from "./TabsProvider";

const shortcut = (key: string) => `${modKeyLabel}${isMac ? "" : "+"}${key}`;

const TAB_CLASS =
  "group relative flex h-full shrink-0 cursor-default select-none items-center gap-1.5 border-r border-border px-3 text-xs outline-none transition-colors focus-visible:bg-surface-2";

function tabStateClass(selected: boolean): string {
  return selected
    ? "bg-background font-medium text-foreground after:absolute after:inset-x-0 after:top-0 after:h-0.5 after:bg-accent"
    : "text-muted hover:bg-surface-2/70 hover:text-foreground";
}

/** Enter / 空格选中标签 */
function onTabKey(event: ReactKeyboardEvent, select: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    select();
  }
}

function SessionTabButton({
  tab,
  selected,
  onSelect,
  onClose,
  onMenu,
}: {
  tab: SessionTab;
  selected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onMenu: (event: ReactMouseEvent) => void;
}) {
  const t = useT();
  const title = tab.title || t("tabLoading");
  const tooltip = [
    tab.title || null,
    [
      tab.agent ? t(AGENT_LABEL[tab.agent]) : null,
      tab.target.kind === "external" ? t("tabExternalTag") : null,
      tab.project ? prettyPath(tab.project) : null,
    ]
      .filter(Boolean)
      .join(" · ") || null,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <div
      role="tab"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      title={tooltip || undefined}
      onClick={onSelect}
      onKeyDown={(event) => onTabKey(event, onSelect)}
      onMouseDown={(event) => {
        // 中键按下时不要进入自动滚动
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button === 1) {
          event.preventDefault();
          onClose();
        }
      }}
      onContextMenu={onMenu}
      className={cn(TAB_CLASS, "max-w-[240px] pr-1.5", tabStateClass(selected))}
    >
      {tab.agent && (
        <span
          aria-hidden
          className={cn("h-1.5 w-1.5 shrink-0 rounded-full", AGENT_DOT[tab.agent])}
        />
      )}
      <span className="min-w-0 truncate">{title}</span>
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("tabClose")}
        title={isMac ? t("tabClose") : t("tabCloseWithShortcut", { shortcut: shortcut("W") })}
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
        className={cn(
          "flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted transition-opacity hover:bg-surface-2 hover:text-foreground",
          selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        )}
      >
        <X size={12} />
      </button>
    </div>
  );
}

interface MenuState {
  key: string;
  x: number;
  y: number;
}

function TabMenu({ menu, onDone }: { menu: MenuState; onDone: () => void }) {
  const t = useT();
  const { tabs, close, closeOthers, closeRight } = useTabs();
  const ref = useRef<HTMLDivElement>(null);
  const index = tabs.findIndex((tab) => tab.key === menu.key);

  useEffect(() => {
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && ref.current?.contains(event.target)) return;
      onDone();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDone();
    };
    document.addEventListener("mousedown", dismiss, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onDone);
    window.addEventListener("resize", onDone);
    return () => {
      document.removeEventListener("mousedown", dismiss, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onDone);
      window.removeEventListener("resize", onDone);
    };
  }, [onDone]);

  const items = [
    { label: t("tabClose"), disabled: false, run: () => close(menu.key) },
    {
      label: t("tabCloseOthers"),
      disabled: tabs.length <= 1,
      run: () => closeOthers(menu.key),
    },
    {
      label: t("tabCloseRight"),
      disabled: index < 0 || index >= tabs.length - 1,
      run: () => closeRight(menu.key),
    },
  ];

  return (
    <div
      ref={ref}
      role="menu"
      style={{
        left: Math.min(menu.x, window.innerWidth - 188),
        top: Math.min(menu.y, window.innerHeight - 120),
      }}
      className="fixed z-50 w-44 rounded-lg border border-border bg-surface p-1 text-xs shadow-lg"
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onClick={() => {
            item.run();
            onDone();
          }}
          className="block w-full rounded-md px-2.5 py-1.5 text-left text-foreground transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:text-muted/60"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function TabBar() {
  const t = useT();
  const { tabs, active, activate, close } = useTabs();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const listRef = useRef<HTMLDivElement>(null);

  // 当前标签滚进可见范围；标题加载出来后标签会变宽，也要再看一次
  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs]);

  if (tabs.length === 0) return null;

  return (
    <div className="flex h-9 shrink-0 border-b border-border bg-surface">
      <div
        ref={listRef}
        role="tablist"
        aria-label={t("tabsLabel")}
        className="scrollbar-none flex min-w-0 flex-1 overflow-x-auto"
        onWheel={(event) => {
          // 竖向滚轮也能横向翻动标签
          if (event.deltaY !== 0 && event.deltaX === 0) {
            event.currentTarget.scrollLeft += event.deltaY;
          }
        }}
      >
        <div
          role="tab"
          aria-selected={active === null}
          tabIndex={active === null ? 0 : -1}
          title={t("tabsBrowseTitle", { shortcut: shortcut("1") })}
          onClick={() => activate(null)}
          onKeyDown={(event) => onTabKey(event, () => activate(null))}
          // 固定在最左边：会话标签多到横向滚动时「浏览」也一直看得见
          className={cn(
            TAB_CLASS,
            "sticky left-0 z-10",
            active === null ? "" : "bg-surface",
            tabStateClass(active === null)
          )}
        >
          <Compass size={13} className="shrink-0" />
          {t("tabsBrowse")}
        </div>
        {tabs.map((tab) => (
          <SessionTabButton
            key={tab.key}
            tab={tab}
            selected={tab.key === active}
            onSelect={() => activate(tab.key)}
            onClose={() => close(tab.key)}
            onMenu={(event) => {
              event.preventDefault();
              setMenu({ key: tab.key, x: event.clientX, y: event.clientY });
            }}
          />
        ))}
      </div>
      {menu && <TabMenu menu={menu} onDone={closeMenu} />}
    </div>
  );
}
