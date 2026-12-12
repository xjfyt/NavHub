import type { CtxItem } from "./ContextMenu";
import { confirmDialog } from "./Dialogs";
import type { GroupView, IconView, WidgetView, Tweaks } from "../types";
import { isNavHubClient } from "../utils/nativeClient";
import { safeHttpUrl } from "../utils/iconSources";
import {
  WIDGET_REGISTRY,
  WIDGET_SIZE_DIMENSIONS,
  WIDGET_SIZE_LABEL,
  WIDGET_SIZE_ORDER,
  snapWidgetSize,
  type WidgetSizeId,
} from "../widgets";

/**
 * Everything the four context-menu builders need from Shell. Aggregating these
 * into a single typed bag means callers don't need a 20-argument function and
 * lets the menu logic live in its own file without React hooks gymnastics.
 */
export interface ShellMenuCtx {
  isGuest: boolean;
  servicesAllowed: boolean;
  tools: (mode: "batch" | "starter" | "history", id?: string) => void;
  pinned: string[];
  dockEnabled: boolean;
  showCommands: () => void;
  showServices: (source?: IconView) => void;
  showLaunchpad: () => void;
  pin: (id: string) => void;
  recordVisit: (id: string) => void;
  activeGroup: string;
  groups: GroupView[];
  sidebarMode: "pinned" | "autohide" | "hidden";

  canEditGroup: (id: string) => boolean;
  openCtx: (x: number, y: number, items: CtxItem[]) => void;
  openIcon: (ic: IconView) => void;
  randomWallpaper: () => void;

  setAddIconOpen: (v: boolean | IconView) => void;
  setCatalogOpen: (v: boolean) => void;
  setTweaksOpen: (v: boolean) => void;
  setIconSearchOpen: (v: boolean) => void;
  setEditingWidgetId: (id: string | null) => void;
  setAddCatOpen: (v: boolean | GroupView) => void;

  dropItem: (drop: import("../utils/layoutUpdate").LayoutDrop) => void;
  updateIcon: (id: string, patch: Partial<IconView>) => void;
  deleteIcon: (id: string) => void;
  updateWidget: (id: string, patch: Partial<WidgetView>) => void;
  deleteWidget: (id: string) => void;
  updateGroup: (id: string, patch: Partial<GroupView>) => void;
  deleteGroup: (id: string) => void;
  updateTweaks: (t: Partial<Tweaks>) => void;
}

const widgetSizeToConfig = (sz: WidgetSizeId) => WIDGET_SIZE_DIMENSIONS[sz];
const widgetConfigToSize = (
  span?: number | null,
  row?: number | null,
): WidgetSizeId => snapWidgetSize(span, row);
const WIDGET_SIZE_OPTIONS = WIDGET_SIZE_ORDER.map((id) => ({
  id,
  label: WIDGET_SIZE_LABEL[id],
}));

/** Right-click on empty workspace area. */
export function buildBlankCtx(
  ctx: ShellMenuCtx,
  e: Pick<MouseEvent, "clientX" | "clientY">,
) {
  const x = e.clientX;
  const y = e.clientY;
  const launchpad = {
    icon: "grid-3x3",
    label: "启动器",
    shortcut: "Alt+L",
    onClick: ctx.showLaunchpad,
  };
  if (ctx.isGuest) {
    ctx.openCtx(x, y, [
      launchpad,
      {
        icon: "settings",
        label: "偏好设置",
        onClick: () => ctx.setTweaksOpen(true),
      },
      ...(import.meta.env.MODE === "demo"
        ? [
            {
              icon: "activity",
              label: "服务中心",
              onClick: () => ctx.showServices(),
            },
            {
              icon: "grid",
              label: "浏览小组件",
              onClick: () => ctx.setCatalogOpen(true),
            },
          ]
        : []),
      {
        icon: "sparkle",
        label: import.meta.env.MODE === "demo" ? "切换动态壁纸" : "随机壁纸",
        onClick: ctx.randomWallpaper,
      },
      {
        icon: "search",
        label: "搜索图标",
        shortcut: "⌘+F",
        onClick: () => ctx.setIconSearchOpen(true),
      },
    ]);
    return;
  }
  const editable = ctx.canEditGroup(ctx.activeGroup);
  const items: CtxItem[] = [];
  if (editable) {
    items.push({
      icon: "plus",
      label: "添加图标",
      onClick: () => ctx.setAddIconOpen(true),
    });
    items.push({
      icon: "grid",
      label: "添加小组件...",
      onClick: () => ctx.setCatalogOpen(true),
    });
  }
  if (editable)
    items.push({
      icon: "check-square",
      label: "批量整理",
      onClick: () => ctx.tools("batch"),
    });
  items.push(
    {
      icon: "grid-3x3",
      label: "精选导航",
      onClick: () => ctx.tools("starter"),
    },
    { icon: "clock", label: "整理记录", onClick: () => ctx.tools("history") },
    { divider: true },
  );
  items.push({
    icon: "sparkle",
    label: "随机壁纸",
    onClick: ctx.randomWallpaper,
  });
  items.push({
    icon: editable ? "edit" : "settings",
    label: editable ? "编辑主页" : "偏好设置",
    onClick: () => ctx.setTweaksOpen(true),
  });
  items.push({ divider: true });
  items.push(launchpad, {
    icon: "search",
    label: "全局搜索",
    shortcut: "Alt + K",
    onClick: ctx.showCommands,
  });
  if (ctx.servicesAllowed)
    items.push({
      icon: "activity",
      label: "服务中心",
      onClick: () => ctx.showServices(),
    });
  items.push({
    icon: "search",
    label: "搜索图标",
    shortcut: "⌘+F",
    onClick: () => ctx.setIconSearchOpen(true),
  });
  ctx.openCtx(x, y, items);
}

function pinAction(ctx: ShellMenuCtx, ic: IconView): CtxItem {
  return {
    icon: "grid",
    label: ctx.pinned.includes(ic.id)
      ? "从快捷栏移除"
      : ctx.dockEnabled
        ? "固定到快捷栏"
        : "开启快捷栏并固定",
    onClick: () => ctx.pin(ic.id),
  };
}

/** Right-click on a tile (icon or widget). */
export function buildTileCtx(
  ctx: ShellMenuCtx,
  e: React.MouseEvent,
  item: IconView | WidgetView,
) {
  const x = e.clientX;
  const y = e.clientY;
  if (ctx.isGuest) {
    if (!("widget" in item)) {
      ctx.openCtx(x, y, [
        {
          icon: "external",
          label: "打开",
          onClick: () => ctx.openIcon(item),
        },
        ...(!item.isFolder && safeHttpUrl(item.url)
          ? [pinAction(ctx, item)]
          : []),
      ]);
    }
    return;
  }
  const editable = ctx.canEditGroup(item.groupId);
  if ("widget" in item) {
    const w = item as WidgetView;
    const items: CtxItem[] = [];
    if (editable) {
      if (WIDGET_REGISTRY[w.widget]?.editable) {
        items.push({
          icon: "settings",
          label: "编辑",
          onClick: () => ctx.setEditingWidgetId(w.id),
        });
        items.push({ divider: true });
      }
      items.push({
        kind: "size",
        current: widgetConfigToSize(w.wSpan, w.wRow),
        sizes: WIDGET_SIZE_OPTIONS,
        onPick: (sz) =>
          void ctx.updateWidget(w.id, widgetSizeToConfig(sz as WidgetSizeId)),
      });
      items.push({ divider: true });
      items.push({
        icon: "trash",
        label: "删除组件",
        danger: true,
        onClick: () => void ctx.deleteWidget(w.id),
      });
    }
    if (items.length > 0) ctx.openCtx(x, y, items);
    return;
  }
  const ic = item as IconView;
  const batch = {
    icon: "check-square",
    label: "批量整理",
    onClick: () => ctx.tools("batch", ic.id),
  };
  if (ic.isFolder) {
    if (!editable) return;
    ctx.openCtx(x, y, [
      batch,
      {
        icon: "external",
        label: "打开全部 (" + ic.folderItems.length + ")",
        onClick: () => {
          for (const child of ic.folderItems) {
            const url = safeHttpUrl(child.url);
            if (url) {
              ctx.recordVisit(child.id);
              window.open(url, "_blank", "noopener,noreferrer");
            }
          }
        },
      },
      { divider: true },
      {
        icon: "square",
        label: "小",
        onClick: () => void ctx.updateIcon(ic.id, { size: "sq" }),
      },
      {
        icon: "grid",
        label: "四宫格",
        onClick: () => void ctx.updateIcon(ic.id, { size: "lg-4" }),
      },
      {
        icon: "grid-3x3",
        label: "九宫格",
        onClick: () => void ctx.updateIcon(ic.id, { size: "lg-9" }),
      },
      { divider: true },
      {
        icon: "grid",
        label: "解散并保留图标",
        onClick: () =>
          ctx.dropItem({
            kind: "dissolve",
            id: ic.id,
            sourceGroupId: ic.groupId,
            targetGroupId: ic.groupId,
          }),
      },
      {
        icon: "trash",
        label: "删除",
        danger: true,
        onClick: async () => {
          if (
            await confirmDialog(
              `删除文件夹「${ic.name}」和其中的 ${ic.folderItems.length} 个图标？`,
              undefined,
              {
                danger: true,
              },
            )
          )
            void ctx.deleteIcon(ic.id);
        },
      },
    ]);
    return;
  }
  const items: CtxItem[] = [];
  if (!isNavHubClient())
    items.push({
      icon: "arrow-right",
      label: "当前页面打开",
      onClick: () => {
        const safe = safeHttpUrl(ic.url);
        if (safe) {
          ctx.recordVisit(ic.id);
          window.location.href = safe;
        }
      },
    });
  items.push({
    icon: "external",
    label: isNavHubClient() ? "打开网页" : "新标签页打开",
    onClick: () => ctx.openIcon(ic),
  });
  if (safeHttpUrl(ic.url)) items.push(pinAction(ctx, ic));
  if (ctx.servicesAllowed && safeHttpUrl(ic.url))
    items.push({
      icon: "activity",
      label: "加入服务中心",
      onClick: () => ctx.showServices(ic),
    });
  if (editable) {
    items.push(batch);
    items.push({
      icon: "edit",
      label: "编辑图标",
      onClick: () => ctx.setAddIconOpen(ic),
    });
    items.push({
      icon: "trash",
      label: "删除图标",
      danger: true,
      onClick: async () => {
        if (
          await confirmDialog(`删除"${ic.name}"?`, undefined, { danger: true })
        )
          void ctx.deleteIcon(ic.id);
      },
    });
  }
  if (items.length > 0) ctx.openCtx(x, y, items);
}

/** Right-click on a group entry in the sidebar. */
export function buildGroupCtx(
  ctx: ShellMenuCtx,
  e: React.MouseEvent,
  groupId: string,
) {
  if (ctx.isGuest) return;
  const g = ctx.groups.find((x) => x.id === groupId);
  if (!g) return;
  const editable = ctx.canEditGroup(groupId);
  const items: CtxItem[] = [];
  if (editable) {
    items.push({
      icon: "edit",
      label: "编辑分组",
      onClick: () => ctx.setAddCatOpen(g),
    });
    items.push({ divider: true });
    items.push({
      icon: "trash",
      label: "删除分组",
      danger: true,
      onClick: async () => {
        if (
          await confirmDialog(`删除"${g.name}"及其所有图标/组件?`, undefined, {
            danger: true,
          })
        )
          void ctx.deleteGroup(groupId);
      },
    });
  }
  if (items.length > 0) ctx.openCtx(e.clientX, e.clientY, items);
}

/** Right-click on the sidebar empty area. */
export function buildSideCtx(
  ctx: ShellMenuCtx,
  e: Pick<MouseEvent, "clientX" | "clientY">,
) {
  const items: CtxItem[] = [];
  if (!ctx.isGuest) {
    items.push({
      icon: "plus",
      label: "新建分组",
      onClick: () => ctx.setAddCatOpen(true),
    });
    items.push({ divider: true });
  }
  items.push({
    icon: ctx.sidebarMode === "pinned" ? "check" : "blank",
    label: "长期驻留",
    onClick: () => void ctx.updateTweaks({ sidebar: "pinned" }),
  });
  items.push({
    icon: ctx.sidebarMode === "autohide" ? "check" : "blank",
    label: "自动隐藏",
    onClick: () => void ctx.updateTweaks({ sidebar: "autohide" }),
  });
  items.push({
    icon: ctx.sidebarMode === "hidden" ? "check" : "blank",
    label: "一直隐藏",
    onClick: () => void ctx.updateTweaks({ sidebar: "hidden" }),
  });
  ctx.openCtx(e.clientX, e.clientY, items);
}
