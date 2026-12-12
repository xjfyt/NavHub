import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Insights } from "./Insights";
import type { Service, Sample } from "./api";

const sample: Sample = {
  scope: "external",
  state: "up",
  checkedAt: 1797012930,
  latencyMs: 17,
  httpStatus: 200,
  certDays: null,
  reason: "",
  metrics: {},
};
const service: Service = {
  id: "photo",
  name: "相册",
  description: "",
  publicUrl: "https://album.example.org",
  localUrl: "",
  category: "家庭",
  publicTarget: "public",
  localTarget: "",
  shared: true,
  shareLocal: false,
  maintenance: false,
  external: sample,
  internal: null,
  canEdit: true,
};
function show(...items: Service[]) {
  return renderToStaticMarkup(
    <Insights
      directory={{ items, localHosts: [], targets: [] }}
      network="external"
      title="家庭影音"
      select={vi.fn()}
    />,
  );
}
it("distinguishes empty, untracked and paused services from successful checks", () => {
  expect(show()).toContain("空间暂无服务");
  const html = show(
    { ...service, external: null },
    { ...service, id: "docs", maintenance: true },
  );
  expect(html).toContain("暂无有效检查");
  expect(html).not.toMatch(/当前检查正常|17 ms/);
});
it("allows inspecting successful checks without exposing read-only latency", () => {
  const html = show(service, {
    ...service,
    id: "docs",
    canEdit: false,
    external: { ...sample, latencyMs: 49 },
  });
  expect(html).toContain("当前检查正常");
  expect(html).toContain("2 / 2");
  expect(html).toContain("17 ms");
  expect(html).not.toMatch(/49 ms|按级别筛选/);
});
it("counts distinct affected services separately from issue levels", () => {
  const html = show({
    ...service,
    external: { ...sample, state: "down", httpStatus: 502, certDays: 8 },
  });
  expect(html).toContain("有 1 项服务需要查看");
  expect(html).toContain("按级别筛选");
  expect(html).toContain("HTTP 502");
  expect(html).toContain("证书剩余 8 天");
  expect(html).toContain("导出摘要");
});
it("never includes restricted details in issues or totals", () => {
  const html = show({
    ...service,
    canEdit: false,
    external: { ...sample, state: "unknown", reason: "私有诊断", certDays: 8 },
  });
  expect(html).toContain("外网待确认");
  expect(html).not.toMatch(/私有诊断|证书|17 ms/);
});
