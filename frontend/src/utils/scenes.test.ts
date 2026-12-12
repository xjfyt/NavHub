import { describe, it, expect } from "vitest";
import { demoDesktop } from "../demo/desktop";
import {
  buildLayouts,
  captureLayout,
  exportRecipe,
  parseRecipe,
  patchScene,
  projectScene,
  sceneStyle,
  scenes,
  selectedScene,
  tweakDelta,
  MAX_RECIPE,
} from "./scenes";

describe("desktop scenes", () => {
  it("leaves legacy workspaces untouched and ignores invalid active IDs", () => {
    const ws = demoDesktop();
    expect(projectScene(ws)).toBe(ws);
    ws.preferences.tweaks.activeScene = "__proto__";
    ws.preferences.tweaks["scene/invalid"] = { name: "oops" };
    expect(projectScene(ws)).toBe(ws);
    expect(scenes(ws.preferences.tweaks)).toEqual([]);
  });
  it("isolates category and tile order, wallpaper and pins while retaining global settings", () => {
    const ws = demoDesktop();
    const t = ws.preferences.tweaks;
    t.dockIds = ["a"];
    t.searchEngine = "engine";
    const groups = [ws.groups[1], ws.groups[0]];
    const layouts = buildLayouts(ws, groups);
    layouts[groups[0].id].reverse();
    const name = "Private";
    const scene = {
      name,
      style: { theme: "night" },
      layouts,
      groupIds: [...groups.map((g) => g.id), "missing", groups[0].id],
    };
    t.activeScene = "scene/work";
    t["scene/work"] = scene;
    ws.preferences.tweaks = patchScene(t, {
      dockIds: ["b"],
      searchEngine: "global",
      launchpadOrder: ["b"],
      wallpaperUrl: "private",
    });
    const out = projectScene(ws);
    expect(out.groups).toEqual(groups);
    expect(out.icons.every((i) => groups.some((g) => i.groupId === g.id))).toBe(
      true,
    );
    expect(captureLayout(out, groups[0].id)).toEqual(layouts[groups[0].id]);
    expect(captureLayout(ws, groups[0].id)).not.toEqual(layouts[groups[0].id]);
    const recipe = parseRecipe(exportRecipe(out, ws));
    expect(buildLayouts(ws, groups, recipe)[groups[0].id]).toEqual(
      layouts[groups[0].id],
    );
    expect(out.preferences.tweaks).toMatchObject({
      dockIds: ["b"],
      searchEngine: "global",
      wallpaperUrl: "private",
    });
    expect(ws.preferences.tweaks).toMatchObject({
      dockIds: ["a"],
      searchEngine: "global",
      wallpaperUrl: t.wallpaperUrl,
    });
    expect(sceneStyle(out.preferences.tweaks)).not.toHaveProperty(
      "searchEngine",
    );
    ws.preferences.tweaks = patchScene(ws.preferences.tweaks, {
      activeScene: undefined,
    });
    expect(projectScene(ws)).toBe(ws);
    expect(selectedScene(ws.preferences.tweaks)).toBeUndefined();
  });
  it("shares anonymous grid slots and appearance only", () => {
    const ws = demoDesktop();
    ws.icons[0].gridX = 2;
    ws.icons[0].gridY = 3;
    Object.assign(ws.preferences.tweaks, {
      theme: "ocean",
      dockIds: ["secret"],
      monitorPlans: { secret: "domain" },
    });
    const text = exportRecipe(ws);
    for (const value of [
      "secret",
      ws.icons[0].name,
      ws.icons[0].id,
      ws.groups[0].name,
      "https:",
      "mp4",
    ])
      expect(text).not.toContain(value);
    const recipe = parseRecipe(text);
    expect(recipe.style.theme).toBe("ocean");
    expect(
      buildLayouts(ws, ws.groups, recipe)[ws.groups[0].id].find(
        (item) => item.id === ws.icons[0].id,
      ),
    ).toMatchObject({ x: 2, y: 3 });
  });
  it("does not import URLs, unbounded styles, corrupt slots or unsupported versions", () => {
    const unsafe = {
      format: "navhub-layout",
      version: 1,
      style: {
        theme: "unknown",
        wallpaperUrl: "https://bad",
        searchWidth: 1e7,
        activeScene: "oops",
        sidebarGap: 4,
      },
      slots: [],
    };
    expect(parseRecipe(JSON.stringify(unsafe)).style).toEqual({
      backgroundMode: "theme",
      wallpaperShuffle: false,
      sidebarGap: 4,
    });
    for (const bad of [
      "",
      " ".repeat(MAX_RECIPE + 1),
      JSON.stringify({ ...unsafe, version: 2 }),
      JSON.stringify({ ...unsafe, slots: [[{ x: -1, y: 0 }]] }),
    ])
      expect(() => parseRecipe(bad)).toThrow();
  });
  it("emits only changed top-level settings and explicit removals", () => {
    const before = { dockIds: ["a"], mode: "dark", wallpaperUrl: "a" };
    const after = patchScene(before, {
      mode: "light",
      wallpaperUrl: undefined,
    });
    expect(tweakDelta(before, after)).toEqual({
      tweakDelta: { mode: "light" },
      removeTweaks: ["wallpaperUrl"],
    });
  });
});
