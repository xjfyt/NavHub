import { expect, it } from "vitest";
import { chart, dateLabel, needsAttention } from "./model";
it("keeps 15 minute buckets aligned and does not interpolate missing data", () => {
  const points = [0, 86400, 87300, 89100].map((at) => ({
    at,
    cpu: 10,
    memory: 80,
    disk: 0,
  }));
  const data = chart(points, "disk", 89102);
  expect(data.map((p) => p.line)).toEqual(["M", "L", "M"]);
  expect(data.map((p) => p.value)).toEqual([0, 0, 0]);
  expect(data[2].x).toBe(595);
  expect(chart([], "cpu", 123)).toEqual([]);
});
it("distinguishes pending from overdue without inventing a first report", () => {
  expect(needsAttention({ state: "waiting" })).toBe(false);
  expect(needsAttention({ state: "overdue" })).toBe(true);
  expect(dateLabel(null)).toBe("尚无上报");
});
