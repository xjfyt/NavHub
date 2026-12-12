// Run only with the debug build open at the local test fixture. Needs adb and Node 22+.
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const pkg = process.argv.includes("--qa")
  ? "cn.xjfyt.navhub.ssoqa"
  : "cn.xjfyt.navhub.debug";
const adb = (...args) =>
  execFileSync(process.env.ADB || "adb", ["-d", ...args], {
    encoding: "utf8",
    timeout: 12000,
  }).trim();
const pid = adb("shell", "pidof", pkg);
assert.match(pid, /^\d+$/);
const port = adb(
  "forward",
  "tcp:0",
  "localabstract:webview_devtools_remote_" + pid,
);
const endpoint = "http://127.0.0.1:" + port;
const home = "http://127.0.0.1:18765/";
const other = "http://127.0.0.1:18766/";
try {
  assert.equal(
    (await (await fetch(endpoint + "/json/version")).json())["Android-Package"],
    pkg,
  );
  const input = (...keys) => {
    assert.match(
      adb("shell", "dumpsys window | grep mCurrentFocus="),
      new RegExp("mCurrentFocus=[^\\n]*" + pkg.replaceAll(".", "\\.") + "/"),
    );
    adb("shell", "input", ...keys);
  };
  // Android can replace the empty WebView target while attaching a popup.
  // Match the actual document after navigation rather than the first target ID.
  async function visible(url) {
    for (let n = 0; n < 45; n++) {
      const list = await (await fetch(endpoint + "/json/list")).json();
      const target = list.find(
        (t) =>
          t.type === "page" &&
          (t.url === url ||
            (url === home && t.url === home + "#navhub-login")) &&
          JSON.parse(t.description).visible,
      );
      if (target) return target;
      await delay(150);
    }
    throw new Error("Expected a visible test WebView at " + url);
  }
  async function evaluate(target, expression) {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("WebView timed out")),
          3500,
        );
        ws.onopen = () =>
          ws.send(
            JSON.stringify({
              id: 1,
              method: "Runtime.evaluate",
              params: { expression, returnByValue: true },
            }),
          );
        ws.onerror = () => {
          clearTimeout(timer);
          reject(new Error("WebView disconnected"));
        };
        ws.onmessage = (e) => {
          const msg = JSON.parse(e.data);
          if (msg.id !== 1) return;
          clearTimeout(timer);
          if (msg.error || msg.result.exceptionDetails)
            return reject(new Error("Fixture is not ready"));
          resolve(msg.result.result.value);
        };
      });
    } finally {
      ws.close();
    }
  }
  async function tap(url, selector) {
    const target = await visible(url);
    const { screenX, screenY } = JSON.parse(target.description);
    const [x, y] = await evaluate(
      target,
      `(()=>{
      const el=document.querySelector('${selector}');
      el.scrollIntoView({block:'center'});
      const r=el.getBoundingClientRect();
      return [(r.x+r.width/2)*devicePixelRatio,(r.y+r.height/2)*devicePixelRatio];
    })()`,
    );
    input(
      "tap",
      String(Math.round(screenX + x)),
      String(Math.round(screenY + y)),
    );
  }
  if (process.argv.includes("--sso")) {
    const provider = "http://localhost:18766/approve";
    const authenticated = async () =>
      await evaluate(
        await visible(home),
        'document.querySelector("#session")?.textContent === "注销测试会话"',
      );
    if (await authenticated()) {
      await tap(home, "#session");
      await delay(600);
    }
    assert.equal(await authenticated(), false);
    for (const action of ["cancel", "deny", "allow"]) {
      await tap(home, "#sso");
      await visible(provider);
      await delay(400);
      if (action === "cancel") input("keyevent", "4");
      else await tap(provider, "#" + action);
      await delay(900);
      const pages = await (await fetch(endpoint + "/json/list")).json();
      assert.equal(pages.filter((p) => p.type === "page").length, 1);
      assert.equal(await authenticated(), action === "allow");
      console.log("SSO", action, "returned to the original app workspace");
    }
  }
  await evaluate(
    await visible(home),
    "document.getElementById('memo').value='navhub-tab'",
  );
  for (const selector of ["#blank", "#popup", "#current", "#assign", "#same"]) {
    await tap(home, selector);
    const same = selector === "#same";
    const article = (same ? home : other) + "article";
    await visible(article);
    await delay(400);
    if (!same) {
      await tap(article, "#next");
      await visible(other + "next");
      await delay(300);
      input("keyevent", "4");
      await visible(article);
      await delay(300);
    }
    input("keyevent", "4");
    assert.equal(
      await evaluate(
        await visible(home),
        "document.getElementById('memo').value",
      ),
      "navhub-tab",
    );
    console.log(selector, "in-app navigation and return OK");
  }
  if (process.argv.includes("--tabs")) {
    for (let i = 1; i <= 9; i++) {
      const target = await visible(home);
      const url = other + "article?tab=" + i;
      await evaluate(target, `document.getElementById("blank").href="${url}"`);
      await tap(home, "#blank");
      const opened = await visible(url);
      await delay(350);
      const frame = JSON.parse(opened.description);
      const scale = await evaluate(opened, "devicePixelRatio");
      // First icon inside the centered, width-limited floating toolbar.
      const bar = Math.min(frame.width - 24 * scale, 820 * scale);
      input(
        "tap",
        String(
          Math.round(frame.screenX + (frame.width - bar) / 2 + 26 * scale),
        ),
        String(Math.round(frame.screenY + frame.height + 26 * scale)),
      );
      assert.equal(
        await evaluate(
          await visible(home),
          "document.getElementById('memo').value",
        ),
        "navhub-tab",
      );
      console.log("Restored home after opening tab", i);
    }
    const pages = (await (await fetch(endpoint + "/json/list")).json()).filter(
      (t) => t.type === "page",
    );
    assert(
      pages.length <= 7 && pages.length > 1,
      "Expected older background tabs to sleep",
    );
    await evaluate(
      await visible(home),
      `document.getElementById("blank").href="${other}article"`,
    );
    console.log("Resident WebViews including home:", pages.length);
  }
} finally {
  adb("forward", "--remove", "tcp:" + port);
}
