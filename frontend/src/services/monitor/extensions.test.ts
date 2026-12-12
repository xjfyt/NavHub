import { it, expect } from "vitest";
import { readPlan, defaults, bill, periods, dayKeys, gib } from "./billing";
import { layout, move, available } from "./layout";
import { arc, level, loss, positions } from "./paths";
import type { Host, Probe } from "./data";

it("按当前月向前列出十二个月，闰年与跨年不受系统时区影响", () => {
  const months = periods("2024-01-01");
  expect(months).toHaveLength(13);
  expect(months[1]).toBe("2023-12");
  expect(months.at(-1)).toBe("2023-01");
  expect(dayKeys("2024-02").at(-1)).toBe("2024-02-29");
  expect(dayKeys("2023-02")).toHaveLength(28);
});
it("单向和双向套餐只给超额部分计费，零配额可以按量计费", () => {
  const d = [
    { deviceId: "a", rx: 3 * gib, tx: gib, day: "2024-01-01", intervals: 3 },
  ];
  const p = { ...defaults, base: 12, overage: 1.5, quota: 2 };
  expect(bill(d, p)).toMatchObject({ charged: 4, cost: 15, percent: 200 });
  expect(bill(d, { ...p, direction: "out" })).toMatchObject({
    charged: 1,
    cost: 12,
    percent: 50,
  });
  expect(bill(d, { ...p, quota: 0 })).toMatchObject({
    cost: 18,
    percent: null,
  });
  expect(readPlan({ ...p, base: -5 })).toEqual(defaults);
});
it("忽略重复、已删除或无效模块，移动时不污染已保存布局", () => {
  const raw = {
    blocks: ["services", "services", "map", "old", "network"],
    wide: ["map", "unknown"],
  };
  const active = layout(raw);
  expect(active.wide).toEqual(["map"]);
  expect(move(active.blocks, "services", "network")).toEqual([
    "map",
    "network",
    "services",
  ]);
  expect(move(active.blocks, "map", "services")).toEqual([
    "map",
    "services",
    "network",
  ]);
  expect(active.blocks).toEqual(["services", "map", "network"]);
  expect(layout({ blocks: [], wide: [] }).blocks).toEqual(available);
});
it("坐标可覆盖上报位置，不推算未提供的位置，跨日期变更线用短弧", () => {
  const hosts = [
    { id: "a", stats: { location: { lat: 13, lon: 15 } } },
    { id: "b" },
    { id: "c", stats: { location: { lat: 100, lon: 0 } } },
  ] as Host[];
  expect(positions(hosts, {})).toHaveLength(1);
  expect(
    positions(hosts, { a: { ...defaults, lat: 0, lon: 0 } })[0],
  ).toMatchObject({ x: 360, y: 180 });
  expect(arc({ lat: 0, lon: 179 }, { lat: 0, lon: -179 })).toContain(
    "M718 180 Q720",
  );
});
it("聚合窗口区分全部失败、部分失败、高延时与正常状态", () => {
  const p: Probe = {
    name: "edge",
    kind: "tcp",
    sent: 10,
    received: 7,
    latencyMs: 9,
  };
  expect(loss(p)).toBeCloseTo(30);
  expect(level(p)).toBe("warn");
  expect(level({ ...p, received: 0 })).toBe("bad");
  expect(level({ ...p, received: 10 })).toBe("ok");
  expect(level({ ...p, received: 10, latencyMs: 200 })).toBe("warn");
});
