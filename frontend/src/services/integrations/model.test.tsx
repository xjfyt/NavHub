import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { Snapshot } from "./index";
import { beijingHour, example } from "./model";
describe("运维自动化", () => {
  it("区分零值和无样本", () => {
    const html = renderToStaticMarkup(
      <Snapshot data={{ ...example().summary, peakCpu: 0, peakDisk: null }} />,
    );
    expect(html).toContain(">0%</span>");
    expect(html).toContain("无样本");
    expect(html).toContain("81%");
  });
  it("北京时间跨越 UTC 日期边界", () => {
    expect(beijingHour(16)).toBe("00:00");
    expect(beijingHour(15)).toBe("23:00");
  });
});
