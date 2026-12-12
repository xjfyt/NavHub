export const states = {
  waiting: "待接入",
  ok: "正常",
  warning: "资源预警",
  failed: "备份失败",
  overdue: "心跳逾期",
};
export type Health = keyof typeof states;
export type Kind = "host" | "backup";
export const metrics = { cpu: "CPU", memory: "内存", disk: "磁盘" };
export type Metric = keyof typeof metrics;
export type Point = { at: number } & Record<Metric, number>;
export type Device = {
  id: string;
  name: string;
  kind: Kind;
  state: Health;
  lastSeen: number | null;
  deadlineSecs: number;
  threshold: number;
  mutedUntil: number | null;
} & Record<Metric, number | null>;
export const eventLabels = {
  ...states,
  docker_unhealthy: "容器异常",
  disk_health: "磁盘健康异常",
  docker_restart: "容器重启",
};
export type Incident = {
  id: string;
  deviceId: string;
  name: string;
  state: keyof typeof eventLabels;
  drives?: string[];
  containers?: string[];
  startedAt: number;
  endedAt: number | null;
  muted: boolean;
};
export type Summary = { devices: Device[]; events: Incident[] };
export const needsAttention = (d: Pick<Device, "state">) =>
  d.state !== "ok" && d.state !== "waiting";
export function chart(points: Point[], metric: Metric, now: number) {
  const end = Math.floor(now / 900) * 900;
  const samples = points.filter((p) => p.at >= end - 86400 && p.at <= end);
  return samples.map((p, i) => ({
    at: p.at,
    value: p[metric],
    x: ((p.at - end + 86400) / 86400) * 590 + 5,
    y: 94 - p[metric] * 0.88,
    line: i === 0 || samples[i - 1].at !== p.at - 900 ? "M" : "L",
  }));
}
export function dateLabel(ts: number | null) {
  return ts
    ? new Date(ts * 1000).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "尚无上报";
}
