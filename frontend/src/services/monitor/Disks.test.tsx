import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Disks, type Drive } from "./Disks";
import { type Host } from "./data";

const nvme: Drive = {
  name: "cache",
  sampledAt: Math.floor(Date.now() / 1000),
  protocol: "nvme",
  passed: true,
  spare: 88,
  spareThreshold: 10,
  temperature: 0,
  hours: 0,
  wear: 0,
  mediaErrors: 0,
};
function panel(drives?: Drive[], state = "ok") {
  const h = {
    id: "1",
    name: "主机",
    disk: 24,
    lastSeen: nvme.sampledAt,
    state,
    stats: { drives },
  } as Host;
  return renderToStaticMarkup(<Disks hosts={[h]} />);
}
describe("磁盘健康", () => {
  it("容量不能替代 SMART 健康状态", () => {
    expect(panel()).toContain("磁盘健康未知");
    expect(panel()).not.toContain("通过");
    expect(panel([{ ...nvme, passed: undefined }])).toContain("SMART 未知");
  });
  it("零值照常显示，已过期的 SMART 不能计为通过", () => {
    const html = panel([nvme]);
    expect(html).toContain("0 °C");
    expect(html).toContain("0 h");
    expect(html).toContain("1 通过");
    expect(panel([nvme], "overdue")).toContain("已过期");
    expect(
      panel([{ ...nvme, sampledAt: nvme.sampledAt - 1000 }]),
    ).not.toContain("1 通过");
  });
  it("明确异常优先，磨损量不截断，介质错误和备用空间不足提醒关注", () => {
    expect(panel([{ ...nvme, criticalWarning: 3 }])).toContain("严重警告 0x03");
    expect(panel([{ ...nvme, passed: false }])).toContain("1 异常");
    expect(panel([{ ...nvme, wear: 113 }])).toContain("113%");
    for (const change of [{ mediaErrors: 1 }, { spare: 5 }, { wear: 110 }]) {
      expect(panel([{ ...nvme, ...change }])).toContain("1 需关注");
    }
  });
});
