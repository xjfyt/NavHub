// Two independent profiles against a local, synthetic preferences API.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
const server = await preview({
  build: { outDir: process.env.NAVHUB_TEST_DIST || "dist" },
  preview: { host: "127.0.0.1", port: 0, strictPort: true, proxy: {} },
});
const base = server.resolvedUrls.local[0];
const preferences = {
  ownerId: "owner",
  customEngines: [],
  sidebarOrder: [],
  pushedGroupWallpapers: {},
  tweaks: { backgroundMode: "theme", wallpaperShuffle: false },
};
const fixtures = {
  "/auth/status": { authenticated: true, appName: "NavHub" },
  "/api/me": {
    id: "owner",
    username: "user",
    role: "user",
    serviceCenterAllowed: false,
  },
  "/api/workspace": {
    groups: [{ id: "home", name: "主页", ownerId: "owner", readOnly: false }],
    icons: [],
    widgets: [],
    iframeWhitelist: [],
    preferences,
  },
};
let browser;
const errors = [],
  writes = [];
let wrongSession = false;
async function profile() {
  const page = await browser.newPage({
    locale: "zh-CN",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/*", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!request.url().startsWith(base)) {
      errors.push(path);
      return route.abort();
    }
    if (path === "/api/me/preferences") {
      if (request.method() === "PATCH") {
        const patch = request.postDataJSON();
        writes.push(patch);
        Object.assign(preferences.tweaks, patch.tweakDelta);
        for (const key of patch.removeTweaks) delete preferences.tweaks[key];
      }
      return route.fulfill({
        json: wrongSession ? { ownerId: "other", tweaks: {} } : preferences,
      });
    }
    if (/^\/(auth|api)\//.test(path))
      return route.fulfill({ json: fixtures[path] ?? [] });
    return route.continue();
  });
  await page.goto(base);
  await page.getByText("添加第一个网站", { exact: true }).waitFor();
  await page.mouse.click(1100, 140, { button: "right" });
  await page.getByText("编辑主页", { exact: true }).click();
  await page.getByRole("button", { name: "桌面场景", exact: true }).click();
  return page;
}
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const a = await profile(),
    b = await profile();
  preferences.tweaks.monitorBoard = { home: true };
  const press = (page, name) =>
    page.getByRole("button", { name, exact: true }).click();
  await press(a, "深海 · 专注");
  const response = a.waitForResponse(
    (r) =>
      r.url().endsWith("/api/me/preferences") &&
      r.request().method() === "PATCH",
  );
  await press(a, "保存并切换");
  await response;
  assert.equal(writes.length, 1);
  assert.equal(writes[0].ownerId, "owner");
  assert.equal(writes[0].tweaks, undefined);
  assert.ok(writes[0].tweakDelta.activeScene.startsWith("scene/"));
  assert.equal(writes[0].tweakDelta.monitorBoard, undefined);
  await press(b, "立即同步");
  const active = b.locator('.scene-choice[aria-pressed="true"]');
  await active.filter({ hasText: "深海 · 专注" }).waitFor();
  assert.equal(await b.locator(".shortcut-dock").count(), 0);
  wrongSession = true;
  await press(b, "立即同步");
  await b.getByText("同步失败，请检查网络和登录状态").first().waitFor();
  assert.match(await active.innerText(), /深海/);
  assert.deepEqual(errors, []);
  console.log("Two-profile sync, changed fields, and session isolation OK");
} finally {
  await browser?.close();
  await server.close();
}
