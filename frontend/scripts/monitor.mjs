// Desktop regression with synthetic services, offline locally served project icons and an in-memory inbox.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
const now = Math.floor(Date.now() / 1000);
const names = [
  "Grafana",
  "PostgreSQL",
  "Redis",
  "RustFS",
  "Jellyfin",
  "Immich",
  "Headscale",
  "OpenList",
];
const targets = names.map((name, i) => ({
  id: "tls" + i,
  label: "入口 " + (i + 1),
  intervalSecs: 60,
  kind: "https",
  tls: true,
}));
const items = names.map((name, i) => ({
  id: "s" + i,
  name,
  category: "Lab",
  description: "",
  canEdit: true,
  shared: false,
  shareLocal: false,
  maintenance: false,
  publicUrl: "https://example.org/",
  localUrl: "",
  publicTarget: targets[i].id,
  localTarget: "",
  external: {
    scope: "external",
    state: "up",
    checkedAt: now,
    latencyMs: i * 5 + 10,
    httpStatus: 200,
    certDays: i * 12 + 1,
    certExpiresAt: now + (i * 12 + 1) * 86400 + 3600,
    reason: "",
    metrics: {},
  },
  internal: null,
}));
const events = names.map((name, i) => ({
  id: "alert" + i,
  name,
  source: "service",
  sourceId: "s" + i,
  kind: i === 0 ? "certificate" : "down",
  startedAt: now - i * 1800,
  urgent: true,
  muted: false,
  endedAt: i > 2 ? now - 1000 : null,
  acknowledgedAt: i === 2 ? now - 1200 : null,
  containers: [],
  drives: [],
}));
const fixtures = {
  "/auth/status": {
    authenticated: true,
    appName: "NavHub",
    passwordEnabled: true,
    mustChangePassword: false,
  },
  "/api/me": {
    id: "1",
    displayName: "测试",
    username: "admin",
    role: "superadmin",
    hasPassword: true,
  },
  "/api/workspace": {
    groups: [
      {
        id: "group",
        name: "测试",
        icon: "grid",
        ownerId: "1",
        sortOrder: 0,
        readOnly: false,
      },
    ],
    icons: [],
    widgets: [],
    guest: false,
    iframeWhitelist: [],
    preferences: {
      tweaks: { wallpaperShuffle: false, backgroundMode: "theme" },
      customEngines: [],
      pushedGroupWallpapers: {},
      sidebarOrder: [],
    },
  },
  "/api/services": { items, targets, localHosts: [] },
  "/api/admin/fleet": { devices: [], events: [] },
  "/api/admin/monitor/alerts": events,
};
const server = await preview({
  preview: { host: "127.0.0.1", port: 0, strictPort: true, proxy: {} },
});
const base = server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1440, height: 920 },
  });
  p.setDefaultTimeout(6000);
  const issues = [],
    posts = [];
  p.on("pageerror", (e) => issues.push(e.message));
  p.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) issues.push(m.text());
  });
  await p.route("**/*", (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname;
    if (!req.url().startsWith(base)) return r.abort();
    if (path.endsWith("/history"))
      return r.fulfill({
        json: { samples: [], uptime24h: null, uptime7d: null, uptime30d: null },
      });
    if (req.method() !== "GET") {
      posts.push(path);
      if (path === "/api/admin/monitor/alerts/alert0/ack")
        events[0].acknowledgedAt = now;
      return r.fulfill({ status: 204 });
    }
    if (/^\/(auth|api)\//.test(path))
      return r.fulfill({ json: fixtures[path] ?? [] });
    return r.continue();
  });
  const button = (name) => p.getByRole("button", { name, exact: true });
  await p.goto(base);
  await button("服务中心").click();
  await button("监控面板").click();
  await button("证书").click();
  await p.locator(".ops-cert").first().waitFor();
  assert.equal(await p.locator(".ops-cert img").count(), names.length);
  const assets = readdirSync("public/projects").filter((f) =>
    /\.(svg|png|webp)$/.test(f),
  );
  await p.evaluate(
    async (files) =>
      Promise.all(
        files.map(async (file) => {
          const icon = new Image();
          icon.src = "/projects/" + file;
          await icon.decode();
          if (!icon.naturalWidth) throw Error(file);
        }),
      ),
    assets,
  );
  if (process.env.NAVHUB_CERT_SHOT) {
    await p.mouse.move(3, 3);
    await p.waitForTimeout(500);
    await p
      .locator(".wb-window")
      .screenshot({ path: process.env.NAVHUB_CERT_SHOT });
  }
  await p.locator(".ops-filters").getByText("紧急").click();
  assert.equal(await p.locator(".ops-cert").count(), 1);
  await button("告警").click();
  await button("确认告警 Grafana 证书即将到期").click();
  await p
    .locator(".ops-incident")
    .first()
    .getByText("已确认", { exact: true })
    .waitFor();
  await p.locator(".ops-filters").getByText("已结束").click();
  assert.equal(await p.locator(".ops-incident").count(), 5);
  assert.deepEqual(posts, ["/api/admin/monitor/alerts/alert0/ack"]);
  assert.deepEqual(issues, []);
  console.log(
    "Certificates, inbox acknowledgement and history OK,",
    assets.length,
    "bundled project assets decoded",
  );
} finally {
  await browser?.close();
  await server.close();
}
