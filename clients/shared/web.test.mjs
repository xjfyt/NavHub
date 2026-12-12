// Run after npm run build in frontend/. All traffic stays inside the test context.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { startFixture } from "./fixture.mjs";

const require = createRequire(
  new URL("../../frontend/package.json", import.meta.url),
);
const { chromium } = require("playwright-core");
const { preview } = await import(require.resolve("vite"));
const root = fileURLToPath(new URL("../../frontend/", import.meta.url));
const workspace = {
  guest: true,
  widgets: [],
  iframeWhitelist: [],
  preferences: {
    customEngines: [],
    pushedGroupWallpapers: {},
    sidebarOrder: [],
    tweaks: { iconOpen: "current", dockEnabled: true },
  },
  groups: [
    {
      id: "demo",
      name: "测试分类",
      icon: "grid",
      sortOrder: 0,
      readOnly: true,
    },
  ],
  icons: [
    {
      id: "article",
      groupId: "demo",
      name: "测试文章",
      url: "https://article.test/",
      sortOrder: 0,
      size: "sq",
      color: 0,
      isFolder: false,
      iframePreview: false,
      folderItems: [],
      readOnly: true,
    },
  ],
};

test("fixture isolates navigation and serves an HttpOnly session", async (t) => {
  const site = await startFixture(0, 0);
  t.after(site.close);
  const response = await fetch(site.home + "/toggle", {
    method: "POST",
    redirect: "manual",
  });
  assert.equal(response.status, 303);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  const status = await fetch(site.home + "/auth/status", {
    headers: { cookie: cookie.split(";")[0] },
  });
  assert.equal((await status.json()).authenticated, true);
  assert.equal(
    (await fetch(site.other + "/redirect")).headers.get("x-frame-options"),
    "DENY",
  );
  assert.equal((await fetch(site.home + "/unavailable")).status, 503);
  assert.equal((await fetch(site.home + "/away")).url, site.other + "/article");
});

test("web and app navigation, responsive layout and explicit SSO", async (t) => {
  await readFile(root + "dist/index.html");
  const server = await preview({
    root,
    configFile: false,
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const home = server.resolvedUrls.local[0];
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  t.after(() => browser.close());
  for (const mode of ["legacy", "browser", "android"]) {
    const app = mode !== "browser";
    const ctx = await browser.newContext({
      locale: "zh-CN",
      serviceWorkers: "block",
      hasTouch: true,
      userAgent:
        "Mozilla/5.0 AppleWebKit/537.36 Chrome/142.0.0.0 Safari/537.36" +
        (app ? " NavHubClient/1.0" : "") +
        (mode === "android" ? " NavHubWebSSO/1" : ""),
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const auth = {
      authenticated: false,
      passwordEnabled: true,
      ssoEnabled: true,
      appName: "NavHub",
    };
    let data = workspace;
    await ctx.route("**/*", (r) => {
      const url = r.request().url();
      if (!url.startsWith(home))
        return r.fulfill({
          contentType: "text/html",
          body: "<title>Article</title>",
        });
      const path = new URL(url).pathname;
      if (path === "/api/workspace") return r.fulfill({ json: data });
      if (path === "/auth/status") return r.fulfill({ json: auth });
      if (path === "/auth/login") {
        errors.push("Unexpected silent login");
        return r.abort();
      }
      return r.continue();
    });
    if (app)
      await page.addInitScript(() =>
        localStorage.setItem("navhub_sso_hint", "1"),
      );
    await page.goto(home + "#navhub-login");
    const tile = page.locator('a.tile[href="https://article.test/"]').first();
    await tile.waitFor();
    assert.equal(await tile.getAttribute("target"), app ? "_blank" : null);
    if (mode === "android") {
      const signIn = page.locator(".nh-login-btn");
      await signIn.waitFor();
      assert.match(await signIn.innerText(), /SSO/);
      assert.doesNotMatch(
        await page.locator(".nh-login-card").innerText(),
        /系统浏览器/,
      );
      assert.deepEqual(errors, []);
      const login = page.waitForRequest(
        (r) => new URL(r.url()).pathname === "/auth/login",
      );
      await signIn.tap();
      const request = new URL((await login).url());
      assert.equal(request.origin, new URL(home).origin);
      assert.notEqual(request.searchParams.get("prompt"), "none");
      await ctx.close();
      continue;
    }
    if (app) {
      await page.locator("#LoginScreen0").waitFor();
      assert.equal(page.url(), home);
      assert.equal(
        await page.locator(".nh-login-server").innerText(),
        new URL(home).host,
      );
      await page.setViewportSize({ width: 710, height: 320 });
      await page.locator("#LoginScreen0").press("Enter");
      assert.equal(
        await page.evaluate(() => document.activeElement?.id),
        "LoginScreen1",
      );
      await page.locator(".nh-login-close").tap();
      await page.reload();
      await tile.waitFor();
    } else {
      assert.equal(page.url(), home + "#navhub-login");
    }
    assert.equal(await page.locator(".nh-login-overlay").count(), 0);
    for (const [width, height] of [
      [320, 568],
      [710, 320],
      [390, 844],
      [909, 1363],
      [1363, 909],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
    }
    if (app) {
      for (const entry of [
        tile,
        page.locator(".shortcut-dock button[data-pinned]").first(),
      ]) {
        const [child] = await Promise.all([
          ctx.waitForEvent("page", { timeout: 5000 }),
          entry.tap(),
        ]);
        await child.waitForLoadState("domcontentloaded");
        assert.equal(await child.title(), "Article");
        await child.close();
        assert.equal(page.url(), home);
      }
    }
    await page.locator(".avatar-btn").click();
    await page.locator(".nh-login-card").waitFor();
    assert.equal(await page.locator("#LoginScreen0").count(), app ? 1 : 0);
    if (app) {
      await page.locator(".nh-login-switch").click();
      assert.match(
        await page.locator(".nh-login-btn").innerText(),
        /系统浏览器/,
      );
    }
    if (app) {
      data = { ...workspace, groups: [], icons: [] };
      await page.reload();
      await page.locator(".nav-empty .nav-empty-btn").tap();
      await page.locator("#LoginScreen0").waitFor();
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});
