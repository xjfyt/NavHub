import type { Directory, Sample, History } from "../services/api";
import type { Host, Reading } from "../services/monitor/data";
import type { HistoryData } from "../services/monitor/series";
import type { Alert } from "../services/monitor/incidents";
import type { Incident } from "../services/fleet/model";

const projects = [
  ["Immich", "家庭影音", "照片与视频归档"],
  ["Jellyfin", "家庭影音", "媒体库"],
  ["Grafana", "基础设施", "可观测性面板"],
  ["Redis", "数据服务", "缓存"],
  ["PostgreSQL", "数据服务", "关系型数据库"],
  ["RustFS", "数据服务", "对象存储"],
  ["OpenList", "协作空间", "文件索引"],
  ["Casdoor", "基础设施", "统一登录"],
  ["Outline", "协作空间", "知识库"],
];
const nodes = [
  { name: "Tokyo · Media", location: { lat: 35.7, lon: 139.7 } },
  { name: "Paris · Data", location: { lat: 48.9, lon: 2.35 } },
  { name: "Seattle · Team", location: { lat: 47.6, lon: -122.3 } },
];
const day = 86400;
const wave = (x: number) =>
  Math.round(32 + Math.sin(x * 0.41) * 17 + Math.cos(x * 2.7) * 9);
function sample(
  i: number,
  now: number,
  scope: Sample["scope"],
  slot = 0,
): Sample {
  const outside = scope === "external",
    down = outside && i === 6 && slot < 2,
    slow = outside && i === 1 && slot < 3;
  const certDays = outside ? (i === 2 ? 6 : 66 - i * 4) : null;
  return {
    scope,
    checkedAt: now - slot * 300,
    state: down ? "down" : slow ? "slow" : "up",
    latencyMs: wave(i + slot) + (slow ? 1200 : outside ? 55 : 0),
    httpStatus: down ? 503 : 200,
    certDays,
    certExpiresAt: certDays ? now + certDays * day : null,
    reason: down ? "HTTP 503" : "",
    metrics: {},
  };
}
function catalog(now: number): Directory {
  const items = projects.map(([name, category, description], i) => {
    const id = name.toLowerCase();
    return {
      id,
      name,
      category,
      description,
      canEdit: true,
      publicUrl: "https://" + id + ".example.invalid",
      localUrl: "http://" + id + ".home.invalid",
      publicTarget: id,
      localTarget: id + "-lan",
      shared: false,
      shareLocal: false,
      maintenance: false,
      external: sample(i, now, "external"),
      internal: sample(i, now, "internal"),
    };
  });
  return {
    items,
    localHosts: [],
    targets: items.flatMap((s) => [
      { id: s.publicTarget, label: s.name, kind: "https", intervalSecs: 300 },
      {
        id: s.localTarget,
        label: s.name + " LAN",
        kind: "http",
        intervalSecs: 300,
      },
    ]),
  };
}
function fleet(now: number): Host[] {
  const base = {
    threshold: 90,
    deadlineSecs: 180,
    lastSeen: now,
    mutedUntil: null,
  };
  const hosts = nodes.map(({ name, location }, i): Host => {
    const recent = Array.from({ length: 30 }, (_, slot): Reading => {
      const x = 29 - slot + i * 7;
      return {
        at: now - (29 - slot) * 60,
        cpu: wave(x),
        rxBps: wave(x + 1) * 25000,
        txBps: wave(x + 2) * 12500,
        probes: [
          {
            name: nodes[(i + 1) % nodes.length].name,
            kind: "icmp",
            sent: 10,
            received: slot === 8 && i === 1 ? 9 : 10,
            latencyMs: wave(x + 3) + 100,
          },
          {
            name: "演示站点",
            kind: "tcp",
            sent: 10,
            received: i === 2 && slot >= 24 ? 9 : 10,
            latencyMs: wave(x + 1) + 60 * i,
          },
        ],
      };
    });
    const last = recent[29];
    return {
      ...base,
      id: "node-" + i,
      name,
      kind: "host",
      state: "ok",
      cpu: last.cpu,
      memory: 44 + i * 12,
      disk: 27 + i * 14,
      recent,
      stats: {
        rxBps: last.rxBps,
        txBps: last.txBps,
        probes: last.probes ?? [],
        location,
        load1: last.cpu / 35,
        uptimeSecs: (12 + i * 3) * day + 6900,
        memoryBytes: 2 ** (33 + i),
        diskBytes: 2 ** 40,
        readBps: 277000 + i * 35000,
        writeBps: 152000 + i * 58000,
        interface: "eth0",
        docker: projects.slice(i * 3, i * 3 + 3).map(([title], index) => ({
          name: title.toLowerCase(),
          image: title.toLowerCase() + ":stable",
          project: "demo-" + i,
          state: "running",
          health: "healthy",
          cpu: index * 4 + 2,
          memoryBytes: 2 ** (26 + index),
          restartCount: index === 0 ? 1 : 0,
          updateAvailable: index === 2,
        })),
        drives: [
          {
            name: "NVMe-01",
            protocol: "nvme",
            sampledAt: now,
            passed: true,
            wear: 4 + i,
            temperature: 41 + i * 3,
            hours: 635,
            spare: 99,
            mediaErrors: 0,
          },
        ],
      },
    };
  });
  return [
    ...hosts,
    {
      ...base,
      id: "archive",
      kind: "backup",
      name: "Nightly Archive",
      deadlineSecs: day + 3600,
      state: "ok",
      cpu: null,
      memory: null,
      disk: null,
    },
  ];
}
function trends(host: Host, hours: number, now: number): HistoryData {
  const backup = host.kind === "backup",
    step = backup
      ? hours === 24
        ? 3600
        : day
      : hours === 1
        ? 60
        : hours === 24
          ? 900
          : 3600;
  const slots = (hours * 3600) / step;
  const indexes = Array.from({ length: slots }, (_, i) => i);
  return {
    end: now,
    step,
    slots,
    samples: backup
      ? []
      : indexes.map((slot) => {
          const lastAt = now - slot * step,
            cpu = wave(slot + (host.disk ?? 0)),
            memory = 36 + wave(slot / 4) / 2,
            disk = host.disk ?? 0;
          return {
            slot,
            lastAt,
            firstAt: lastAt - step + 60,
            n: step / 60,
            cpu,
            memory,
            disk,
            cpuPeak: cpu + 8,
            memoryPeak: memory + 4,
            diskPeak: disk,
            rx: wave(slot + 5) * 22000,
            tx: wave(slot + 2) * 11000,
          };
        }),
    runs: backup
      ? indexes
          .filter((slot) => (slot * step) % day === 0)
          .map((slot) => ({
            slot,
            n: 1,
            succeeded: 1,
            lastSuccess: now - slot * step,
            lastFailure: null,
          }))
      : [],
    incidents: [],
  };
}
const ack = new Map<string, number>();
const date = (at: number) =>
  new Date((at + 28800) * 1000).toISOString().slice(0, 10);
export function demoRequest(
  path: string,
  method: string,
  now = Math.floor(Date.now() / 1000),
): unknown {
  const alerts = projects.flatMap(([name], i): Alert[] =>
    i === 6 || i === 2
      ? [
          {
            id: "example-" + i,
            sourceId: name.toLowerCase(),
            source: "service",
            name,
            kind: i === 6 ? "down" : "certificate",
            urgent: i === 6,
            startedAt: now - 320,
            endedAt: null,
            acknowledgedAt: ack.get("example-" + i) ?? null,
            muted: false,
            containers: [],
            drives: [],
          },
        ]
      : [],
  );
  const root = "/api/admin/monitor/alerts";
  if (method === "POST") {
    const match = alerts.find((a) => path === root + "/" + a.id + "/ack");
    if (!match) return;
    ack.set(match.id, now);
    return null;
  }
  if (method !== "GET") return;
  if (path === root) return alerts;
  const dir = catalog(now);
  if (path === "/api/services") return dir;
  const i = dir.items.findIndex(
    (item) => path === "/api/services/" + item.id + "/history",
  );
  if (i !== -1)
    return {
      samples: Array.from({ length: 48 }, (_, n) =>
        sample(i, now, n % 2 ? "internal" : "external", Math.floor(n / 2)),
      ),
      uptime24h: i === 6 ? 99.31 : 100,
      uptime7d: i === 6 ? 99.9 : 100,
      uptime30d: i === 6 ? 99.98 : 100,
    } satisfies History;
  const devices = fleet(now);
  const events: Incident[] = [
    {
      id: "example-restart",
      deviceId: devices[0].id,
      name: devices[0].name,
      state: "docker_restart",
      startedAt: now - 3700,
      endedAt: now - 3540,
      muted: false,
      containers: ["immich"],
    },
  ];
  if (path === "/api/admin/fleet") return { devices, events };
  if (path === "/api/admin/fleet/usage")
    return {
      today: date(now),
      rows: devices.slice(0, -1).flatMap(({ id }, i) =>
        Array.from({ length: 400 }, (_, j) => ({
          deviceId: id,
          day: date(now - j * day),
          rx: wave(j + i) * 2 ** 26,
          tx: wave(j - i) * 2 ** 25,
          intervals: 1440,
        })),
      ),
    };
  const match = path.match(
    /^\/api\/admin\/fleet\/([\w-]+)\/trends\?hours=(1|24|168|720)$/,
  );
  const host = devices.find((d) => d.id === match?.[1]);
  if (match && host) return trends(host, Number(match[2]), now);
}
