import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Connectors from "./index";

it("显示数据库与对象存储的只读目标模板，按专用类型标记配置", () => {
  const html = renderToStaticMarkup(
    <Connectors
      directory={{
        localHosts: [],
        items: [],
        targets: [
          { id: "db", kind: "postgres", label: "内部数据", intervalSecs: 60 },
          { id: "store", kind: "rustfs", label: "对象存储", intervalSecs: 60 },
          { id: "plain", kind: "http", label: "普通站点", intervalSecs: 60 },
        ],
      }}
      onRefresh={vi.fn()}
    />,
  );
  expect(html).toContain("postgres-exporter:9187/metrics");
  expect(html).toContain("redis-exporter:9121/metrics");
  expect(html).toContain("rustfs:9000/health/ready");
  expect(html).toContain("otel-collector:8889/metrics");
  expect(html.match(/conn-configured/g)).toHaveLength(2);
  expect(html).not.toContain("普通站点");
});
