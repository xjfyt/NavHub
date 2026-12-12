// Manual smoke check with an isolated, disposable browser profile.
const { _electron } = require("playwright-core");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { DEMO } = require("../src/policy.cjs");

(async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), "navhub-live-"));
  const packaged = process.argv[2];
  const url = (!packaged && process.env.NAVHUB_DEBUG_URL) || DEMO;
  const app = await _electron.launch({
    ...(packaged ? { executablePath: path.resolve(packaged) } : {}),
    args: [
      ...(packaged ? [] : [path.join(__dirname, "..")]),
      "--user-data-dir=" + profile,
    ],
    timeout: 20000,
  });
  try {
    const win = await app.firstWindow();
    win.setDefaultTimeout(18000);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].hide(),
    );
    await win.locator("#panel").waitFor();
    assert.equal(
      await win.locator("#url").inputValue(),
      url === DEMO ? "" : url,
    );
    if (process.env.NAVHUB_FIRST_SHOT)
      await win.screenshot({
        path: process.env.NAVHUB_FIRST_SHOT,
        scale: "css",
      });
    await win
      .locator(url === DEMO ? "[data-action=reset]" : "button[type=submit]")
      .evaluate((b) => b.click());
    await win.locator("#host").getByText(new URL(url).host).waitFor();
    const ready = await app.evaluate(async ({ BrowserWindow }, login) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children[0];
      for (let n = 0; n < 200; n++) {
        if (
          view.webContents.getURL() &&
          (await view.webContents.executeJavaScript(
            login
              ? 'Boolean(document.querySelector(".nh-login-overlay"))'
              : 'Boolean(document.querySelector(".app, .side-btn, .login-screen"))',
          ))
        )
          return true;
        await new Promise((done) => setTimeout(done, 150));
      }
      return false;
    }, url !== DEMO);
    if (!ready)
      console.log(
        await win.locator("#reason").innerText(),
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
            "({title:document.title, loaded:document.readyState, count:document.body.childElementCount, hint:location.hash.includes('navhub-login'), button:!!document.querySelector('.avatar-btn'),guest:document.querySelector('.avatar-btn')?.title==='点击登录', overlay:!!document.querySelector('[role=dialog]'),view: !!document.querySelector('.app')})",
          ),
        ),
      );
    assert.equal(ready, true, "NavHub did not render");
    await win
      .locator("header [data-action=settings]")
      .evaluate((button) => button.click());
    assert.equal(await win.locator("#url").inputValue(), url);
    await win
      .locator("[data-action=test]")
      .evaluate((button) => button.click());
    await win
      .locator("#message")
      .filter({ hasText: /成功|已连接|无法|超时|核对|检查/ })
      .waitFor();
    assert.match(await win.locator("#message").innerText(), /成功|已连接/);
    if (process.env.NAVHUB_TEST_SHOT)
      await win.screenshot({ path: process.env.NAVHUB_TEST_SHOT });
    console.log("Home rendered and connection test passed.");
  } finally {
    await app.close();
    await fs.rm(profile, { recursive: true });
  }
})();
