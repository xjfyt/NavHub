import type { IconView, Tweaks } from "../types";
import type { LaunchItem } from "./launchpad";

export type Tile = LaunchItem & { children?: LaunchItem[] };

export function launchFolder(
  id: string,
  name: string,
  children: LaunchItem[],
): Tile {
  const first = children[0];
  return {
    ...first,
    icon: { ...first.icon, id, name, isFolder: true, url: null },
    path: "启动器",
    children,
  };
}

export const flatten = (tiles: Tile[]) =>
  tiles.flatMap((t) => t.children ?? [t]);

// Resolve preferences against live, authorized sites. An override never carries
// a URL. A new desktop folder can still be picked up after personal edits.
export function layout(links: LaunchItem[], icons: IconView[], prefs: Tweaks) {
  const parents = new Map<string, { id: string; name: string }>();
  const detached = new Set(
    Array.isArray(prefs.launchpadDetached) ? prefs.launchpadDetached : [],
  );
  const custom = Array.isArray(prefs.launchpadFolders)
    ? prefs.launchpadFolders
    : [];
  for (const entry of custom) {
    if (
      typeof entry?.name !== "string" ||
      !entry.name.trim() ||
      typeof entry.id !== "string" ||
      !entry.id.startsWith("pad:") ||
      !Array.isArray(entry.members)
    )
      continue;
    for (const id of entry.members) parents.set(id, entry);
  }
  for (const item of icons) {
    if (!item.isFolder || detached.has(item.id)) continue;
    for (const child of item.folderItems ?? []) {
      if (!parents.has(child.id))
        parents.set(child.id, { id: "desktop:" + item.id, name: item.name });
    }
  }
  const result: Tile[] = [];
  const members = new Map<string, LaunchItem[]>();
  for (const link of links) {
    const owner = parents.get(link.icon.id);
    if (!owner) {
      result.push(link);
      continue;
    }
    const list = members.get(owner.id);
    if (list) list.push(link);
    else {
      const children = [link];
      members.set(owner.id, children);
      result.push(launchFolder(owner.id, owner.name, children));
    }
  }
  return result;
}

export function folderPrefs(
  tiles: Tile[],
  prefs: Tweaks,
  changed: Tile[],
): Partial<Tweaks> {
  const detached = new Set(
    Array.isArray(prefs.launchpadDetached) ? prefs.launchpadDetached : [],
  );
  for (const tile of changed) {
    if (tile.children && tile.icon.id.startsWith("desktop:"))
      detached.add(tile.icon.id.slice(8));
  }
  return {
    launchpadOrder: flatten(tiles).map((t) => t.icon.id),
    launchpadDetached: [...detached],
    launchpadFolders: tiles.flatMap((t) => {
      if (
        !t.children ||
        (t.icon.id.startsWith("desktop:") && !detached.has(t.icon.id.slice(8)))
      )
        return [];
      return [
        {
          id: t.icon.id.replace(/^desktop:/, "pad:desktop:"),
          name: t.icon.name,
          members: t.children.map((i) => i.icon.id),
        },
      ];
    }),
  };
}

export function groupTiles(
  tiles: Tile[],
  from: number,
  to: number,
  id: string,
) {
  const source = tiles[from],
    target = tiles[to];
  if (!source || !target || source === target) return tiles;
  const merged = launchFolder(
    target.children ? target.icon.id : id,
    target.children
      ? target.icon.name
      : source.children
        ? source.icon.name
        : "新文件夹",
    flatten([target, source]),
  );
  return tiles.flatMap((t) =>
    t === source ? [] : [t === target ? merged : t],
  );
}

export function ungroup(tiles: Tile[], target: Tile, child?: LaunchItem) {
  const children = target.children;
  if (!children) return tiles;
  const rest = children.filter((t) => t !== child);
  const replacement =
    child && rest.length ? [{ ...target, children: rest }, child] : children;
  return tiles.flatMap((t) => (t === target ? replacement : [t]));
}
