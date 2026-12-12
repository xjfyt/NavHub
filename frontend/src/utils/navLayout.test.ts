import { describe, expect, it } from "vitest";
import {
  approachIndex,
  edgeSpeed,
  inspectSlot,
  packGrid,
  project,
} from "./navLayout";

const metrics = {
  columns: 4,
  width: 100,
  height: 120,
  gapX: 18,
  gapY: 18,
  left: 14,
};
const entries = ["A", "B", "C", "D", "E", "F"].map((id) => ({ id }));

describe("drag geometry", () => {
  it("packs mixed-size icons and fills earlier holes before starting a new row", () => {
    const layout = packGrid(
      [
        { id: "folder", span: { w: 2, h: 2 } },
        { id: "pill", span: { w: 3, h: 1 } },
        ...entries,
      ],
      metrics,
    );
    const rows = [0, 1, 2].map((y) =>
      [0, 1, 2, 3].map((x) => layout.at(64 + x * 118, 60 + y * 138)?.id),
    );
    expect(rows).toEqual([
      ["folder", "folder", "A", "B"],
      ["folder", "folder", "C", "D"],
      ["pill", "pill", "pill", "E"],
    ]);
    expect(layout.at(121, 130)?.id).toBe("folder");
    expect(layout.at(470, 130)?.id).toBe("D");
    expect(layout.at(600, 90)).toBeUndefined();
    expect(layout.at(44, -65)).toBeUndefined();
  });

  it("splits gaps between adjacent cells, including folder children", () => {
    const grid = packGrid(entries, metrics);
    expect(grid.at(122, 40)?.id).toBe("A");
    expect(grid.at(123, 40)?.id).toBe("B");
    expect(grid.at(48, 129)?.id).toBe("E");
    expect(grid.at(250, 148)).toBeUndefined();
  });

  it("preserves the item under the pointer during a center hold", () => {
    const names = [entries, [{ id: "big", span: { w: 2, h: 2 } }, ...entries]];
    for (const items of names) {
      const grid = packGrid(items, metrics);
      const target = grid.slots.get("C")!;
      for (const from of [0, items.length - 1, -1]) {
        const gap = approachIndex(grid, from, target.index);
        const moved = project(items, items[from] ?? { id: "external" }, gap);
        const next = packGrid(moved, metrics);
        expect(next.at(target.x + 30, target.y + 40)?.id).toBe("C");
      }
    }
  });

  it("shows an insertion gap on each side without moving through a held center", () => {
    const slot = packGrid(entries, metrics).slots.get("C")!;
    expect(inspectSlot(slot, slot.x + 1, 56, 0)).toEqual({
      center: false,
      index: 1,
    });
    expect(inspectSlot(slot, slot.x + 99, 56, 0)).toEqual({
      center: false,
      index: 2,
    });
    expect(inspectSlot(slot, slot.x + 1, 56, 5)).toEqual({
      center: false,
      index: 2,
    });
    expect(inspectSlot(slot, slot.x + 99, 56, 5)).toEqual({
      center: false,
      index: 3,
    });
    expect(inspectSlot(slot, slot.x + 50, 56, 0).center).toBe(true);
    expect(inspectSlot(slot, slot.x + 50, 0, 0)).toEqual({
      center: false,
      index: 1,
    });
    expect(inspectSlot(slot, slot.x + 50, 118, 0)).toEqual({
      center: false,
      index: 2,
    });
    expect(inspectSlot(slot, slot.x + 97, 55, 2).index).toBe(2);
    expect(inspectSlot(slot, slot.x + 97, 55, -1).index).toBe(3);
  });

  it("retains center intent for small hand tremors, independent of dragged size", () => {
    const slot = packGrid(entries, metrics).slots.get("B")!;
    expect(inspectSlot(slot, slot.x + 18, 50, 0).center).toBe(false);
    expect(inspectSlot(slot, slot.x + 18, 50, 0, 6).center).toBe(true);
    expect(inspectSlot(slot, slot.x + 4, 50, 0, 6).center).toBe(false);
  });

  it("uses final indices both within and across containers without mutating the source", () => {
    const names = (items: typeof entries) => items.map((it) => it.id).join("");
    const shifted = project(entries, entries[0], 4);
    expect(names(shifted)).toBe("BCDEAF");
    expect(project(shifted, entries[0], 0)).toEqual(entries);
    expect(names(project(entries, { id: "G" }, 0))).toBe("GABCDEF");
    expect(names(project([], { id: "G" }, 12))).toBe("G");
    expect(names(entries)).toBe("ABCDEF");
  });

  it("scrolls faster near the edge and stays still outside the container", () => {
    expect(edgeSpeed(-1, 700)).toBe(0);
    expect(edgeSpeed(0, 700)).toBe(-16);
    expect(edgeSpeed(22, 700)).toBeLessThan(edgeSpeed(55, 700));
    expect(edgeSpeed(350, 700)).toBe(0);
    expect(edgeSpeed(700, 700)).toBe(16);
    expect(edgeSpeed(701, 700)).toBe(0);
    expect(edgeSpeed(0, 0)).toBe(0);
  });

  it("keeps 500 mixed tiles addressable at any tested column count", () => {
    const items = Array.from({ length: 500 }, (_, i) => ({
      id: String(i),
      span: { w: 1 + (i % 4), h: 1 + (Math.floor(i / 5) % 2) },
    }));
    for (const columns of [4, 7, 12]) {
      const layout = packGrid(items, { ...metrics, columns });
      expect(layout.slots.size).toBe(items.length);
      for (const slot of layout.slots.values()) {
        expect(
          layout.at(slot.x + slot.width / 2, slot.y + slot.height / 2)?.id,
        ).toBe(slot.id);
      }
    }
  });
});
