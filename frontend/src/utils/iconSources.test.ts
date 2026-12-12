import { describe, it, expect } from "vitest";
import {
  normalizeSiteUrl,
  siteOrigin,
  mergeFaviconCandidates,
  pickPreferredFavicon,
  safeHttpUrl,
  resolveSiteLink,
} from "./iconSources";

describe("safeHttpUrl", () => {
  it("接受 http/https 绝对地址", () => {
    expect(safeHttpUrl("https://example.com")).toBe("https://example.com/");
    expect(safeHttpUrl("http://example.com/path")).toBe(
      "http://example.com/path",
    );
  });

  it("为缺省 scheme 的站点补 https", () => {
    expect(safeHttpUrl("example.com")).toBe("https://example.com/");
  });

  it("拒绝 javascript: 伪协议(存储型 XSS)", () => {
    expect(safeHttpUrl("javascript:alert(document.cookie)")).toBeNull();
    expect(safeHttpUrl("javascript://%0aalert(1)")).toBeNull();
    expect(safeHttpUrl("  JavaScript:alert(1)  ")).toBeNull();
  });

  it("拒绝 data: / vbscript: / file: 等危险协议", () => {
    expect(safeHttpUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeHttpUrl("vbscript:msgbox(1)")).toBeNull();
    expect(safeHttpUrl("file:///etc/passwd")).toBeNull();
  });

  it("空值返回 null", () => {
    expect(safeHttpUrl("")).toBeNull();
    expect(safeHttpUrl("   ")).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });
});

describe("resolveSiteLink (A11Y-1: 站点磁贴 → 真实 <a> 链接属性)", () => {
  it("合法 http/https → 返回规范化 href", () => {
    expect(resolveSiteLink("https://example.com", { newTab: true })?.href).toBe(
      "https://example.com/",
    );
    expect(resolveSiteLink("example.com", { newTab: true })?.href).toBe(
      "https://example.com/",
    );
  });

  it("新标签页 → target=_blank + rel=noopener noreferrer", () => {
    const link = resolveSiteLink("https://example.com", { newTab: true });
    expect(link).not.toBeNull();
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toBe("noopener noreferrer");
  });

  it("当前标签页 → 不带 target,也不带 rel", () => {
    const link = resolveSiteLink("https://example.com", { newTab: false });
    expect(link).not.toBeNull();
    expect(link?.href).toBe("https://example.com/");
    expect(link?.target).toBeUndefined();
    expect(link?.rel).toBeUndefined();
  });

  it("默认未指定偏好时沿用「新标签页」(保持改造前行为)", () => {
    const link = resolveSiteLink("https://example.com");
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toBe("noopener noreferrer");
  });

  it("SEC-9: javascript: / data: / 危险协议 → null(渲染为禁用态,绝不输出不安全 href)", () => {
    expect(resolveSiteLink("javascript:alert(1)", { newTab: true })).toBeNull();
    expect(
      resolveSiteLink("data:text/html,<script>alert(1)</script>", {
        newTab: false,
      }),
    ).toBeNull();
    expect(resolveSiteLink("vbscript:msgbox(1)")).toBeNull();
  });

  it("空 / null / # 占位 → null", () => {
    expect(resolveSiteLink("")).toBeNull();
    expect(resolveSiteLink("   ")).toBeNull();
    expect(resolveSiteLink(null)).toBeNull();
    expect(resolveSiteLink(undefined)).toBeNull();
    expect(resolveSiteLink("#")).toBeNull();
  });
});

describe("mergeFaviconCandidates", () => {
  it("丢掉首字母占位，只保留真实图标", () => {
    const merged = mergeFaviconCandidates([
      { url: "/api/favicon?url=auth.example&sz=128", source: "首字母占位" },
      { url: "https://cdn.example/favicon.png", source: "HTML解析" },
      { url: "https://cdn.example/favicon.png", source: "重复" },
    ]);
    expect(merged).toEqual([
      { url: "https://cdn.example/favicon.png", source: "HTML解析" },
    ]);
    expect(pickPreferredFavicon(merged)).toBe(
      "https://cdn.example/favicon.png",
    );
  });

  it("没有真实图标时不选占位", () => {
    const merged = mergeFaviconCandidates([
      { url: "/api/favicon?url=auth.example&sz=128", source: "首字母占位" },
    ]);
    expect(merged).toEqual([]);
    expect(pickPreferredFavicon(merged)).toBeNull();
  });
});

describe("站点图标自动识别", () => {
  it("保存完整网址，请求图标只发协议、主机和端口", () => {
    expect(normalizeSiteUrl(" docs.example.com:8443/a?key=secret#ref ")).toBe(
      "https://docs.example.com:8443/a?key=secret#ref",
    );
    expect(siteOrigin(" docs.example.com:8443/a?key=secret#ref ")).toBe(
      "https://docs.example.com:8443",
    );
    expect(siteOrigin("//www.example.com/home")).toBe(
      "https://www.example.com",
    );
    expect(siteOrigin("http://10.0.0.2:8080/web")).toBe("http://10.0.0.2:8080");
    expect(siteOrigin("https://[2001:db8::1]:8443/page")).toBe(
      "https://[2001:db8::1]:8443",
    );
  });

  it("不向图标服务发送用户凭据、其他协议或不完整链接", () => {
    for (const value of [
      "",
      "https://",
      "file:///local",
      "ftp://example.com",
      "javascript:alert(1)",
      "https://user:pw@example.org/",
    ]) {
      expect(siteOrigin(value)).toBeNull();
    }
  });

  it("保留本地品牌与带有效摘要的代理图标，丢弃占位和无效来源", () => {
    const asset = "/api/favicon?url=example.com&sz=128&asset=" + "a".repeat(64);
    const candidates = [
      { url: "/brands/github.svg", source: "品牌图标" },
      { url: asset, source: "站点图标" },
    ];
    expect(
      mergeFaviconCandidates([
        ...candidates,
        { url: asset, source: "重复" },
        {
          url: "/api/favicon?url=example.com&asset=invalid",
          source: "无效摘要",
        },
        { url: "javascript:void(0)", source: "无效来源" },
      ]),
    ).toEqual(candidates);
    expect(pickPreferredFavicon(candidates, asset)).toBe(asset);
    expect(pickPreferredFavicon(candidates.slice(1), candidates[0].url)).toBe(
      asset,
    );
  });
});
