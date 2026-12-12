import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  backupSummary,
  curve,
  timeline,
  type Sample,
  type HistoryData,
} from "./series";
import { BackupTrend, HostTrend, Trends } from "./Trends";
import type { Device } from "../fleet/model";

const base: HistoryData = {
  end: 1700000000,
  step: 3600,
  slots: 24,
  samples: [],
  runs: [],
  incidents: [],
};
const sample: Sample = {
  firstAt: 6000,
  lastAt: 6200,
  n: 2,
  slot: 1,
  cpu: 30,
  memory: 56,
  disk: 80,
  cpuPeak: 50,
  memoryPeak: 70,
  diskPeak: 85,
  rx: 0,
  tx: null,
};
const device: Device = {
  id: "a",
  name: "Nightly",
  state: "overdue",
  deadlineSecs: 3600,
  lastSeen: null,
  kind: "backup",
  threshold: 90,
  mutedUntil: null,
  cpu: null,
  memory: null,
  disk: null,
};
it("uses a rolling time scale and keeps missing intervals empty", () => {
  const rows = timeline([sample], 4);
  expect(rows).toEqual([undefined, undefined, sample, undefined]);
  expect(curve(rows, "rx", 100, 60)[2]).toMatchObject({
    x: 500,
    y: 130,
    start: true,
  });
  expect(curve(rows, "tx", 100, 60)).toEqual([null, null, null, null]);
});
it("breaks curves at missed deadlines and missing measurements", () => {
  const next = { ...sample, slot: 0, firstAt: 6500, lastAt: 6580 };
  expect(curve([sample, next], "cpu", 100, 299)[1]?.start).toBe(true);
  expect(curve([sample, next], "cpuPeak", 100, 300)[1]?.start).toBe(false);
  expect(curve([{ ...sample, rx: null }, next], "rx", 100, 300)[1]?.start).toBe(
    true,
  );
});
it("weights success by reported executions, independent of empty periods and repeated events", () => {
  const runs = [
    { slot: 20, n: 9, succeeded: 9, lastSuccess: 100, lastFailure: null },
    { slot: 3, n: 1, succeeded: 0, lastSuccess: null, lastFailure: 300 },
  ];
  expect(backupSummary(runs)).toEqual({
    n: 10,
    succeeded: 9,
    failed: 1,
    lastSuccess: 100,
    lastFailure: 300,
    ratio: 90,
  });
  const body = renderToStaticMarkup(<BackupTrend data={{ ...base, runs }} />);
  expect(body).toContain("90.0%");
  expect(body).toContain('aria-valuenow="20"');
  expect(body).toContain("成功 0 · 失败 1");
});
it("does not present missing legacy backup results as 100% success", () => {
  const body = renderToStaticMarkup(
    <BackupTrend
      data={{
        ...base,
        incidents: [{ state: "overdue", start: 1600000000, end: null }],
      }}
    />,
  );
  expect(backupSummary([]).ratio).toBeNull();
  expect(body).toContain("暂无逐次回执");
  expect(body).toContain("心跳逾期");
  expect(body).not.toContain("100.0%");
});
it("renders backups without any registered host", () => {
  const body = renderToStaticMarkup(<Trends devices={[device]} />);
  expect(body).toContain("Nightly");
  expect(body).toContain("30 天");
  expect(body).not.toContain("1 小时");
});
it("supports older hosts with missing rates as well as genuine zero rates", () => {
  const show = (values: Sample[]) =>
    renderToStaticMarkup(
      <HostTrend
        data={{ ...base, samples: values }}
        device={{ ...device, kind: "host" }}
      />,
    );
  expect(show([])).toContain("暂无主机采样");
  expect(show([{ ...sample, rx: null }])).toContain("未记录网络速率");
  expect(show([sample])).toContain("下行 0 B/s");
  expect(show([sample])).toContain("上行 —");
});

it("does not display a rounded perfect success rate after a failed backup", () => {
  const runs = [
    { slot: 0, n: 5000, succeeded: 4999, lastSuccess: 100, lastFailure: 300 },
  ];
  const body = renderToStaticMarkup(<BackupTrend data={{ ...base, runs }} />);
  expect(body).toContain("&gt;99.9%");
  expect(body).not.toContain("100.0%");
});
