import type { MonitorPlan } from "../../types";
export interface Day {
  deviceId: string;
  day: string;
  rx: number;
  tx: number;
  intervals: number;
}
export interface Report {
  today: string;
  rows: Day[];
}
export const gib = 2 ** 30;
export const defaults: MonitorPlan = {
  quota: 0,
  base: 0,
  overage: 0,
  direction: "both",
};
export function readPlan(raw?: MonitorPlan): MonitorPlan {
  if (
    !raw ||
    ![raw.quota, raw.base, raw.overage].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1e9,
    )
  )
    return defaults;
  return { ...raw, direction: raw.direction === "out" ? "out" : "both" };
}
export function bill(days: Day[], plan: MonitorPlan) {
  const rx = days.reduce((sum, d) => sum + d.rx, 0);
  const tx = days.reduce((sum, d) => sum + d.tx, 0);
  const charged = (tx + (plan.direction === "out" ? 0 : rx)) / gib;
  const cost = plan.base + Math.max(0, charged - plan.quota) * plan.overage;
  return {
    rx,
    tx,
    charged,
    cost,
    percent: plan.quota ? (100 * charged) / plan.quota : null,
  };
}
export function periods(today: string) {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: 13 }, (_, i) =>
    new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7),
  );
}
export function dayKeys(month: string) {
  const [y, m] = month.split("-").map(Number);
  return Array.from(
    { length: new Date(Date.UTC(y, m, 0)).getUTCDate() },
    (_, i) => month + "-" + String(i + 1).padStart(2, "0"),
  );
}
