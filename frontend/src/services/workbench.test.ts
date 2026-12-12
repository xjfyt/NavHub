import { it, expect } from "vitest";
import { fromSource } from "./draft";
import type { Sample, Service, Space } from "./api";
import {
  inSpace,
  portable,
  readTemplate,
  review,
  presetIds,
  sections,
} from "./workbench";
const sample: Sample = {
  scope: "external",
  state: "up",
  latencyMs: 6,
  checkedAt: 10,
  httpStatus: 200,
  certDays: 23,
  metrics: {},
  reason: "",
};
const base: Service = {
  ...fromSource({
    name: "媒体 Jellyfin",
    url: "https://example.test",
    category: "影音",
  }),
  publicTarget: "t",
  shared: true,
  id: "a",
  canEdit: true,
  external: sample,
  internal: null,
};
const other = {
  ...base,
  id: "b",
  name: "NAS",
  category: "网络",
  external: { ...sample, latencyMs: 50 },
};
it("uses saved order, skips lost access and evaluates local presets", () => {
  const dir = { items: [base, other], localHosts: [], targets: [] };
  expect(
    inSpace(dir, { serviceIds: ["b", "lost", "a"] } as Space).items,
  ).toEqual([other, base]);
  expect(presetIds(dir.items, 0)).toEqual(["a"]);
  expect(presetIds(dir.items, 1)).toEqual(["b"]);
  expect(sections(false).map((v) => v.id)).toEqual([
    "overview",
    "insights",
    "portal",
  ]);
});
it("templates omit monitor bindings, metrics, sharing, IDs and private UI state", () => {
  const file = {
    name: "My space",
    format: "navhub.space/1",
    items: portable([base]),
  };
  expect(readTemplate(JSON.stringify(file)).items[0]).toEqual({
    name: base.name,
    category: "影音",
    description: "",
    publicUrl: "https://example.test/",
    localUrl: "",
  });
  for (const change of [
    { shared: true },
    { publicUrl: "mailto:test" },
    { localUrl: "http://token@localhost/" },
    { name: "" },
  ]) {
    expect(() =>
      readTemplate(
        JSON.stringify({ ...file, items: [{ ...file.items[0], ...change }] }),
      ),
    ).toThrow();
  }
});
it("calculates a median and excludes maintenance and unmonitored services", () => {
  const result = review(
    [base, other, { ...base, maintenance: true }, { ...base, external: null }],
    "external",
    [],
  );
  expect(result).toMatchObject({
    median: 28,
    healthy: 2,
    monitored: 2,
    untracked: 1,
    maintenance: 1,
    findings: [],
  });
});
it("checks both directions and distinguishes a reachable alternative", () => {
  const reviewRow = {
    ...base,
    external: {
      ...sample,
      certDays: 1,
      state: "down" as const,
      httpStatus: 502,
    },
    internal: { ...sample, scope: "internal" as const },
    localUrl: "http://home.lan",
  };
  const result = review([reviewRow], "internal", []);
  expect(result.findings[0].next).toContain("内网检查正常");
  expect(result.findings[1].level).toBe("critical");
  expect(result.healthy).toBe(1);
  const readOnly = review([{ ...reviewRow, canEdit: false }], "external", []);
  expect(readOnly.median).toBeNull();
  expect(JSON.stringify(readOnly)).not.toMatch(/证书|502/);
});
