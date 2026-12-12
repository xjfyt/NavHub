import type { GroupView, Tweaks, Workspace } from "../types";
import { applyOrder, type LayoutOrder } from "./layoutUpdate";

export type Scene = {
  name: string;
  groupIds: string[];
  style: Tweaks;
  layouts: Record<string, LayoutOrder>;
};

export const sceneKey = () =>
  "scene/" + crypto.getRandomValues(new Uint32Array(4)).join("-");

function isScene(key: string, value: unknown): value is Scene {
  const v = value as Scene | undefined;
  return (
    key.startsWith("scene/") &&
    typeof v?.name === "string" &&
    Array.isArray(v.groupIds) &&
    v.groupIds.every((id) => typeof id === "string") &&
    !!v.style &&
    typeof v.style === "object" &&
    !!v.layouts &&
    typeof v.layouts === "object"
  );
}

export function scenes(t: Tweaks) {
  return Object.entries(t)
    .flatMap(([key, value]) =>
      isScene(key, value) ? [{ key, scene: value }] : [],
    )
    .sort((a, b) => a.scene.name.localeCompare(b.scene.name));
}

export function selectedScene(t: Tweaks) {
  const key = t.activeScene;
  if (typeof key !== "string") return;
  const scene = t[key];
  if (isScene(key, scene)) return { key, scene };
}

const localKeys = new Set([
  "mode",
  "theme",
  "backgroundMode",
  "sidebar",
  "sidebarPos",
  "sidebarWidth",
  "sidebarGap",
  "iconAreaWidth",
  "iconSize",
  "hideIconName",
  "hideAddIcon",
  "addBtnPositions",
  "dockEnabled",
  "dockIds",
  "launchpadOrder",
  "launchpadFolders",
  "launchpadDetached",
  "searchWidth",
  "searchOpacity",
]);
const scoped = (key: string) =>
  localKeys.has(key) || key.startsWith("wallpaper");

export function sceneStyle(t: Tweaks): Tweaks {
  return Object.fromEntries(Object.entries(t).filter(([key]) => scoped(key)));
}

export function patchScene(t: Tweaks, patch: Tweaks): Tweaks {
  const active = selectedScene(t);
  if (!active) return { ...t, ...patch };
  const local = sceneStyle(patch);
  if (!Object.keys(local).length) return { ...t, ...patch };
  const global = Object.fromEntries(
    Object.entries(patch).filter(([key]) => !scoped(key)),
  );
  return {
    ...t,
    ...global,
    [active.key]: {
      ...active.scene,
      style: { ...active.scene.style, ...local },
    },
  };
}

// Scene projections never mutate the canonical workspace. A removed group
// cannot be brought back through a saved layout or a share file.
export function projectScene(ws: Workspace): Workspace {
  const raw = ws.preferences.tweaks;
  const active = selectedScene(raw);
  if (!active) return ws;
  const { scene } = active;
  const byId = new Map(ws.groups.map((g) => [g.id, g]));
  const groups = [...new Set(scene.groupIds)].flatMap(
    (id) => byId.get(id) || [],
  );
  const ids = new Set(groups.map((g) => g.id));
  const tweaks: Tweaks = Object.fromEntries(
    Object.entries(raw).filter(([key]) => !scoped(key)),
  );
  Object.assign(tweaks, sceneStyle(scene.style));
  let out = {
    ...ws,
    groups,
    icons: ws.icons.filter((i) => ids.has(i.groupId)),
    widgets: ws.widgets.filter((w) => ids.has(w.groupId)),
    preferences: { ...ws.preferences, tweaks },
  };
  for (const id of ids) {
    const items = scene.layouts[id];
    if (
      Array.isArray(items) &&
      items.every((item) => typeof item?.id === "string")
    ) {
      out = applyOrder(out, id, items);
    }
  }
  return out;
}

export function captureLayout(ws: Workspace, id: string): LayoutOrder {
  return [...ws.icons, ...ws.widgets]
    .filter((i) => i.groupId === id)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((i) => ({
      id: i.id,
      type: "isFolder" in i ? "icon" : "widget",
      x: i.gridX ?? null,
      y: i.gridY ?? null,
    }));
}

export function tweakDelta(before: Tweaks, next: Tweaks) {
  const tweakDelta: Tweaks = {};
  const removeTweaks: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (before[key] === next[key]) continue;
    if (next[key] === undefined) removeTweaks.push(key);
    else tweakDelta[key] = next[key];
  }
  return { tweakDelta, removeTweaks };
}

export const templates = [
  {
    name: "晨光 · 日常",
    theme: "dawn",
    mode: "light",
    iconSize: "md",
    iconAreaWidth: 1080,
    sidebar: "pinned",
    dockEnabled: true,
  },
  {
    name: "深海 · 专注",
    theme: "ocean",
    mode: "dark",
    iconSize: "lg",
    iconAreaWidth: 920,
    sidebar: "autohide",
    dockEnabled: false,
  },
  {
    name: "薄雾 · 效率",
    theme: "mist",
    mode: "light",
    iconSize: "sm",
    iconAreaWidth: 0,
    sidebar: "pinned",
    dockEnabled: true,
  },
  {
    name: "星夜 · 影院",
    theme: "night",
    mode: "dark",
    iconSize: "lg",
    iconAreaWidth: 1200,
    sidebar: "autohide",
    dockEnabled: true,
  },
];

// Only portable presentation values cross accounts. No names, IDs,
// URLs, visit history, service settings or arbitrary CSS in either direction.
const options: Record<string, string[]> = {
  theme: ["dawn", "ocean", "mist", "night", "daylight", "cloud", "sand"],
  mode: ["auto", "light", "dark"],
  sidebar: ["pinned", "autohide", "hidden"],
  sidebarPos: ["left", "right"],
  iconSize: ["auto", "lg", "md", "sm"],
};
const ranges: Record<string, number[]> = {
  sidebarWidth: [48, 84],
  sidebarGap: [2, 18],
  iconAreaWidth: [0, 2400],
  searchWidth: [360, 820],
  searchOpacity: [0.1, 1],
};
export function portableStyle(t: Tweaks): Tweaks {
  const out: Tweaks = { backgroundMode: "theme", wallpaperShuffle: false };
  for (const [key, choices] of Object.entries(options)) {
    const v = t[key];
    if (typeof v === "string" && choices.includes(v)) out[key] = v;
  }
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const v = t[key];
    if (typeof v === "number" && Number.isFinite(v) && min <= v && v <= max)
      out[key] = v;
  }
  for (const key of ["hideIconName", "hideAddIcon", "dockEnabled"]) {
    if (typeof t[key] === "boolean") out[key] = t[key];
  }
  return out;
}

type Slot = { source: number; x: number | null; y: number | null };
export type Recipe = { style: Tweaks; slots: Slot[][] };
export const MAX_RECIPE = 128 * 1024;
export function exportRecipe(ws: Workspace, canonical: Workspace = ws) {
  // Drag sorting usually produces null coordinates. Preserve the permutation
  // relative to the default desktop without exporting any item identifiers.
  const slots = ws.groups.map((g) => {
    const rank = new Map(
      captureLayout(canonical, g.id).map((item, index) => [item.id, index]),
    );
    return captureLayout(ws, g.id).map(({ id, x, y }, i) => ({
      source: rank.get(id) ?? i,
      x,
      y,
    }));
  });
  return JSON.stringify({
    format: "navhub-layout",
    version: 1,
    style: portableStyle(ws.preferences.tweaks),
    slots,
  });
}
export function parseRecipe(text: string): Recipe {
  const bad = new Error("请选择有效的 NavHub 布局文件（v1，最大 128 KB）");
  if (text.length > MAX_RECIPE) throw bad;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw bad;
  }
  const coordinate = (n: unknown) =>
    n === null ||
    (typeof n === "number" && Number.isInteger(n) && n >= 0 && n < 1024);
  if (
    data?.format !== "navhub-layout" ||
    data.version !== 1 ||
    !data.style ||
    typeof data.style !== "object" ||
    Array.isArray(data.style) ||
    !Array.isArray(data.slots)
  )
    throw bad;
  return {
    style: portableStyle(data.style),
    slots: data.slots.map((row: Slot[]) => {
      if (!Array.isArray(row)) throw bad;
      const used = new Set<number>();
      return row.map((slot, i) => {
        const source = slot?.source ?? i;
        if (
          !coordinate(slot?.x) ||
          !coordinate(slot?.y) ||
          !Number.isInteger(source) ||
          source < 0 ||
          source >= row.length ||
          used.has(source)
        )
          throw bad;
        used.add(source);
        return { source, x: slot.x, y: slot.y };
      });
    }),
  };
}
export function buildLayouts(
  ws: Workspace,
  groups: GroupView[],
  recipe?: Recipe,
): Scene["layouts"] {
  return Object.fromEntries(
    groups.map(({ id }, index) => {
      const slots = recipe?.slots[index];
      const items = captureLayout(ws, id);
      if (!slots) return [id, items];
      const matched = slots.flatMap(({ source, x, y }) =>
        items[source] ? [{ ...items[source], x, y }] : [],
      );
      return [id, [...matched, ...items.slice(slots.length)]];
    }),
  );
}
