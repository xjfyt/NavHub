import { describe, expect, it } from "vitest";
import type { IconView, Workspace } from "../types";
import {
  applyLayout,
  applyOrder,
  childAsIcon,
  projectDrop,
} from "./layoutUpdate";

function icon(id: string, sortOrder = 0, group = "desktop"): IconView {
  return childAsIcon(
    {
      id,
      name: id,
      url: "https://example.org/" + id,
      letter: id,
      color: 1,
      imageUrl: null,
      imageStyle: "plain",
      imageRadius: "rounded",
      sortOrder,
    },
    group,
  );
}
function fixture(): Workspace {
  return {
    groups: [{ id: "desktop" }, { id: "work" }] as Workspace["groups"],
    icons: [
      icon("a"),
      {
        ...icon("b", 2),
        size: "pill-size",
        sub: "hello",
        fontSize: "lg",
        textAlign: "left",
      },
      icon("c", 0, "work"),
    ],
    widgets: [
      {
        id: "w",
        groupId: "desktop",
        widget: "clock",
        wSpan: 2,
        wRow: 2,
        config: {},
        sortOrder: 1,
        gridX: null,
        gridY: null,
        readOnly: false,
      },
    ],
    preferences: {
      tweaks: {},
      customEngines: [],
      pushedGroupWallpapers: {},
      sidebarOrder: [],
    },
    iframeWhitelist: [],
    guest: false,
  };
}
const merge = {
  kind: "icon" as const,
  id: "a",
  targetId: "b",
  sourceGroupId: "desktop",
  targetGroupId: "desktop",
};
const find = (ws: Workspace, id: string) => ws.icons.find((i) => i.id === id)!;
describe("optimistic layout", () => {
  it("honors a first-slot drop inside a new folder", () => {
    const next = projectDrop(fixture(), { ...merge, index: 0 });
    expect(find(next, "b").folderItems.map((i) => i.name)).toEqual(["a", "b"]);
  });
  it("preserves widget order, promotes the target and does not mutate the input", () => {
    const ws = fixture();
    const next = projectDrop(ws, merge);
    expect(find(next, "b")).toMatchObject({
      isFolder: true,
      size: "sq",
      url: null,
      sortOrder: 1,
    });
    expect(find(next, "b").folderItems.map((i) => i.name)).toEqual(["b", "a"]);
    expect(next.widgets[0].sortOrder).toBe(0);
    expect(find(ws, "b").size).toBe("pill-size");
    expect(find(next, "c")).toBe(find(ws, "c"));
  });
  it("restores the final member's identity on the grid and preserves its original style", () => {
    const ws = projectDrop(fixture(), merge);
    const next = projectDrop(ws, {
      kind: "folder-item",
      id: "a",
      sourceFolderId: "b",
      sourceGroupId: "desktop",
      targetGroupId: "work",
      index: 0,
    });
    expect(find(next, "b")).toMatchObject({
      isFolder: false,
      size: "pill-size",
      fontSize: "lg",
      sub: "hello",
      textAlign: "left",
      sortOrder: 1,
    });
    expect(find(next, "a")).toMatchObject({ groupId: "work", sortOrder: 0 });
    expect(find(next, "c").sortOrder).toBe(1);
  });
  it("flattens two folders in order and dissolves in the same slot", () => {
    const ws = projectDrop(fixture(), merge);
    const folder = find(ws, "c");
    folder.isFolder = true;
    folder.folderItems = [icon("d"), icon("e", 1)];
    const next = projectDrop(ws, {
      ...merge,
      id: "b",
      targetId: "c",
      targetGroupId: "work",
    });
    expect(find(next, "c").folderItems.map((i) => i.name)).toEqual([
      "d",
      "e",
      "b",
      "a",
    ]);
    const open = projectDrop(next, {
      id: "c",
      kind: "dissolve",
      sourceGroupId: "work",
      targetGroupId: "work",
    });
    expect(open.icons.map((i) => [i.name, i.sortOrder, i.isFolder])).toEqual([
      ["d", 0, false],
      ["e", 1, false],
      ["b", 2, false],
      ["a", 3, false],
    ]);
  });
  it("rebases a move over a server response without resurrecting deleted icons", () => {
    const ws = fixture();
    const confirmed = applyLayout(
      ws,
      {
        groupIds: ["desktop"],
        icons: [icon("a"), icon("b", 1), icon("z", 0, "missing")],
        widgets: [],
        undoId: null,
      },
      new Set(["b"]),
    );
    const next = projectDrop(confirmed, {
      kind: "icon",
      id: "a",
      sourceGroupId: "desktop",
      targetGroupId: "work",
      index: 1,
    });
    expect(next.icons.map((i) => i.id)).toEqual(["c", "a"]);
    expect(next.widgets).toHaveLength(0);
    expect(projectDrop(next, merge)).toBe(next);
  });
  it("does not replace items untouched by a mixed reorder", () => {
    const ws = fixture();
    const next = applyOrder(ws, "desktop", [
      { id: "w", type: "widget", x: null, y: null },
      { id: "a", type: "icon", x: null, y: null },
    ]);
    expect(next.widgets[0].sortOrder).toBe(0);
    expect(next.icons[0].sortOrder).toBe(1);
    expect(next.icons[1]).toBe(ws.icons[1]);
    expect(next.icons[2]).toBe(ws.icons[2]);
  });
});
