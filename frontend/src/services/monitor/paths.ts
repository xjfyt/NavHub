import type { Host, Probe, Coordinates } from "./data";
import type { Tweaks } from "../../types";
export function loss(p: Probe) {
  return (1 - p.received / p.sent) * 100;
}
export function level(p: Probe) {
  if (p.received === 0) return "bad";
  return p.received < p.sent || (p.latencyMs ?? 0) >= 200 ? "warn" : "ok";
}
export function positions(hosts: Host[], plans: Tweaks["monitorPlans"]) {
  return hosts.flatMap((h) => {
    const plan = plans?.[h.id];
    const coords =
      plan?.lat != null && plan.lon != null
        ? { lat: plan.lat, lon: plan.lon }
        : h.stats?.location;
    if (
      !coords ||
      !Number.isFinite(coords.lat) ||
      !Number.isFinite(coords.lon) ||
      Math.abs(coords.lat) > 90 ||
      Math.abs(coords.lon) > 180
    )
      return [];
    return [{ h, coords, x: 2 * (180 + coords.lon), y: 2 * (90 - coords.lat) }];
  });
}
export function arc(a: Coordinates, b: Coordinates) {
  const x = 360 + a.lon * 2,
    y = 180 - a.lat * 2;
  const dx = (((b.lon - a.lon + 540) % 360) - 180) * 2;
  const end = 180 - b.lat * 2;
  const height = Math.min(68, Math.hypot(dx, end - y) * 0.32);
  return [-720, 0, 720]
    .map(
      (offset) =>
        "M" +
        (x + offset) +
        " " +
        y +
        " Q" +
        (x + offset + dx / 2) +
        " " +
        Math.max(0, (end + y) / 2 - height) +
        " " +
        (x + offset + dx) +
        " " +
        end,
    )
    .join(" ");
}

export const probeKey = (p: Probe) => p.kind + ":" + p.name;

export function comparisons(hosts: Host[]) {
  const groups = new Map<string, { h: Host; p: Probe }[]>();
  for (const h of hosts) {
    for (const p of h.stats?.probes ?? []) {
      const key = probeKey(p);
      const rows = groups.get(key) ?? [];
      rows.push({ h, p });
      groups.set(key, rows);
    }
  }
  return [...groups].sort(([, a], [, b]) => b.length - a.length);
}

export type Markers = ReturnType<typeof positions>;
export function connections(
  markers: Markers,
  all: Host[],
  plans: Tweaks["monitorPlans"],
) {
  const byId = new Map(markers.map((m) => [m.h.id, m]));
  const byName = new Map<string, string | null>();
  for (const h of all) byName.set(h.name, byName.has(h.name) ? null : h.id);
  return markers.flatMap(({ h, coords }) =>
    (h.stats?.probes ?? []).flatMap((p) => {
      const id =
        plans?.[h.id]?.destinations?.[probeKey(p)] ?? byName.get(p.name);
      const target = id && byId.get(id);
      if (!target || id === h.id) return [];
      return [{ source: h, p, d: arc(coords, target.coords) }];
    }),
  );
}
