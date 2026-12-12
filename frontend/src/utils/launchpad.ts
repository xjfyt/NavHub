import type { GroupView, IconView } from "../types";
import { safeHttpUrl } from "./iconSources";
import { childAsIcon } from "./layoutUpdate";

export interface LaunchItem {
  icon: IconView;
  path: string;
  search: string;
}

// A preference can only rearrange links in the current workspace, never restore
// links the viewer can no longer access. An item keeps its ID inside a folder.
export function launchItems(
  groups: GroupView[],
  icons: IconView[],
  order?: string[],
) {
  const byGroup = new Map(groups.map((g) => [g.id, g.name]));
  const entries = new Map<string, LaunchItem>();
  function add(icon: IconView, path: string) {
    if (!safeHttpUrl(icon.url) || entries.has(icon.id)) return;
    entries.set(icon.id, {
      icon,
      path,
      search: [icon.name, icon.title, icon.url, path].join(" ").toLowerCase(),
    });
  }
  for (const i of [...icons].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const group = byGroup.get(i.groupId);
    if (group === undefined) continue;
    if (!i.isFolder) add(i, group);
    else
      for (const child of [...(i.folderItems || [])].sort(
        (a, b) => a.sortOrder - b.sortOrder,
      ))
        add(childAsIcon(child, i.groupId), group + " / " + i.name);
  }

  const groupIndex = new Map(groups.map((g, i) => [g.id, i]));
  const rank = new Map<string, number>();
  if (Array.isArray(order))
    for (const id of order) if (!rank.has(id)) rank.set(id, rank.size);
  return [...entries.values()].sort(
    (a, b) =>
      (rank.get(a.icon.id) ?? rank.size) - (rank.get(b.icon.id) ?? rank.size) ||
      (groupIndex.get(a.icon.groupId) ?? 0) -
        (groupIndex.get(b.icon.groupId) ?? 0),
  );
}

export function searchLaunchItems(items: LaunchItem[], query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return terms.length
    ? items.filter((i) => terms.every((term) => i.search.includes(term)))
    : items;
}

export function launchGrid(width: number, height: number) {
  const columns = Math.max(2, Math.min(7, Math.floor(width / 110)));
  const rows = Math.max(1, Math.min(5, Math.floor((height - 110) / 106)));
  return { columns, rows, size: columns * rows };
}

export function launchSlot(index: number, from: number, to: number) {
  if (index === from) return to;
  if (index > from && index <= to) return index - 1;
  if (index < from && index >= to) return index + 1;
  return index;
}

export function launchOrder(items: LaunchItem[], from: number, to: number) {
  const ids = items.map((i) => i.icon.id);
  if (!items[from] || !items[to]) return ids;
  ids.splice(to, 0, ...ids.splice(from, 1));
  return ids;
}

export function launchTarget(
  x: number,
  y: number,
  bounds: Pick<DOMRect, "left" | "top" | "width" | "height">,
  grid: ReturnType<typeof launchGrid>,
  page: number,
  count: number,
) {
  const col = Math.max(
    0,
    Math.min(
      grid.columns - 1,
      Math.floor(((x - bounds.left) / bounds.width) * grid.columns),
    ),
  );
  const row = Math.max(
    0,
    Math.min(
      grid.rows - 1,
      Math.floor(((y - bounds.top) / bounds.height) * grid.rows),
    ),
  );
  return Math.min(count - 1, page * grid.size + row * grid.columns + col);
}
