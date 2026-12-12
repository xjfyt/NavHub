import type { Device } from "../fleet/model";
export type Container = {
  name: string;
  image?: string;
  project?: string;
  service?: string;
  restartCount?: number;
  updateAvailable?: boolean;
  state:
    | "running"
    | "paused"
    | "exited"
    | "created"
    | "restarting"
    | "dead"
    | "removing";
  health?: "healthy" | "unhealthy" | "starting" | null;
  cpu?: number | null;
  memoryBytes?: number | null;
};
export type Rates = { rxBps?: number | null; txBps?: number | null };
export type Probe = {
  name: string;
  kind: "tcp" | "icmp";
  sent: number;
  received: number;
  latencyMs?: number;
};
export type Coordinates = { lat: number; lon: number };
export type Reading = Rates & {
  at: number;
  cpu: number;
  probes?: Probe[] | null;
};
export type Host = Device & {
  recent?: Reading[];
  stats?:
    | (Rates & {
        readBps?: number | null;
        writeBps?: number | null;
        uptimeSecs?: number | null;
        load1?: number | null;
        memoryBytes?: number | null;
        diskBytes?: number | null;
        drives?: import("./Disks").Drive[];
        docker?: Container[] | null;
        rxBytes?: number;
        txBytes?: number;
        interface?: string;
        location?: Coordinates;
        probes?: Probe[];
      })
    | null;
};
export const stateLabels = {
  running: "运行中",
  paused: "已暂停",
  exited: "已停止",
  created: "已创建",
  restarting: "重启中",
  dead: "失效",
  removing: "移除中",
};
export function health(c: Container) {
  if (c.state !== "running")
    return {
      label: stateLabels[c.state],
      color: c.state === "dead" ? "bad" : "warn",
    };
  switch (c.health) {
    case "healthy":
      return { label: "健康", color: "ok" };
    case "unhealthy":
      return { label: "异常", color: "bad" };
    case "starting":
      return { label: "检查中", color: "warn" };
    default:
      return { label: "未配置检查", color: "quiet" };
  }
}
export function bytes(n?: number | null, rate = false) {
  if (n == null || !Number.isFinite(n) || n < 0) return "—";
  const unit = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  let i = 0;
  while (n >= 1024 && i < unit.length - 1) {
    n /= 1024;
    i++;
  }
  return n.toFixed(i && n < 100 ? 1 : 0) + " " + unit[i] + (rate ? "/s" : "");
}
export function uptime(s?: number | null) {
  if (s == null) return "—";
  if (s < 3600) return Math.floor(s / 60) + " 分钟";
  const h = Math.floor(s / 3600);
  return (h >= 24 ? Math.floor(h / 24) + " 天 " : "") + (h % 24) + " 小时";
}
export const active = (h: Host) => h.state === "ok" || h.state === "warning";
export function total(hosts: Host[], key: keyof Rates) {
  const values = hosts.flatMap((h) =>
    active(h) && h.stats?.[key] != null ? [h.stats[key]] : [],
  );
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
}
export function plot(
  points: Reading[],
  key: keyof Rates,
  peak: number,
  deadline: number,
) {
  const span = (points.at(-1)?.at ?? 0) - (points[0]?.at ?? 0);
  return points.map(({ at, [key]: rate }, i) => {
    if (rate == null) return null;
    const start =
      i === 0 || points[i - 1][key] == null || at - points[i - 1].at > deadline;
    return {
      x: span ? 2 + (316 * (at - points[0].at)) / span : 318,
      y: 59 - (54 * rate) / Math.max(1, peak),
      start,
    };
  });
}
