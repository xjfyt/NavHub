import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

const server = await preview({
  mode: "demo",
  build: { outDir: process.env.NAVHUB_TEST_DIST || "dist-demo" },
  preview: { host: "127.0.0.1", port: 0, strictPort: true, proxy: {} },
});
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 850 },
    locale: "zh-CN",
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/\/(api|auth)\//.test(r.url())) errors.push(r.url());
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const q = (s) => page.locator(s);
  await page.goto(server.resolvedUrls.local[0]);
  await q(".side-btn.cat").first().waitFor();
  const groups = await q(".side-btn.cat").count();
  await q("main.main").click({ button: "right", position: { x: 30, y: 34 } });
  await page.getByText("偏好设置", { exact: true }).click();
  await button("桌面场景").click();
  await button("深海 · 专注").click();
  await button("清空").click();
  await q(".scene-groups button").first().click();
  await button("保存并切换").click();
  await q(".shortcut-dock").waitFor({ state: "hidden" });
  assert.equal(await q(".side-btn.cat").count(), 1);
  const download = page.waitForEvent("download");
  await button("导出文件").click();
  const file = await (await download).path();
  await q('.scene-tools input[type="file"]').setInputFiles(file);
  await button("保存并切换").click();
  await button("编辑 导入布局").click();
  await button("删除场景").click();
  await button("确认删除场景，保留分类").click();
  await q(".tw-close").click();
  await q(".sidebar").hover();
  await button("切换桌面场景").click();
  await q(".scene-dialog .scene-choice").last().click();
  await q(".scene-dialog").waitFor({ state: "hidden" });
  assert.equal(await q(".side-btn.cat").count(), 1);
  await q(".sidebar").hover();
  await button("切换桌面场景").click();
  await q(".scene-dialog .scene-choice").first().click();
  await q(".shortcut-dock").waitFor();
  assert.equal(await q(".side-btn.cat").count(), groups);
  assert.deepEqual(errors, []);
  console.log(
    "Scene creation, export, import, deletion, quick switch and restoration OK",
  );
} finally {
  await browser?.close();
  await server.close();
}
