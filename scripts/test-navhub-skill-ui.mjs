// Optional smoke test. Run with a built frontend via
// python3 scripts/test-navhub-skill-local.py -- node scripts/test-navhub-skill-ui.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";

const { chromium } = createRequire(
  new URL("../frontend/package.json", import.meta.url),
)("playwright-core");
const file = process.env.NAVHUB_TEST_ENV;
assert(
  file && process.env.NAVHUB_TEST_LOGIN,
  "Run with the disposable instance runner",
);
const env = Object.fromEntries(
  readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split("=")),
);
const base = env.NAVHUB_URL;
assert.deepEqual(Object.keys(env).sort(), ["NAVHUB_API_KEY", "NAVHUB_URL"]);
assert(env.NAVHUB_API_KEY);
assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
const site = await (
  await fetch(base + "/api/config/public", { redirect: "error" })
).json();
assert.match(site.appName, /^navhub-skill-[0-9a-f]{16}$/);

const spec = {
  scene: { name: "研发专注", activate: true },
  style: {
    mode: "dark",
    theme: "ocean",
    backgroundMode: "theme",
    dockEnabled: true,
  },
  groups: [
    {
      name: "工作台",
      icon: "code",
      items: [
        { name: "GitHub", url: "https://github.com/", pin: true },
        {
          widget: "clock",
          config: { timeZone: "Asia/Shanghai", hour12: false },
        },
        { name: "文档", url: "https://docs.example.test/" },
      ],
    },
  ],
};
const plan = JSON.parse(
  execFileSync(
    "python3",
    [
      "-B",
      "skills/navhub/scripts/navhub.py",
      "--env",
      file,
      "sync",
      "-",
      "--apply",
      "--backup-dir",
      dirname(file),
    ],
    { input: JSON.stringify(spec), encoding: "utf8" },
  ),
);
assert(plan.verified);

async function testApiKeys(page) {
  const button = (container, name) =>
    container.getByRole("button", { name, exact: true });
  await page.locator(".avatar-btn").click();
  await page.getByRole("menuitem", { name: "偏好设置" }).click();
  await button(page, "API Key").click();
  const name = page.getByLabel("密钥名称");
  const scope = page.getByLabel("权限范围");
  const days = page.getByLabel("有效期（天）");
  await page.locator(".api-keys fieldset:enabled").waitFor();
  assert.equal(await scope.inputValue(), "read");
  assert.equal(await days.inputValue(), "90");
  assert(await button(page, "创建 API Key").isDisabled());
  if (process.env.SCREENSHOT_PATH) {
    // Capture only the empty form. The list below it includes key prefixes.
    const main = await page.locator(".tw-main").boundingBox();
    const form = await page.locator(".api-keys form").boundingBox();
    assert(main && form && !(await name.inputValue()));
    await page.screenshot({
      path: process.env.SCREENSHOT_PATH,
      clip: { ...main, height: form.y + form.height - main.y + 20 },
    });
  }
  // Validate both payloads in the page without reading or writing the OS clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          const key = document.querySelector(".api-key-value")?.textContent;
          if (!key || !/^nhk_[0-9a-f]{64}$/.test(key)) return;
          if (text === key) document.body.dataset.copied = "key";
          if (text === `NAVHUB_URL=${location.origin}\nNAVHUB_API_KEY=${key}\n`)
            document.body.dataset.copied = "config";
        },
      },
    });
  });
  const label = "浏览器验收";
  await name.fill(label);
  await scope.selectOption("write");
  await days.fill("14");
  await button(page, "创建 API Key").click();
  await button(page, "复制密钥").click();
  await page.locator('body[data-copied="key"]').waitFor();
  await button(page, "复制配置").click();
  await page.locator('body[data-copied="config"]').waitFor();
  await button(page, "我已保存").click();
  assert.equal(await page.locator(".api-key-value").count(), 0);
  const row = page.locator(".api-key-row").filter({ hasText: label });
  await row.getByText("读写", { exact: true }).waitFor();
  assert(!(await row.innerText()).includes("Invalid Date"));
  await button(row, "撤销").click();
  await button(row, "取消").click();
  await button(row, "撤销").click();
  await button(row, "确认撤销").click();
  await row.waitFor({ state: "detached" });
  const list = await page.request.get(base + "/api/me/api-keys");
  assert.equal(list.status(), 200);
  const keys = await list.json();
  assert(keys.some((key) => key.name === "fixture"));
  assert(!keys.some((key) => key.name === label));
  console.log(
    "PASS browser API Key creation, copy key/config, dismissal and revocation",
  );
}

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
try {
  const page = await browser.newPage({
    locale: "zh-CN",
    reducedMotion: "reduce",
    deviceScaleFactor: process.env.SCREENSHOT_PATH ? 2 : 1,
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
  );
  const login = await page.request.post(base + "/auth/password", {
    data: JSON.parse(readFileSync(process.env.NAVHUB_TEST_LOGIN, "utf8")),
    maxRedirects: 0,
  });
  assert.equal(login.status(), 204);
  await page.goto(base);
  await page.locator(".desk-clock").first().waitFor();
  await testApiKeys(page);
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await page.locator(".desk-clock").first().waitFor();
    await page
      .locator('a[href="https://docs.example.test/"]')
      .first()
      .waitFor();
    await page
      .locator('.shortcut-dock [data-pinned="true"][aria-label="GitHub"]')
      .waitFor();
    assert.equal(await page.locator(".sidebar-top [data-group-id]").count(), 1);
    assert.equal(
      await page
        .locator(".sidebar-top [data-group-id] .side-tip")
        .textContent(),
      "工作台",
    );
    await page.getByRole("button", { name: "切换桌面场景" }).click();
    await page
      .locator('.scene-choice[aria-pressed="true"]')
      .filter({ hasText: "研发专注" })
      .waitFor();
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS browser scene, sidebar, clock, link, Dock and persistence at 1440 and 1024 px",
  );
} finally {
  await browser.close();
}
