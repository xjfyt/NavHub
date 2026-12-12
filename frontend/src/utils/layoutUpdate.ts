import type { FolderItemView, IconView, WidgetView, Workspace } from "../types";

export interface LayoutDrop {
  id: string;
  kind: "icon" | "widget" | "folder-item" | "dissolve";
  sourceGroupId: string;
  sourceFolderId?: string;
  targetGroupId: string;
  targetId?: string;
  index?: number;
}

export interface LayoutResult {
  groupIds: string[];
  icons: IconView[];
  widgets: WidgetView[];
  undoId: string | null;
}

export type LayoutOrder = {
  id: string;
  type: "icon" | "widget";
  x: number | null;
  y: number | null;
}[];

export function applyOrder(
  ws: Workspace,
  groupId: string,
  items: LayoutOrder,
): Workspace {
  const positions = new Map(
    items.map((item, sortOrder) => [
      item.id,
      { sortOrder, gridX: item.x, gridY: item.y },
    ]),
  );
  function update<T extends IconView | WidgetView>(item: T): T {
    const pos = positions.get(item.id);
    if (
      item.groupId !== groupId ||
      !pos ||
      (item.sortOrder === pos.sortOrder &&
        item.gridX === pos.gridX &&
        item.gridY === pos.gridY)
    )
      return item;
    return { ...item, ...pos };
  }
  return {
    ...ws,
    icons: ws.icons.map(update),
    widgets: ws.widgets.map(update),
  };
}

export function childAsIcon(child: FolderItemView, groupId: string): IconView {
  return {
    ...child,
    groupId,
    isFolder: false,
    folderItems: [],
    readOnly: false,
    gridX: null,
    gridY: null,
    size: child.size ?? "sq",
    iframePreview: child.iframePreview ?? false,
    fontSize: child.fontSize ?? "md",
    textAlign: child.textAlign ?? "center",
    sub: child.sub ?? null,
    title: child.title ?? null,
    cta: child.cta ?? null,
  };
}

// A long hover can open a folder before any changes go to the server.
export function previewFolderFor(target: IconView): IconView {
  if (target.isFolder) return target;
  return {
    ...target,
    name: "新建文件夹",
    size: "sq",
    isFolder: true,
    url: null,
    imageUrl: null,
    letter: null,
    sub: null,
    title: null,
    cta: null,
    iframePreview: false,
    folderItems: [{ ...target, id: "pending-" + target.id, sortOrder: 0 }],
  };
}

function insert<T>(items: T[], extra: T[], index = items.length) {
  const next = items.slice();
  next.splice(Math.max(0, index), 0, ...extra);
  return next;
}

// Local projection only. The transaction response owns the final IDs and metadata.
export function projectDrop(ws: Workspace, drop: LayoutDrop): Workspace {
  const {
    id,
    kind,
    sourceGroupId,
    sourceFolderId,
    targetGroupId,
    targetId,
    index,
  } = drop;
  const origin = ws.icons.find(
    (i) => i.id === sourceFolderId && i.groupId === sourceGroupId,
  );
  const child = origin?.folderItems.find((i) => i.id === id);
  const icon =
    kind === "folder-item"
      ? child && childAsIcon(child, sourceGroupId)
      : ws.icons.find((i) => i.id === id && i.groupId === sourceGroupId);
  const widget =
    kind === "widget" &&
    ws.widgets.find((w) => w.id === id && w.groupId === sourceGroupId);
  const target = ws.icons.find(
    (i) => i.groupId === targetGroupId && i.id === targetId,
  );
  if (
    (!icon && !widget) ||
    (targetId &&
      (!target || !icon || targetId === id || targetId === sourceFolderId))
  )
    return ws;
  let icons = ws.icons.filter((i) => i.id !== icon?.id);
  let widgets = ws.widgets.filter((w) => !widget || w.id !== widget.id);
  if (child && origin) {
    const rest = origin.folderItems.filter((i) => i.id !== id);
    icons = icons.flatMap((i) =>
      i !== origin
        ? [i]
        : !rest.length
          ? []
          : [
              rest.length === 1
                ? {
                    ...childAsIcon(rest[0], origin.groupId),
                    id: origin.id,
                    sortOrder: origin.sortOrder,
                  }
                : {
                    ...origin,
                    folderItems: rest.map((c, sortOrder) => ({
                      ...c,
                      sortOrder,
                    })),
                  },
            ],
    );
  }
  const members = (i: IconView) => (i.isFolder ? i.folderItems : [i]);
  const grid = [...widgets.filter((w) => w.widget !== "search"), ...icons]
    .filter((i) => i.groupId === targetGroupId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (target && icon) {
    const folder = previewFolderFor(target);
    const contents = insert(folder.folderItems, members(icon), index);
    icons = icons.map((i) =>
      i !== target
        ? i
        : {
            ...folder,
            folderItems: contents.map((c, sortOrder) => ({ ...c, sortOrder })),
          },
    );
  } else if (icon || widget) {
    const targetIndex =
      kind === "dissolve" && icon
        ? grid.filter((i) => i.sortOrder < icon.sortOrder).length
        : (index ?? grid.length);
    const added = widget
      ? [{ ...widget, groupId: targetGroupId }]
      : kind === "dissolve"
        ? icon!.folderItems.map((c) => childAsIcon(c, targetGroupId))
        : [{ ...icon!, groupId: targetGroupId }];
    if (widget) widgets = widgets.concat(added as WidgetView[]);
    else icons = icons.concat(added as IconView[]);
    grid.splice(targetIndex, 0, ...added);
  }
  return applyOrder(
    { ...ws, icons, widgets },
    targetGroupId,
    grid.map((i) => ({
      id: i.id,
      type: "widget" in i ? "widget" : "icon",
      x: null,
      y: null,
    })),
  );
}

export function applyLayout(
  ws: Workspace,
  saved: LayoutResult,
  removed: Set<string>,
): Workspace {
  const groups = new Set(saved.groupIds);
  const visible = new Set(ws.groups.map((g) => g.id));
  return {
    ...ws,
    icons: ws.icons
      .filter((i) => !groups.has(i.groupId))
      .concat(
        saved.icons.filter((i) => visible.has(i.groupId) && !removed.has(i.id)),
      ),
    widgets: ws.widgets
      .filter((w) => !groups.has(w.groupId))
      .concat(saved.widgets.filter((w) => visible.has(w.groupId))),
  };
}
