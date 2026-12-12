import { expect, it } from "vitest";
import { defaults, renewalDays, readPlan } from "./billing";
import { positions, connections, comparisons } from "./paths";
import type { Host } from "./data";
import { timeline, type Alert } from "./incidents";

it("只连线到唯一同名节点或用户指定的节点，筛选不能掩盖重名", () => {
  const hosts = [
    {
      id: "a",
      name: "北京",
      stats: {
        location: { lat: 39, lon: 116 },
        probes: [{ kind: "icmp", name: "东京", sent: 10, received: 9 }],
      },
    },
    { id: "b", name: "东京", stats: { location: { lat: 35, lon: 139 } } },
    { id: "c", name: "东京" },
  ] as Host[];
  const markers = positions(hosts, {});
  expect(connections(markers, hosts, {})).toEqual([]);
  expect(connections(markers, hosts.slice(0, 2), {})).toHaveLength(1);
  const to = (id: string) => ({
    a: { ...defaults, destinations: { "icmp:东京": id } },
  });
  expect(connections(markers, hosts, to("b"))).toHaveLength(1);
  expect(connections(markers, hosts, to("c"))).toEqual([]);
  expect(connections(markers, hosts, to("a"))).toEqual([]);
  expect(connections(markers, hosts.slice(0, 2), to("-"))).toEqual([]);
});
it("同名拨测按协议区分，优先显示采集点较多的目标", () => {
  const hosts = [
    {
      id: "a",
      stats: {
        probes: [
          { kind: "icmp", name: "入口" },
          { kind: "tcp", name: "入口" },
        ],
      },
    },
    { id: "b", stats: { probes: [{ kind: "tcp", name: "入口" }] } },
    { id: "c" },
  ] as Host[];
  expect(comparisons(hosts).map(([key, rows]) => [key, rows.length])).toEqual([
    ["tcp:入口", 2],
    ["icmp:入口", 1],
  ]);
});
it("跨月续费以自然日计算，空值和无效日期不触发到期提示", () => {
  expect(renewalDays("2024-02-28", "2024-03-01")).toBe(2);
  expect(renewalDays("2024-03-01", "2024-02-29")).toBe(-1);
  expect(renewalDays("2024-02-28", "2024-02-28")).toBe(0);
  expect(renewalDays("2024-02-28", "2024-02-31")).toBeNull();
  expect(renewalDays("2024-02-28")).toBeNull();
  expect(
    readPlan({ ...defaults, bandwidthMbps: -1 }).bandwidthMbps,
  ).toBeUndefined();
});
it("故障时间线以发生时刻为中心，可关联窗口外事件的恢复和确认，不混淆同 ID 的来源", () => {
  const anchor = {
    sourceId: "a",
    source: "host",
    startedAt: 2000,
    acknowledgedAt: 2300,
    endedAt: null,
  } as Alert;
  const other = {
    ...anchor,
    source: "service" as const,
    startedAt: 1699,
    acknowledgedAt: 1700,
    endedAt: 2301,
  };
  expect(
    timeline([anchor, other], anchor, 5).map(({ at, sameSource }) => [
      at,
      sameSource,
    ]),
  ).toEqual([
    [1700, false],
    [2000, true],
    [2300, true],
  ]);
});
