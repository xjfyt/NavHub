import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";

const server = await preview({
  mode: "demo",
  base: "/NavHub/",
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
    locale: "zh-CN",
    viewport: { width: 1440, height: 850 },
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) errors.push(m.text());
  });
  page.on("request", (r) => {
    if (/\/(api|auth)\//.test(r.url())) errors.push(r.url());
  });
  const q = (s) => page.locator(s);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto(server.resolvedUrls.local[0]);
  await q(".sidebar-services").click();
  await click("监控面板");
  await click("网络");
  await q(".ops-lane").nth(2).waitFor();
  assert.equal(await q(".ops-beam").count(), 1);
  await click("运维大屏");
  await click("暂停轮播");
  assert.equal(await q(".ops-wall .ops-beam").count(), 3);
  if (
    await page.getByRole("button", { name: "全屏", exact: true }).isVisible()
  ) {
    await click("全屏");
    await click("退出全屏");
  }
  await page.mouse.move(3, 3);
  if (process.env.NAVHUB_WALL_SHOT)
    await page.screenshot({
      path: process.env.NAVHUB_WALL_SHOT,
      animations: "disabled",
    });
  await click("主机资源");
  await q(".ops-resources .mon-card").nth(2).waitFor();
  await click("服务与事件");
  await q(".ops-reading").first().waitFor();
  await page.keyboard.press("Escape");
  await q(".ops-wall").waitFor({ state: "detached" });
  await q(".mon-root").waitFor();
  await click("设置位置");
  await q(".ops-pick").click({ position: { x: 35, y: 30 } });
  await q(".ops-span select").first().selectOption("-");
  await click("保存位置");
  await q(".ops-beam").first().waitFor({ state: "detached" });
  await click("流量");
  await q(".meter button").first().click();
  await q('input[name="region"]').fill("东京");
  await q('input[name="renew"]').fill("2027-02-01");
  await q('input[name="bandwidth"]').fill("100");
  await click("保存套餐");
  await page.getByText(/东京 · 100 Mbps/).waitFor();
  await click("告警");
  await click("故障时间线");
  await q(".ops-timeline li").first().waitFor();
  await page.getByLabel("时间范围", { exact: true }).selectOption("60");
  await click("返回列表");
  await click("域名与镜像");
  await page.getByText("media.example.com", { exact: true }).waitFor();
  await page.getByText("远端摘要已变化").waitFor();
  await click("自动化");
  await click("告警分诊");
  await click("模拟发送");
  await page.getByText(/演示建议/).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Map, probe comparison, contracts, incident timeline and operations display OK",
  );
} finally {
  await browser?.close();
  await server.close();
}
