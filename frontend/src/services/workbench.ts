import type {
  Service,
  Space,
  Portable,
  Directory,
  Sample,
  Network,
} from "./api";
import { resolveEndpoint, validAddress } from "./network";

export const views = [
  { id: "overview", label: "服务概览", icon: "grid" },
  { id: "monitor", label: "监控面板", icon: "activity", restricted: true },
  { id: "integrations", label: "自动化", icon: "settings", restricted: true },
  { id: "insights", label: "巡检摘要", icon: "clock" },
  { id: "fleet", label: "设备与事件", icon: "cloud", restricted: true },
  { id: "portal", label: "拓扑与发布", icon: "link" },
  { id: "connectors", label: "集成", icon: "tool", restricted: true },
] as const;
export type View = (typeof views)[number]["id"];
export function sections(privileged: boolean) {
  return views.filter((v) => privileged || !("restricted" in v));
}
export function inSpace(dir: Directory, space?: Space): Directory {
  if (!space) return dir;
  const byId = new Map(dir.items.map((s) => [s.id, s]));
  return {
    ...dir,
    items: space.serviceIds.flatMap((id) => byId.get(id) ?? []),
  };
}

type Finding = {
  id: string;
  name: string;
  level: "critical" | "warning" | "pending";
  issue: string;
  next: string;
};
const ok = (s?: Sample | null) => s?.state === "up" || s?.state === "slow";
export function review(
  items: Service[],
  network: Network,
  hosts: string[],
  hostname?: string,
) {
  const findings: Finding[] = [];
  let monitored = 0,
    healthy = 0,
    maintenance = 0,
    untracked = 0;
  const latencies: number[] = [];
  for (const s of items) {
    if (s.maintenance) {
      maintenance++;
      continue;
    }
    if (!s.external && !s.internal) {
      untracked++;
      continue;
    }
    monitored++;
    const endpoint = resolveEndpoint(s, network, hosts, hostname);
    const result = endpoint.sample ?? s.internal ?? s.external;
    if (result?.state === "up" || result?.state === "slow") healthy++;
    if (s.canEdit && result?.latencyMs != null && ok(result))
      latencies.push(result.latencyMs);
    for (const scope of ["external", "internal"] as const) {
      const sample = s[scope];
      if (!sample) continue;
      const outside = scope === "external";
      const side = outside ? "外网" : "内网",
        other = outside ? "内网" : "外网";
      const alternative = ok(outside ? s.internal : s.external);
      const add = (level: Finding["level"], issue: string, next: string) =>
        findings.push({
          id: s.id,
          name: s.name,
          level,
          issue: side + issue,
          next,
        });
      if (sample.state === "down") {
        const status =
          s.canEdit && sample.httpStatus ? " · HTTP " + sample.httpStatus : "";
        add(
          "critical",
          "不可用" + status,
          alternative
            ? other + "检查正常，先核对" + side + "入口和代理配置。"
            : s.canEdit
              ? "核对目标进程、地址和最近的检查记录。"
              : "联系服务管理员核对状态。",
        );
      } else if (sample.state === "stale")
        add(
          "warning",
          "数据过期",
          "检查采集任务与数据库连接，恢复后重新检查。",
        );
      else if (sample.state === "slow")
        add("warning", "响应慢", "对比两条路径的耗时，核对上游负载。");
      else if (sample.state === "unknown")
        add(
          "pending",
          "待确认",
          s.canEdit && sample.reason ? sample.reason : "等待下一次有效采样。",
        );
      if (s.canEdit && sample.certDays != null && sample.certDays <= 14) {
        add(
          sample.certDays <= 3 ? "critical" : "warning",
          "证书" +
            (sample.certDays < 0
              ? "已到期"
              : sample.certDays === 0
                ? "不足一天"
                : "剩余 " + sample.certDays + " 天"),
          "核对证书续期任务和代理加载的证书。",
        );
      }
    }
  }
  const priority = { critical: 0, warning: 1, pending: 2 };
  findings.sort((a, b) => priority[a.level] - priority[b.level]);
  latencies.sort((a, b) => a - b);
  return {
    findings,
    healthy,
    monitored,
    maintenance,
    untracked,
    median: latencies.length
      ? Math.round(
          (latencies[Math.floor((latencies.length - 1) / 2)] +
            latencies[Math.floor(latencies.length / 2)]) /
            2,
        )
      : null,
  };
}

export const presets = [
  {
    name: "家庭影音",
    test: /家庭|影音|相册|下载|jellyfin|plex|immich|music|torrent|emby|media|photo/i,
  },
  {
    name: "基础设施",
    test: /存储|网络|监控|服务器|端口|nas|dns|uptime|beszel|proxmox|grafana|prometheus|docker/i,
  },
  {
    name: "研发工具",
    test: /开发|代码|文档|构建|dev|git|jenkins|wiki|forge|code|build/i,
  },
];
export function presetIds(items: Service[], idx: number) {
  const test = presets[idx]?.test;
  return items
    .filter((s) => test?.test([s.name, s.category, s.description].join(" ")))
    .slice(0, 256)
    .map((s) => s.id);
}

export function portable(items: Service[]): Portable[] {
  return items.map(({ name, category, description, localUrl, publicUrl }) => ({
    name,
    category,
    description,
    localUrl,
    publicUrl,
  }));
}
export function readTemplate(input: string) {
  const invalid = () => new Error("模板格式不正确，请选择 NavHub 空间模板");
  const data = JSON.parse(input);
  if (
    !data ||
    data.format !== "navhub.space/1" ||
    typeof data.name !== "string" ||
    !data.name.trim() ||
    data.name.length > 48 ||
    !Array.isArray(data.items) ||
    !data.items.length ||
    data.items.length > 256
  )
    throw invalid();
  const items: Portable[] = data.items.map((v: unknown) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) throw invalid();
    const row = v as Record<string, unknown>;
    const get = (k: string, max: number) => {
      const value = row[k];
      if (
        typeof value !== "string" ||
        value.length > max ||
        value.includes("\0")
      )
        throw invalid();
      return value.trim();
    };
    const name = get("name", 80),
      category = get("category", 40),
      description = get("description", 300),
      localUrl = get("localUrl", 2048),
      publicUrl = get("publicUrl", 2048);
    if (
      !name ||
      (!localUrl && !publicUrl) ||
      (localUrl && !validAddress(localUrl)) ||
      (publicUrl && !validAddress(publicUrl))
    )
      throw invalid();
    if (Object.keys(row).length !== 5) throw invalid();
    return { name, category, description, localUrl, publicUrl };
  });
  return { name: data.name.trim() as string, items };
}

export function downloadFile(
  filename: string,
  body: string,
  mime = "text/plain",
) {
  const url = URL.createObjectURL(
    new Blob([body], { type: mime + ";charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function savedNetwork(uid: string): Network {
  try {
    const n = localStorage.getItem("navhub.service.network." + uid);
    if (n === "external" || n === "internal") return n;
  } catch {
    /* Storage unavailable */
  }
  return "auto";
}
