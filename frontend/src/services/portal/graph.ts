import type { Service } from "../api";

export type Edge = { consumer: string; provider: string };
export const availability = (service: Service) => {
  if (service.maintenance) return "maintenance";
  return (service.external ?? service.internal)?.state ?? "none";
};
export const status = {
  up: "可用",
  down: "不可用",
  slow: "响应慢",
  stale: "数据过期",
  unknown: "待检查",
  maintenance: "维护中",
  none: "未监控",
};
export function analyze(items: Service[], edges: Edge[], id: string) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const incoming = new Map<string, string[]>(),
    outgoing = new Map<string, string[]>();
  for (const { consumer, provider } of edges) {
    if (!byId.has(consumer) || !byId.has(provider)) continue;
    if (!incoming.has(provider)) incoming.set(provider, []);
    if (!outgoing.has(consumer)) outgoing.set(consumer, []);
    incoming.get(provider)!.push(consumer);
    outgoing.get(consumer)!.push(provider);
  }
  const reachable = (map: Map<string, string[]>) => {
    const seen = new Set([id]),
      queue = [id];
    for (let i = 0; i < queue.length; i++) {
      for (const value of map.get(queue[i]) ?? []) {
        if (!seen.has(value)) {
          queue.push(value);
          seen.add(value);
        }
      }
    }
    return seen;
  };
  const upstream = reachable(outgoing),
    downstream = reachable(incoming);
  const providers = (outgoing.get(id) ?? []).map((k) => byId.get(k)!);
  const consumers = (incoming.get(id) ?? []).map((k) => byId.get(k)!);
  return {
    providers,
    consumers,
    impacted: items.filter((s) => s.id !== id && downstream.has(s.id)),
    impaired: items.filter(
      (s) =>
        s.id !== id &&
        upstream.has(s.id) &&
        ["down", "slow", "stale", "maintenance"].includes(availability(s)),
    ),
    candidates: items.filter(
      (s) => !downstream.has(s.id) && !providers.includes(s),
    ),
  };
}
