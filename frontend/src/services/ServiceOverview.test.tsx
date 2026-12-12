import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ServiceOverview } from "./ServiceOverview";
import type { Network, Sample, Service } from "./api";

const external: Sample = {
  scope: "external",
  state: "down",
  checkedAt: 1797012930,
  latencyMs: 261,
  httpStatus: 502,
  certDays: 12,
  reason: "上游连接异常",
  metrics: { 相册: "27 个" },
};
const internal: Sample = {
  ...external,
  scope: "internal",
  state: "up",
  httpStatus: 200,
  latencyMs: 8,
  reason: "",
  metrics: {},
  certDays: null,
};
const item: Service = {
  id: "s1",
  name: "家庭相册",
  description: "共享影像",
  publicUrl: "https://album.test",
  localUrl: "https://home.test",
  category: "影音",
  publicTarget: "web",
  localTarget: "",
  canEdit: true,
  maintenance: false,
  shared: true,
  shareLocal: true,
  external,
  internal: null,
};
function show(
  items: Service[],
  network: Network = "external",
  admin = false,
  initialSelection = "",
) {
  const action = vi.fn();
  return renderToStaticMarkup(
    <ServiceOverview
      {...{
        directory: {
          items,
          targets: [
            { id: "web", kind: "http", label: "反向代理", intervalSecs: 120 },
          ],
          localHosts: [],
        },
        initialSelection,
        onNetwork: action,
        onCreate: action,
        onEdit: action,
        onDelete: action,
        onCheck: action,
        onRefresh: action,
        network,
        admin,
        refreshing: false,
      }}
    />,
  );
}
describe("服务中心视图", () => {
  it("未添加任何服务时提供唯一的新建按钮", () => {
    const html = show([]);
    expect(html).toContain("添加第一个服务");
    expect(html.match(/添加服务/g)).toHaveLength(1);
    expect(html).not.toContain("svc-tile");
  });
  it("外网异常且内网可用时，两个读数、证书和指标独立展示", () => {
    const html = show([{ ...item, internal, localTarget: "lan" }], "internal");
    expect(html).toContain("外网不可用，内网检查正常");
    expect(html).toContain("HTTP 502");
    expect(html).toContain("8 ms");
    expect(html).toContain("证书剩余 12 天");
    expect(html).toContain("27 个");
    expect(html).toContain("反向代理");
    expect(html).toContain("立即检查");
    expect(html).toContain('href="https://home.test"');
    expect(html).not.toContain('href="https://album.test"');
    expect(html).not.toContain("100%");
  });
  it("共享只读服务在后台也不渲染管理控件和诊断信息", () => {
    const html = show([{ ...item, canEdit: false }], "external", true);
    expect(html).toContain("共享 · 只读");
    expect(html).toContain("打开外网");
    expect(html).toContain('data-health="down"');
    expect(html).not.toMatch(
      /上游连接异常|27 个|反向代理|HTTP 502|证书剩余|261 ms|编辑服务|删除服务|立即检查|svc-history/,
    );
  });
  it("维护优先，无法手动重检", () => {
    const html = show([{ ...item, maintenance: true }]);
    expect(html).toContain("维护中，已暂停检查");
    expect(html).not.toContain('data-health="down"');
    expect(html).toMatch(/<button class="svc-btn" disabled="">[^]*?立即检查/);
  });
  it("内网专属服务不暴露外网访问按钮，也不把未绑定解释成故障", () => {
    const html = show([
      { ...item, publicUrl: "", external: null, publicTarget: "" },
    ]);
    expect(html).toContain("仅支持内网访问");
    expect(html).toContain('data-health="none"');
    expect(html).not.toMatch(/href=|立即检查|svc-history/);
  });
  it("后台已撤回监控目标时展示原因而非虚构时间", () => {
    const html = show([
      {
        ...item,
        external: {
          ...external,
          checkedAt: 0,
          state: "unknown",
          reason: "监控目标已移除",
        },
      },
    ]);
    expect(html).toContain("监控目标已移除");
    expect(html).not.toMatch(/HTTP 502|01\/01/);
    expect(html).toContain("1 项需关注");
  });
  it("新增服务后定位到相应页，可用服务的临期证书也进入关注范围", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({
      ...item,
      id: String(i),
      name: "入口" + i,
      external: {
        ...external,
        state: "up" as const,
        httpStatus: 200,
        certDays: i === 6 ? 14 : 30,
      },
    }));
    const html = show(items, "external", false, "6");
    expect(html).toContain("入口6");
    expect(html).not.toContain("入口0");
    expect(html).toContain("证书剩余 14 天");
    expect(html).toContain("1 项需关注");
  });
  it("只渲染当前页的卡片", () => {
    const html = show(
      Array.from({ length: 7 }, (_, i) => ({
        ...item,
        id: String(i),
        name: "服务-" + i,
      })),
    );
    expect(html.match(/class="svc-tile"/g)).toHaveLength(6);
    expect(html).toContain('aria-label="下一页"');
    expect(html).not.toContain("服务-6");
  });
});
