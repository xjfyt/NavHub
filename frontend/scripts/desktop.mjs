import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { preview } from "vite";
// Test the production bundle without database credentials or an existing
// browser profile. Only the local demo and the project's public demo are used.
const live = process.argv.includes("--live");
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
  headless: true,
});
const server = live
  ? null
  : await preview({
      mode: "demo",
      base: "/NavHub/",
      build: { outDir: process.env.NAVHUB_TEST_DIST || "dist-demo" },
      preview: { host: "127.0.0.1", port: 0, strictPort: true, proxy: {} },
    });

const page = await browser.newPage({
  viewport: { width: 1440, height: 850 },
  locale: "zh-CN",
});
page.setDefaultTimeout(live ? 60000 : 10000);
const issues = [];
page.on("response", (res) => {
  if (res.status() >= 400) issues.push(res.status() + " " + res.url());
});
page.on("request", (r) => {
  if (
    /\/(api|auth)\//.test(r.url()) ||
    new URL(r.url()).hostname.endsWith(".invalid")
  )
    issues.push(r.url());
});
page.on("console", (msg) => {
  if (["warning", "error"].includes(msg.type()))
    issues.push(msg.text().slice(0, 160));
});
page.on("pageerror", (err) => issues.push(err.message));
const base = live
  ? "https://xjfyt.github.io/NavHub/"
  : server.resolvedUrls.local[0];
try {
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0,
  );
  const q = (s) => page.locator(s);
  assert.equal(await q(".side-btn.cat").count(), 5);
  assert.equal(await q(".avatar-btn").count(), 0);
  await q(".sidebar-services").click();
  const window = q(".wb-window");
  const tab = (name) =>
    window.getByRole("button", { name, exact: true }).click();
  await window.getByText("模拟数据", { exact: true }).waitFor();
  await q(".svc-detail .project-mark").first().waitFor();
  assert.equal(await window.locator("a[href]").count(), 0);
  await tab("监控面板");
  await q(".mon-server").nth(2).waitFor();
  if (process.env.NAVHUB_DEMO_SHOT)
    await window.screenshot({
      path: process.env.NAVHUB_DEMO_SHOT,
      animations: "disabled",
    });
  for (const [name, selector] of Object.entries({
    Docker: ".mon-containers .project-mark",
    网络: ".route-pin",
    流量: ".meter-bars",
    磁盘: ".drive-row",
    趋势: ".trend-svg",
    证书: ".ops-cert",
    告警: ".ops-incident",
    看板: ".board-panel",
    巡检摘要: ".audit-item",
    集成: ".conn-grid .project-mark",
  })) {
    await tab(name);
    await q(selector).first().waitFor();
  }
  await tab("关闭服务中心");
  await window.waitFor({ state: "hidden" });
  console.log(
    "Static service dashboard, monitoring, insights and integrations OK",
  );
  const dock = q(".shortcut-dock");
  const links = q(".shortcut-dock button[data-pinned]");
  assert.equal(await links.count(), 6);
  assert.equal(await q(".shortcut-launchpad:first-child").count(), 1);
  assert.equal(
    await q(".sidebar-bottom .sidebar-launchpad:last-child").count(),
    1,
  );
  const pinTarget = await links.nth(2).getAttribute("aria-label");
  await links.nth(2).click({ button: "right" });
  await page.getByText("固定到快捷栏", { exact: true }).click();
  assert.equal(await links.first().getAttribute("aria-label"), pinTarget);
  assert.equal(await links.first().getAttribute("data-pinned"), "true");
  await links.first().click({ button: "right" });
  await page.getByText("从快捷栏移除", { exact: true }).click();
  assert.equal(
    await dock.getByRole("button", { name: pinTarget, exact: true }).count(),
    0,
  );
  await q(".shortcut-launchpad").click({ button: "right" });
  await page.getByText("重置本机常用网站", { exact: true }).click();
  assert.equal(
    await dock.getByRole("button", { name: pinTarget, exact: true }).count(),
    1,
  );
  const desktopIcon = q(".nav-grid .tile-icon").first();
  const { x, y, width, height } = await desktopIcon.boundingBox();
  const dockBox = await dock.boundingBox();
  const dragged = await desktopIcon.locator("img").getAttribute("alt");
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(dockBox.x + 5, dockBox.y + 25, { steps: 16 });
  await q(".shortcut-dock[data-receiving]").waitFor();
  await page.mouse.up();
  await dock
    .locator('[data-pinned="true"]')
    .getByRole("img", {
      name: dragged,
      exact: true,
    })
    .waitFor();
  assert.equal(await desktopIcon.locator("img").getAttribute("alt"), dragged);
  await dock.getByRole("button", { name: dragged, exact: true }).click({
    button: "right",
  });
  await page.getByText("从快捷栏移除", { exact: true }).click();
  await q(".shortcut-launchpad").click({ button: "right" });
  await page.getByText("重置本机常用网站", { exact: true }).click();
  await page.setViewportSize({ width: 420, height: 850 });
  await q(".shortcut-more").click();
  assert.ok((await q(".ctx-menu .ctx-item").count()) > 0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 850 });
  await q(".shortcut-more").waitFor({ state: "hidden" });
  console.log("Dock pin, removal, reset and overflow OK");

  for (let i of [1, 2, 3, 4, 0]) {
    await q(".side-btn.cat").nth(i).click();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".nav-grid img")].filter(
          (i) => i.naturalWidth,
        ).length === 8,
    );
  }
  // Intercept the outbound link locally. Opening an ordinary anchor should
  // promote the site just as opening it through the launcher does.
  const anchor = q(".nav-grid a").nth(2);
  const href = await anchor.getAttribute("href");
  const name = await anchor.locator("img").getAttribute("alt");
  await page
    .context()
    .route(href, (route) => route.fulfill({ status: 200, body: "OK" }));
  const popup = page.waitForEvent("popup");
  await anchor.click();
  await (await popup).close();
  assert.equal(await links.first().getAttribute("aria-label"), name);
  const wallpaper = await q("video.bg-wallpaper-video").elementHandle();
  const wallpaperTime = await wallpaper.evaluate((video) => video.currentTime);
  await q(".shortcut-launchpad").click();
  await q(".lp-grid").waitFor();
  assert.equal(
    await q(".launchpad").evaluate((el) => getComputedStyle(el).backdropFilter),
    "none",
  );
  await page.waitForFunction(
    ({ video, time }) =>
      video === document.querySelector("video.bg-wallpaper-video") &&
      video.currentTime !== time &&
      !video.paused,
    { video: wallpaper, time: wallpaperTime },
  );
  await wallpaper.dispose();
  await page.waitForTimeout(320);
  const cells = q(".lp-cell button:enabled");
  assert.equal(await cells.count(), 35);
  assert.equal(await q(".lp-pages button").count(), 2);
  await q(".lp-search input").fill("github");
  assert.equal(await cells.count(), 1);
  assert.equal(await cells.first().textContent(), "GitHub");
  await q(".lp-search input").fill("");
  await page.waitForTimeout(450);
  const drag = async (a, b, targets = cells, dwell = 140) => {
    const loc = async (i) => {
      const { x, y, width, height } = await targets.nth(i).boundingBox();
      return [x + width / 2, y + height / 2];
    };
    const from = await loc(a),
      to = await loc(b);
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 16 });
    await page.waitForTimeout(dwell);
    await page.mouse.up();
    await page.waitForTimeout(380);
  };
  await drag(0, 2);
  console.log("drag", (await cells.allTextContents()).slice(0, 4));
  assert.equal(await cells.nth(2).textContent(), "ChatGPT");
  await page.keyboard.press("PageDown");
  await page.waitForTimeout(450);
  assert.equal(await cells.count(), 5);
  await q('[aria-label="启动器选项"]').click();
  await q(".lp-options button").first().click();
  await page.keyboard.press("Escape");
  await q(".launchpad").waitFor({ state: "hidden" });
  assert.equal(await dock.count(), 0);
  await q('.sidebar [aria-label="启动器"]').click();
  await q(".lp-grid").waitFor();
  await page.keyboard.press("Escape");
  await q(".launchpad").waitFor({ state: "hidden" });

  // Use real pointer coordinates. Clicking a button's center would miss the
  // regression where transparent space beside the artwork opened a website.
  let popupCount = 0;
  page.on("popup", () => popupCount++);
  // Even if a click misses, don't navigate the test browser to a real site.
  await page
    .context()
    .route("**/*", (route) =>
      route.request().isNavigationRequest() &&
      !route.request().url().startsWith(base)
        ? route.fulfill({ status: 200, body: "Unexpected popup" })
        : route.fallback(),
    );
  await q(".sidebar-launchpad").click({ button: "right" });
  await page.getByText("打开启动器", { exact: true }).click();
  const icons = cells.locator(".lp-icon");
  await icons.first().waitFor();
  await page.waitForTimeout(380);
  const members = (await cells.allTextContents()).slice(0, 2);
  await drag(0, 1, icons, 700);
  const folder = q(".lp-folder-icon");
  await folder.click({ button: "right" });
  await page.getByText("重命名", { exact: true }).click();
  const title = q(".lp-title input");
  await title.fill("常用站点");
  await title.press("Enter");
  const items = q(".lp-folder-grid .lp-name");
  assert.deepEqual((await items.allTextContents()).sort(), members.sort());
  await page.keyboard.press("Escape");
  await q(".lp-folder-grid").waitFor({ state: "hidden" });
  assert.ok((await cells.allTextContents()).includes("常用站点"));
  await folder.click({ button: "right" });
  await page.getByText("解散文件夹", { exact: true }).click();
  await folder.waitFor({ state: "hidden" });
  await page.waitForTimeout(380);
  assert.deepEqual((await cells.allTextContents()).slice(0, 2).sort(), members);

  const grid = await q(".lp-grid").boundingBox();
  await page.mouse.click(grid.x + 3, grid.y + 3, { button: "right" });
  const back = page.getByText("返回桌面", { exact: true });
  await back.waitFor();
  await page.mouse.click(grid.x + grid.width - 3, grid.y + 3);
  await back.waitFor({ state: "hidden" });
  await page.waitForTimeout(320);
  assert.ok(await q(".launchpad").isVisible());
  const icon = await icons.first().boundingBox();
  await page.mouse.click(icon.x - 9, icon.y + icon.height / 2);
  await q(".launchpad").waitFor({ state: "hidden" });
  assert.equal(popupCount, 0);
  console.log("Launcher context menus, folders and blank hit areas OK");

  await page.mouse.click(1210, 719, { button: "right" });
  await page.getByText("浏览小组件", { exact: true }).click();
  await q(".wcc-preview-card").first().waitFor();
  assert.equal(await q(".wcc-preview-card").count(), 62);
  assert.equal(await q(".wcc-btn-add").count(), 0);
  await q(".wcc-search input").fill("数据图表");
  await q(".try-tool").click();
  await q(".tool-panel svg").first().waitFor();
  await page.keyboard.press("Escape");
  await q(".tool-panel").waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await q(".wcc-modal").waitFor({ state: "hidden" });
  await page.mouse.click(1210, 719, { button: "right" });
  await page.getByText("切换动态壁纸", { exact: true }).click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("video")].some(
      (v) => v.src.includes("glass.mp4") && v.currentTime > 0,
    ),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await q(".side-btn.cat").first().waitFor();
  await page.waitForTimeout(700);
  assert.equal(await links.count(), 6);
  assert.equal(
    await q("video").evaluateAll((v) => v.filter((x) => !x.paused).length),
    0,
  );
  console.log("reduced motion OK");

  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "zh-CN",
  });
  await mobile.goto(base, { waitUntil: "domcontentloaded" });
  await mobile.waitForFunction(
    () => document.querySelector("video.bg-wallpaper-video")?.currentTime > 0,
  );
  const mobileMenu = mobile.locator(".mobile-nav-backdrop");
  await mobile.locator(".mobile-nav-toggle").tap();
  await mobileMenu.tap({ position: { x: 200, y: 390 } });
  await mobileMenu.waitFor({ state: "hidden" });
  const mobileAddress = mobile.url();
  let popups = 0;
  mobile.on("popup", () => popups++);
  const mobileLaunchpad = mobile.locator(".launchpad");
  const mobileBackdrop = mobileLaunchpad.locator(".lp-back");
  const mobileVideo = await mobile
    .locator("video.bg-wallpaper-video")
    .elementHandle();
  for (let i = 0; i < 2; i++) {
    const time = await mobileVideo.evaluate((video) => video.currentTime);
    await mobile.locator(".shortcut-launchpad").tap();
    await mobileLaunchpad.locator(".lp-grid").waitFor();
    await mobile.waitForFunction(() =>
      document.activeElement?.classList.contains("lp-back"),
    );
    await mobile.waitForFunction(
      ({ video, time }) =>
        video === document.querySelector("video.bg-wallpaper-video") &&
        video.playsInline &&
        video.currentTime !== time &&
        !video.paused &&
        !document.fullscreenElement,
      { video: mobileVideo, time },
    );
    await mobileBackdrop.tap({ position: { x: 8, y: 350 } });
    await mobileLaunchpad.waitFor({ state: "detached" });
  }
  assert.equal(mobile.url(), mobileAddress);
  assert.equal(popups, 0);
  await mobile.close();
  console.log("Mobile launcher and inline video wallpaper OK");
} finally {
  await browser.close();
  await server?.close();
}
assert.deepEqual(issues, []);
