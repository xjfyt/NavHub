const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { _electron } = require("playwright-core");

async function until(fn, label) {
  for (let n = 0; n < 80; n++) {
    if (await fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Timed out: " + label);
}

test(
  "desktop navigation, persistent session, settings and isolated profile",
  { timeout: 120000 },
  async (t) => {
    const { startFixture } = await import("../../shared/fixture.mjs");
    const fixture = await startFixture(0, 0);
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), "navhub-test-"));
    let app;
    t.after(async () => {
      if (app) await app.close();
      fixture.close();
      await fs.rm(folder, { recursive: true });
    });

    async function launch(first = false) {
      app = await _electron.launch({
        args: [path.join(__dirname, ".."), "--user-data-dir=" + folder],
        env: { ...process.env, NAVHUB_DEBUG_URL: fixture.home },
        timeout: 18000,
      });
      const chrome = await app.firstWindow();
      chrome.setDefaultTimeout(11000);
      if (first) {
        await chrome.locator("#panel").waitFor();
        assert.equal(
          await chrome.locator("#url").inputValue(),
          fixture.home + "/",
        );
        await chrome.locator("button[type=submit]").click();
        await until(() => loaded("#navhub-login"), "one-time login hint");
        await inspect(`(() => {
          const el = document.createElement("button");
          el.className="avatar-btn";el.title="点击登录";el.onclick=()=>window.clicked=(window.clicked||0)+1;
          document.body.append(el);
        })()`);
        await until(() => inspect("window.clicked===1"), "legacy login click");
      }
      await until(() => loaded("/"), "home ready");
      return chrome;
    }
    const loaded = (suffix) =>
      app.evaluate(({ BrowserWindow }, suffix) => {
        const view = BrowserWindow.getAllWindows()[0].contentView.children[0];
        const wc = view?.webContents;
        return (
          wc &&
          !wc.isLoadingMainFrame() &&
          (suffix.startsWith("#")
            ? wc.getURL()
            : wc.getURL().split("#")[0]
          ).endsWith(suffix)
        );
      }, suffix);
    const inspect = (expression) =>
      app.evaluate(
        ({ BrowserWindow }, js) =>
          BrowserWindow.getAllWindows()[0].contentView.children[0].webContents.executeJavaScript(
            js,
          ),
        expression,
      );
    const click = async (selector) => {
      const point = await inspect(
        "(() => { const b = document.querySelector(" +
          JSON.stringify(selector) +
          ").getBoundingClientRect();return {x: Math.floor(b.x+10),y: Math.floor(b.y+8)} })()",
      );
      await app.evaluate(({ BrowserWindow }, point) => {
        const win = BrowserWindow.getAllWindows()[0];
        win.focus();
        const wc = win.contentView.children[0].webContents;
        wc.focus();
        for (const type of ["mouseDown", "mouseUp"])
          wc.sendInputEvent({ type, button: "left", clickCount: 1, ...point });
      }, point);
    };
    const count = () =>
      chrome
        .locator(".tab")
        .count()
        .then((n) => n + 1);
    let chrome = await launch(true);
    assert.equal(
      await inspect("typeof window.client + typeof window.require"),
      "undefinedundefined",
    );
    assert.equal(
      await inspect('navigator.userAgent.includes("NavHubClient/1.0")'),
      true,
    );
    await inspect('window.open("/article", "_blank", "noopener");void 0');
    assert.equal(
      await count(),
      1,
      "a script cannot open a window without input",
    );
    await inspect('document.querySelector("#memo").value="keep"');
    for (const sel of ["#blank", "#assign", "#current", "#popup", "#same"]) {
      await click(sel);
      await until(
        async () => (await count()) === 2 && (await loaded("/article")),
        sel,
      );
      assert.equal(
        await app.evaluate(
          ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
        ),
        1,
      );

      if (sel === "#blank") {
        await click("#next");
        await until(() => loaded("/next"), "second page");
        await chrome.locator("[data-action=back]").click();
        await until(() => loaded("/article"), "back");
        await chrome.locator("[data-action=forward]").click();
        await until(() => loaded("/next"), "forward");
      }
      await chrome.locator(".tab.active .close").click();
      await until(async () => (await count()) === 1, "close child");
      assert.equal(
        await inspect('document.querySelector("#memo").value'),
        "keep",
      );
    }
    await click("#blank");
    await until(() => loaded("/article"), "first tab");
    await chrome.locator(".brand").click();
    await click("#popup");
    await until(
      async () => (await count()) === 3 && (await loaded("/article")),
      "retained second tab",
    );
    const key = (keyCode, controlOnly = false) =>
      app.evaluate(
        ({ BrowserWindow }, { keyCode, controlOnly }) => {
          const wc =
            BrowserWindow.getAllWindows()[0].contentView.children[0]
              .webContents;
          wc.focus();
          for (const type of ["keyDown", "keyUp"])
            wc.sendInputEvent({
              type,
              keyCode,
              modifiers: [
                controlOnly || process.platform !== "darwin"
                  ? "control"
                  : "meta",
              ],
            });
        },
        { keyCode, controlOnly },
      );
    if (process.env.NAVHUB_TAB_SHOT)
      await chrome.screenshot({
        path: process.env.NAVHUB_TAB_SHOT,
        clip: { x: 0, y: 0, width: 1280, height: 44 },
        scale: "css",
      });
    await key("1");
    await chrome.locator(".brand.active").waitFor();
    await key("Tab", true);
    await chrome.locator(".tab.active:first-child").waitFor();
    await key("W");
    await until(async () => (await count()) === 2, "shortcut close");
    await chrome.locator(".switch").first().click();
    await chrome.locator(".tab.active").waitFor();
    const tabNode = await chrome.locator(".tab.active").elementHandle();
    await chrome.locator(".brand").click();
    await chrome.locator(".brand.active").waitFor();
    assert.equal(await tabNode.evaluate((node) => node.isConnected), true);
    assert.equal(
      await inspect('document.querySelector("#memo").value'),
      "keep",
    );
    await chrome.locator(".close").first().click();
    await until(async () => (await count()) === 1, "pinned home");
    // Exercise overflow and numeric shortcuts while the pinned tab retains its state.
    for (let n = 0; n < 10; n++) {
      await click("#blank");
      await until(
        async () => (await count()) === n + 2 && (await loaded("/article")),
        "open overflow tab",
      );
      await key("1");
      await chrome.locator(".brand.active").waitFor();
    }
    await key("9");
    await chrome.locator(".tab.active:last-child").waitFor();
    await chrome.waitForFunction(
      () => document.querySelector("#strip").scrollLeft > 0,
    );
    for (let n = 10; n > 0; n--) {
      await key("9");
      await chrome.locator(".tab.active:last-child").waitFor();
      await key("W");
      await until(async () => (await count()) === n, "closed last tab");
    }
    assert.equal(
      await inspect('document.querySelector("#memo").value'),
      "keep",
    );
    await click("#session");
    await until(
      async () =>
        (await loaded("/")) &&
        (await inspect(
          'document.querySelector("#session")?.textContent.includes("注销")',
        )),
      "HttpOnly session",
    );
    await app.close();
    chrome = await launch();
    assert.match(
      await inspect('document.querySelector("#session").textContent'),
      /注销/,
    );
    await chrome.locator("header [data-action=settings]").click();
    const field = chrome.locator("#url");
    assert.equal(await field.inputValue(), fixture.home + "/");
    await field.fill(fixture.home + "/unavailable");
    await chrome.locator("button[type=submit]").click();
    await chrome.locator("#message.error").waitFor();
    assert.match(await chrome.locator("#message").innerText(), /503/);
    await field.fill(fixture.home + "/away");
    await chrome.locator("button[type=submit]").click();
    await chrome.locator("#message.error").waitFor();
    await chrome.locator("[data-action=dismiss]").click();
    await chrome.locator("header [data-action=settings]").click();
    assert.equal(await field.inputValue(), fixture.home + "/");
    await field.fill(fixture.home + "/different/");
    await chrome.locator("[data-action=test]").click();
    await chrome.getByText("连接成功", { exact: false }).waitFor();
    await chrome.locator("button[type=submit]").click();
    await until(() => loaded("/different/"), "changed instance");
    assert.match(
      await inspect('document.querySelector("#session").textContent'),
      /建立/,
    );
    assert.equal(
      JSON.parse(await fs.readFile(path.join(folder, "server.json"))).url,
      fixture.home + "/different/",
    );
    await chrome.locator("header [data-action=settings]").click();
    await field.fill(fixture.home + "/");
    await chrome.locator("button[type=submit]").click();
    await until(() => loaded("/"), "returned to original instance");
    assert.match(
      await inspect('document.querySelector("#session").textContent'),
      /注销/,
    );
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = async () => ({ response: 1 });
    });
    await chrome.locator("header [data-action=settings]").click();
    await chrome.locator("[data-action=clear]").click();
    await chrome.locator("#message:not(:empty)").waitFor();
    assert.match(
      await chrome.locator("#message").innerText(),
      /已清除当前实例数据/,
    );
    await chrome.locator("[data-action=dismiss]").click();
    await until(() => loaded("/"), "cleared session");
    assert.match(
      await inspect('document.querySelector("#session").textContent'),
      /建立/,
    );
    fixture.close();
    await chrome.locator("header [data-action=reload]").click();
    await chrome.locator("#failure").waitFor();
    await chrome.locator("#failure [data-action=settings]").click();
    assert.equal(await field.inputValue(), fixture.home + "/");
    await chrome.locator("[data-action=reset]").click();
    await until(
      async () =>
        JSON.parse(await fs.readFile(path.join(folder, "server.json"))).url ===
        "https://xjfyt.github.io/NavHub/",
      "restored to demo while offline",
    );
  },
);
