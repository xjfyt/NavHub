import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Connectors from "./connectors";
import { ProjectIcon } from "./ProjectIcon";
import { projectMark } from "./projectMarks";
import { fromSource } from "./draft";

it("集成目录的全部项目及 Docker 来源均使用本地标识", () => {
  const html = renderToStaticMarkup(
    <Connectors
      directory={{ localHosts: [], targets: [], items: [] }}
      onRefresh={vi.fn()}
    />,
  );
  const imgs = Array.from(
    html.matchAll(/<img [^>]*src="([^"]+)"/g),
    (m) => m[1],
  );
  expect(imgs.length).toBe(19);
  expect(new Set(imgs).size).toBe(19);
  for (const src of imgs) {
    expect(src).toMatch(
      /^\/(projects\/[\w-]+\.(?:svg|webp|png)|brands\/docker\.svg|icon\.svg)$/,
    );
  }
});

it("项目匹配只认已知词，任意名称、路径、查询及有歧义的名称不发出请求", () => {
  for (const name of [
    "自建网盘",
    "rediscovery",
    "myimmich",
    "__proto__",
    "constructor",
    "Redis • PostgreSQL",
  ]) {
    expect(
      renderToStaticMarkup(<ProjectIcon name={name} fallback={<b>未知</b>} />),
    ).toBe("<b>未知</b>");
  }
  expect(
    projectMark({
      service: {
        ...fromSource(),
        name: "相册",
        publicUrl: "https://immich.example.com/redis",
      },
    }),
  ).toBeUndefined();
  expect(projectMark({ name: "Uptime Kuma · 监控" })?.id).toBe("uptime-kuma");
  expect(projectMark({ name: "NGINX Proxy Manager" })?.id).toBe(
    "nginx-proxy-manager",
  );
  expect(projectMark({ name: "数据 PostgreSQL 17" })?.id).toBe("postgres");
});

it("容器镜像优先于名称且支持带端口的仓库、标签和 digest", () => {
  expect(
    projectMark({
      name: "immich-db",
      image: "registry.example.org:5000/library/postgres:17@sha256:aa",
    })?.id,
  ).toBe("postgres");
  expect(
    projectMark({ name: "redis-01", image: "myorg/cache:1" }),
  ).toBeUndefined();
  expect(
    projectMark({ image: "ghcr.io/immich-app/immich-server:release" })?.id,
  ).toBe("immich");
  expect(projectMark({ image: "1panel/openresty:1.27" })?.id).toBe("openresty");
});

it("优先使用已绑定的专用类型，检查范围独立，共享只读不根据隐藏目标推断", () => {
  const targets = [
    { kind: "immich", id: "a", label: "A", intervalSecs: 90 },
    { kind: "kuma", id: "b", label: "B", intervalSecs: 90 },
  ];
  const service = {
    ...fromSource(),
    name: "家用相册",
    publicTarget: "a",
    localTarget: "b",
  };
  expect(projectMark({ service, targets })).toBeUndefined();
  expect(projectMark({ service, targets, scope: "external" })?.id).toBe(
    "immich",
  );
  expect(projectMark({ service, targets, scope: "internal" })?.id).toBe(
    "uptime-kuma",
  );
  expect(
    projectMark({
      service: { ...service, canEdit: false },
      targets,
      scope: "internal",
    }),
  ).toBeUndefined();
  expect(
    projectMark({
      service: { ...service, name: "Redis", localTarget: "" },
      targets,
    })?.id,
  ).toBe("immich");
});
