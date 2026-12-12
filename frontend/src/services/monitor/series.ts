import { dateLabel } from "../fleet/model";

export interface Sample {
  slot: number;
  firstAt: number;
  lastAt: number;
  n: number;
  cpu: number;
  memory: number;
  disk: number;
  cpuPeak: number;
  memoryPeak: number;
  diskPeak: number;
  rx: number | null;
  tx: number | null;
}
export interface Run {
  slot: number;
  n: number;
  succeeded: number;
  lastSuccess: number | null;
  lastFailure: number | null;
}
export type HistoryData = {
  end: number;
  step: number;
  slots: number;
  samples: Sample[];
  runs: Run[];
  incidents: {
    state: "failed" | "overdue";
    start: number;
    end: number | null;
  }[];
};

export function timeline<T extends { slot: number }>(
  values: T[],
  slots: number,
) {
  const rows: (T | undefined)[] = Array.from({ length: slots });
  for (const v of values) rows[slots - v.slot - 1] = v;
  return rows;
}
export function rangeAt(h: HistoryData, index: number) {
  const end = h.end - (h.slots - index - 1) * h.step;
  return dateLabel(end - h.step) + " – " + dateLabel(end);
}
export function backupSummary(runs: Run[]) {
  let n = 0,
    succeeded = 0,
    lastSuccess: number | null = null,
    lastFailure: number | null = null;
  for (const r of runs) {
    n += r.n;
    succeeded += r.succeeded;
    if (r.lastSuccess != null)
      lastSuccess = Math.max(lastSuccess ?? 0, r.lastSuccess);
    if (r.lastFailure != null)
      lastFailure = Math.max(lastFailure ?? 0, r.lastFailure);
  }
  return {
    n,
    succeeded,
    failed: n - succeeded,
    lastSuccess,
    lastFailure,
    ratio: n ? (succeeded * 100) / n : null,
  };
}
export type SeriesKey = Exclude<
  keyof Sample,
  "slot" | "firstAt" | "lastAt" | "n"
>;
export function curve(
  rows: (Sample | undefined)[],
  key: SeriesKey,
  limit: number,
  deadline: number,
) {
  return rows.map((row, i) => {
    const value = row?.[key];
    if (!row || value == null) return null;
    const before = rows[i - 1];
    return {
      x: ((i + 0.5) * 800) / rows.length,
      y: 130 - (value / Math.max(limit, 1)) * 120,
      start: before?.[key] == null || row.firstAt - before.lastAt > deadline,
    };
  });
}
