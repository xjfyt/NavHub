import { describe, expect, it } from "vitest";
import { demoRequest } from "./fixtures";
import type { Directory } from "../services/api";
import type { Alert } from "../services/monitor/incidents";
import type { Host } from "../services/monitor/data";
import type { HistoryData } from "../services/monitor/series";

describe("Pages service fixtures", () => {
  it("uses reserved addresses and only serves known services", () => {
    const dir = demoRequest("/api/services", "GET") as Directory;
    expect(dir.items).toHaveLength(9);
    for (const s of dir.items) {
      for (const url of [s.publicUrl, s.localUrl])
        expect(new URL(url).hostname.endsWith(".invalid")).toBe(true);
      expect(
        demoRequest("/api/services/" + s.id + "/history", "GET"),
      ).toBeDefined();
    }
    for (const path of [
      "/api/services/unknown/history",
      "/api/admin/fleet/unknown/trends?hours=24",
      "/api/admin/users",
      "/auth/login",
      "/api/services/discovery",
    ])
      expect(demoRequest(path, "GET")).toBeUndefined();
    for (const method of ["POST", "PUT", "PATCH", "DELETE"])
      expect(demoRequest("/api/services", method)).toBeUndefined();
  });
  it("includes samples for hosts and backup runs", () => {
    const { devices } = demoRequest("/api/admin/fleet", "GET") as {
      devices: Host[];
    };
    expect(devices).toHaveLength(4);
    for (const d of devices) {
      const trends = demoRequest(
        "/api/admin/fleet/" + d.id + "/trends?hours=168",
        "GET",
      ) as HistoryData;
      expect(trends.slots * trends.step).toBe(168 * 3600);
      expect(
        (d.kind === "backup" ? trends.runs : trends.samples).length,
      ).toBeGreaterThan(0);
    }
  });
  it("only acknowledges fictional alerts", () => {
    const base = "/api/admin/monitor/alerts";
    expect(demoRequest(base + "/unknown/ack", "POST")).toBeUndefined();
    const [a] = demoRequest(base, "GET") as Alert[];
    expect(demoRequest(base + "/" + a.id + "/ack", "POST", 123)).toBeNull();
    expect((demoRequest(base, "GET") as Alert[])[0].acknowledgedAt).toBe(123);
  });
});
