import { describe, it, expect } from "vitest";
import { health, bytes, plot, total, uptime, type Host } from "./data";

describe("主机监控", () => {
  it("没有配置检查不算健康，已停止的容器不沿用旧状态", () => {
    const c = { name: "web", state: "running" as const };
    expect(health(c).color).toBe("quiet");
    expect(health({ ...c, health: "healthy" }).color).toBe("ok");
    expect(health({ ...c, health: "unhealthy" }).color).toBe("bad");
    expect(health({ ...c, state: "exited", health: "healthy" }).label).toBe(
      "已停止",
    );
  });
  it("合计排除过期样本，0 和缺失分开", () => {
    const hosts = [
      { state: "ok", stats: { rxBps: 0 } },
      { state: "overdue", stats: { txBps: 1024, rxBps: 512 } },
      { state: "warning", stats: {} },
    ] as Host[];
    expect(total(hosts, "rxBps")).toBe(0);
    expect(total(hosts, "txBps")).toBeNull();
    expect(bytes(1024, true)).toBe("1.0 KiB/s");
    expect(bytes(undefined, true)).toBe("—");
    expect(uptime(90000)).toBe("1 天 1 小时");
  });
  it("按上报时间分布，跨过逾期、缺失值断线，单点可见", () => {
    const points = [0, 15, 30, 150, 165, 180].map((at, i) => ({
      at,
      cpu: 1,
      rxBps: i === 4 ? null : i,
    }));
    expect(plot(points, "rxBps", 5, 60).map((p) => p?.start)).toEqual([
      true,
      false,
      false,
      true,
      undefined,
      true,
    ]);
    expect(plot(points.slice(0, 1), "rxBps", 0, 60)[0]).toEqual({
      start: true,
      x: 318,
      y: 59,
    });
    expect(plot(points, "txBps", 0, 60).every((p) => p === null)).toBe(true);
  });
});
