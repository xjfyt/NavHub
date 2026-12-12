// Exercise the real production bundle using an isolated, synthetic workspace.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  preview: { host: "127.0.0.1", port: 0, strictPort: true, proxy: {} },
});
const base = server.resolvedUrls.local[0];
const samples = {
  "/auth/status": {
    authenticated: true,
    appName: "NavHub",
    mustChangePassword: false,
  },
  "/api/me": { id: "test", username: "tester", role: "user" },
  "/api/workspace": {
    groups: [{ id: "g1", name: "我的桌面", ownerId: "test", readOnly: false }],
    icons: [],
    widgets: [],
    iframeWhitelist: [],
    preferences: {
      tweaks: { wallpaperShuffle: false, backgroundMode: "theme" },
      customEngines: [],
      pushedGroupWallpapers: {},
      sidebarOrder: [],
    },
  },
};
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const p = await browser.newPage({
    viewport: { width: 1440, height: 850 },
    locale: "zh-CN",
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(5000);
  const issues = [],
    requests = [],
    writes = [];
  p.on("pageerror", (e) => issues.push(e.message));
  p.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) issues.push(m.text());
  });
  await p.route("**/*", (route) => {
    const r = route.request(),
      path = new URL(r.url()).pathname;
    if (!r.url().startsWith(base)) {
      issues.push("unexpected external request " + path);
      return route.abort();
    }
    if (r.method() !== "GET") {
      const body = r.postDataJSON();
      writes.push(body);
      return route.fulfill({
        json: { id: "w", config: {}, sortOrder: 0, ...body },
      });
    }
    if (/^\/(auth|api)\//.test(path)) {
      requests.push(path);
      return route.fulfill({ json: samples[path] ?? [] });
    }
    return route.continue();
  });
  await p.goto(base);
  const q = (s) => p.locator(s);
  await q(".avatar-btn").waitFor();
  await p.getByText("添加第一个网站", { exact: true }).waitFor();
  await p.mouse.click(1180, 140, { button: "right" });
  await p.getByText("添加小组件...", { exact: true }).click();
  const cards = q(".wcc-preview-card");
  await cards.first().waitFor();
  assert.equal(await cards.count(), 62);
  requests.length = 0;
  const search = p.getByLabel("搜索小组件");
  const aliases = ["WeTab AI", "换算器", "单位转换", "休闲小游戏", "文档处理"];
  for (const name of aliases) {
    await search.fill(name);
    await cards.first().waitFor();
  }
  await search.fill("");
  const ids = await cards.evaluateAll((ns) => ns.map((n) => n.dataset.kind));
  assert.equal(ids.length, 62);
  for (const id of ids) {
    const card = q('article[data-kind="' + id + '"]');
    await card.scrollIntoViewIfNeeded();
    await card
      .locator(".widget-scale-wrap > :not(.widget-tile-fallback)")
      .first()
      .waitFor({ state: "attached" });
    assert.ok((await q(".wcc-pseudo-widget").count()) < 10);
  }
  const open = async (id) => {
    await q('article[data-kind="' + id + '"] .try-tool').click();
    await q(".tool-panel").waitFor();
  };
  const close = async () => {
    await p.keyboard.press("Escape");
    await q(".tool-panel").waitFor({ state: "hidden" });
  };
  const trials = await q("article:has(.try-tool)").evaluateAll((ns) =>
    ns.map((n) => n.dataset.kind),
  );
  assert.equal(trials.length, 45);
  for (const id of trials) {
    const target = q('article[data-kind="' + id + '"]');
    await target.locator(".try-tool").click();
    await q("#widget-detail-title").waitFor();
    await p.waitForFunction(() => {
      const el = document.querySelector("#widget-detail-title")?.parentElement
        ?.nextElementSibling;
      return el && el.firstElementChild && !el.textContent.includes("加载中 …");
    });
    await p.keyboard.press("Escape");
    await q("#widget-detail-title").waitFor({ state: "hidden" });
  }
  await open("text-tools");
  await p.getByLabel("输入内容").fill("A\nB\nA");
  await p.getByRole("button", { name: "去重" }).click();
  assert.equal(await p.getByLabel("输入内容").inputValue(), "A\nB");
  await close();
  await open("crypto");
  await p.getByLabel("输入内容").fill("abc");
  await p.getByRole("button", { name: "计算 SHA-256" }).click();
  assert.equal(
    await q(".tool-panel output").innerText(),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  await close();
  await open("charts");
  const download = p.waitForEvent("download");
  await p.getByRole("button", { name: "导出 SVG" }).click();
  assert.equal((await download).suggestedFilename(), "charts.svg");
  await close();
  await open("id-photo");
  await q('.tool-panel input[type="file"]').setInputFiles(
    "public/navigation.png",
  );
  await q(".tool-panel canvas").waitFor();
  await p.waitForFunction(
    () => document.querySelector(".tool-panel canvas")?.width === 295,
  );
  await close();
  assert.deepEqual(
    requests.filter(
      (path) =>
        path.startsWith("/api/widgets/") ||
        path.startsWith("/api/services") ||
        path.includes("healthz") ||
        path.includes("readyz"),
    ),
    [],
  );
  assert.deepEqual(writes, []);
  await search.fill("思维导图");
  await cards.first().getByRole("button", { name: "大", exact: true }).click();
  await p.getByRole("button", { name: "添加思维导图" }).click();
  await q(".nav-grid .toolkit").first().waitFor();
  assert.equal(writes[0].widget, "mind-map");
  assert.equal(writes[0].wSpan, 12);
  assert.equal(writes[0].groupId, "g1");
  await q(".nav-grid .toolkit").first().click();
  await q(".tool-panel svg").first().waitFor();
  // Empty primary, valid alternative. Preview guards must not mask a live failure.
  samples["/api/workspace"].widgets = [
    {
      id: "w-news",
      groupId: "g1",
      widget: "news",
      config: {},
      sortOrder: 1,
      wSpan: 6,
      wRow: 6,
    },
  ];
  samples["/api/widgets/feeds/top"] = {
    source: "top",
    data: null,
    stale: false,
    fetchedAt: null,
  };
  samples["/api/widgets/feeds/hn"] = {
    source: "hn",
    data: [{ title: "备用来源测试", url: "https://example.org/", time: null }],
    stale: false,
    fetchedAt: 1767225600,
  };
  await p.reload();
  await p.getByText("备用来源测试", { exact: true }).waitFor();
  await q(".feed-head").getByText("Hacker News", { exact: true }).waitFor();
  assert.deepEqual(issues, []);
  console.log(
    "62 previews, 45 trials, search, text, SHA-256, SVG, photo, sizing, add and expand OK",
  );
} finally {
  await browser?.close();
  await server.close();
}
