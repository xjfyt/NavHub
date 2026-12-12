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
