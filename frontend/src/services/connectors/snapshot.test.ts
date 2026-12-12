import { it, expect } from "vitest";
import { parseSnapshot } from "./snapshot";

const item = { app: "Redis", category: "缓存", status: "Up 5 minutes" };
it("separates containers with the same name on different hosts and counts Docker checks", () => {
  const [web, lab] = parseSnapshot({
    "web/cache": item,
    "lab/cache": { ...item, status: "Up an hour (healthy)" },
    "lab/cache2": { ...item, status: "Up 1 minute (unhealthy)" },
    "lab/cache3": { ...item, status: "Up 6 seconds (health: starting)" },
    "lab/cache4": { ...item, status: "Up 6 seconds (Paused)" },
  });
  expect(web.host).toBe("web");
  expect(web.rows[0]).toMatchObject({ name: "cache", health: "none" });
  expect(lab.host).toBe("lab");
  expect(lab.counts).toEqual({
    none: 0,
    healthy: 1,
    unhealthy: 1,
    starting: 1,
    unknown: 1,
  });
  expect(parseSnapshot({})).toEqual([]);
});
it("rejects mappings, service manifests and malformed or oversized snapshots", () => {
  for (const bad of [
    [],
    null,
    { version: 1, items: [] },
    { "web/cache": { app: "Redis", localUrl: "", publicUrl: "" } },
    { "bad/name/x": item },
    { "lab/db": { ...item, status: "" } },
    { "lab/db": { ...item, app: "a\n" } },
    { "lab/db": { ...item, category: "x".repeat(129) } },
    { "lab/db": { ...item, token: "secret" } },
    Object.fromEntries(
      Array.from({ length: 2049 }, (_, index) => ["lab/c" + index, item]),
    ),
  ])
    expect(() => parseSnapshot(bad)).toThrow();
});
