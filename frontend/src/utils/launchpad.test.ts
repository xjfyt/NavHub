import {
  layout,
  flatten,
  folderPrefs,
  groupTiles,
  ungroup,
} from "./launchFolders";
import { describe, expect, it } from "vitest";
import type { GroupView, IconView, Tweaks } from "../types";
import {
  launchGrid,
  launchItems,
  launchOrder,
  launchSlot,
  launchTarget,
  searchLaunchItems,
} from "./launchpad";

const groups = [
  { id: "a", name: "开发资源", readOnly: true },
  { id: "b", name: "常用工具", readOnly: false },
] as GroupView[];

function site(id: string, sortOrder = 0, groupId = "a") {
  return {
    id,
    name: id,
    groupId,
    sortOrder,
    url: "https://example.org/" + id,
  } as IconView;
}
const links = [
  site("local", 0, "b"),
  {
    ...site("folder", 1),
    name: "设计",
    isFolder: true,
    folderItems: [site("Sketch", 1), { ...site("Figma"), iframePreview: true }],
  },
  site("Code"),
  site("Rust", 2),
];
const ids = (items: ReturnType<typeof launchItems>) =>
  items.map((item) => item.icon.id);

describe("启动器", () => {
  it("按当前分类、图标及文件夹内部顺序展示，含只读分类，保留打开设置", () => {
    const before = structuredClone(links);
    const result = launchItems(groups, links);
    expect(ids(result)).toEqual(["Code", "Figma", "Sketch", "Rust", "local"]);
    expect(result[1]).toMatchObject({
      path: "开发资源 / 设计",
      icon: { iframePreview: true, groupId: "a" },
    });
    expect(links).toEqual(before);
  });

  it("不恢复失去访问权限的图标，忽略无效网址、重复或已删条目", () => {
    const source = [
      ...links,
      { ...site("invalid"), url: "javascript:alert(0)" },
      site("invisible", 0, "bad"),
      site("Code"),
    ];
    expect(
      ids(
        launchItems(groups, source, [
          "local",
          "invalid",
          "Rust",
          "local",
          "obsolete",
          "invisible",
        ]),
      ),
    ).toEqual(["local", "Rust", "Code", "Figma", "Sketch"]);
    expect(ids(launchItems(groups, source, []))).toEqual(
      ids(launchItems(groups, links)),
    );
  });

  it("按分类、文件夹、名称和网址搜索，忽略大小写和多余空格", () => {
    const items = launchItems(groups, links);
    expect(
      ids(searchLaunchItems(items, "  开发   设计 EXAMple.org   fiG  ")),
    ).toEqual(["Figma"]);
    expect(ids(searchLaunchItems(items, "设计"))).toEqual(["Figma", "Sketch"]);
    expect(searchLaunchItems(items, "  ")).toBe(items);
    expect(searchLaunchItems(items, "无结果")).toEqual([]);
  });

  it("视口限定行列和分页，超出末页时放到最后一个位置", () => {
    const grid = launchGrid(1458, 849);
    expect(grid).toEqual({ columns: 7, rows: 5, size: 35 });
    expect(launchGrid(490, 430)).toEqual({ columns: 4, rows: 3, size: 12 });
    const rect = { left: 50, top: 80, width: 700, height: 500 };
    expect(launchTarget(55, 85, rect, grid, 0, 40)).toBe(0);
    expect(launchTarget(299, 215, rect, grid, 0, 40)).toBe(9);
    expect(launchTarget(-1, 20, rect, grid, 1, 40)).toBe(35);
    expect(launchTarget(880, 600, rect, grid, 1, 40)).toBe(39);
  });

  it("在第 1 页和末页之间双向移动，所有动画让位与最终顺序一致", () => {
    const source = Array.from({ length: 40 }, (_, i) => site("s" + i, i));
    const items = launchItems(groups, source);
    const initial = ids(items);
    for (const [from, to] of [
      [0, 39],
      [37, 3],
      [0, 1],
      [35, 34],
      [6, 6],
    ]) {
      const result = launchOrder(items, from, to);
      expect(result[to]).toBe(initial[from]);
      expect(ids(launchItems(groups, source, result))).toEqual(result);
      initial.forEach((id, index) =>
        expect(result[launchSlot(index, from, to)]).toBe(id),
      );
    }
    expect(ids(items)).toEqual(initial);
  });
});

describe("启动器文件夹", () => {
  const linksFor = (prefs: Tweaks = {}) =>
    layout(launchItems(groups, links, prefs.launchpadOrder), links, prefs);
  it("默认跟随桌面文件夹，移出和解散只在个人布局生效", () => {
    const top = linksFor();
    expect(ids(top)).toEqual(["Code", "desktop:folder", "Rust", "local"]);
    const f = top[1];
    expect(ids(f.children!)).toEqual(["Figma", "Sketch"]);
    const moved = ungroup(top, f, f.children![0]);
    const prefs = folderPrefs(moved, {}, [f]);
    const restored = linksFor(prefs);
    expect(ids(restored)).toEqual([
      "Code",
      "pad:desktop:folder",
      "Figma",
      "Rust",
      "local",
    ]);
    expect(ids(restored[1].children!)).toEqual(["Sketch"]);
    const dissolved = folderPrefs(ungroup(restored, restored[1]), prefs, [
      restored[1],
    ]);
    expect(ids(linksFor(dissolved))).toEqual([
      "Code",
      "Sketch",
      "Figma",
      "Rust",
      "local",
    ]);
    expect(linksFor()).toEqual(top);
  });
  it("跨分类合并网站、文件夹，保留目标名称和成员顺序，偏好里不存 URL", () => {
    const top = linksFor();
    const pair = groupTiles(top, 3, 2, "pad:work");
    const merged = groupTiles(pair, 2, 1, "pad:unused");
    expect(merged[1].icon.name).toBe("设计");
    const prefs = folderPrefs(merged, {}, pair);
    expect(JSON.stringify(prefs)).not.toContain("https:");
    expect(ids(flatten(linksFor(prefs)))).toEqual([
      "Code",
      "Figma",
      "Sketch",
      "Rust",
      "local",
    ]);
    expect(linksFor(prefs)).toHaveLength(2);
    expect(linksFor(prefs)[1].children).toHaveLength(4);
  });
  it("偏好中过期和重复的成员不产生幽灵链接，也不会恢复只读分类访问权", () => {
    const prefs = {
      launchpadFolders: [
        {
          id: "pad:a",
          name: "个人",
          members: ["local", "Rust", "local", "deleted"],
        },
      ],
    };
    const visible = launchItems(groups.slice(1), links);
    const partial = layout(visible, links, prefs);
    expect(ids(flatten(partial))).toEqual(["local"]);
    expect(layout([], links, prefs)).toEqual([]);
    expect(
      layout(visible, links, { launchpadFolders: [null] } as unknown as Tweaks),
    ).toEqual(visible);
  });
});
