const {
  app,
  BrowserWindow,
  WebContentsView,
  session,
  Menu,
  ipcMain,
  dialog,
  clipboard,
  shell,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const {
  DEMO,
  website,
  instance,
  partition,
  route,
  probe,
} = require("./policy.cjs");

const debug = !app.isPackaged;
const mac = process.platform === "darwin";
const chromeURL = pathToFileURL(path.join(__dirname, "index.html")).href;
const BAR = 44;
let home;
let primary;

app.setName("NavHub");
app.enableSandbox();
const config = path.join(app.getPath("userData"), "server.json");
function initialHome() {
  try {
    const saved = instance(
      JSON.parse(fs.readFileSync(config, "utf8")).url,
      debug,
    );
    if (saved) return saved;
  } catch {}
  return null;
}

function writeHome(url) {
  fs.mkdirSync(path.dirname(config), { recursive: true });
  fs.writeFileSync(config + ".tmp", JSON.stringify({ url }), { mode: 0o600 });
  fs.renameSync(config + ".tmp", config);
}

const readySessions = new WeakSet();
function profile(main) {
  const ses = session.fromPartition(partition(home, main));
  if (!readySessions.has(ses)) {
    readySessions.add(ses);
    ses.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
    ses.on("will-download", (event, _item, wc) => {
      event.preventDefault();
      const owner = primary?.tabs.find((w) => w.view?.webContents === wc);
      owner?.notice("请在系统浏览器中打开网页后下载文件。");
    });
  }
  return ses;
}

function networkError(error) {
  const detail = String(error?.message || error);
  if (/CERT|SSL|TLS/.test(detail))
    return "无法验证网站的安全证书，请检查 HTTPS 配置。";
  if (/timeout|timed out/i.test(detail)) return "连接超时，请检查网络后再试。";
  if (/^(服务器|未识别|该地址|重定向)/.test(detail)) return detail;
  return "无法连接，请检查网络和服务器地址。";
}

// A legacy server may not yet consume the one-time login fragment. This code
// runs only on the selected home in an isolated world with no IPC or Node API.
const loginFallback = `(() => {
  const stop = () => observer.disconnect();
  const check = () => {
    if (location.hash !== '#navhub-login' || document.querySelector('.nh-login-overlay')) return stop();
    const avatar = document.querySelector('.avatar-btn');
    if (!avatar) return;
    stop();
    // Allow the server's guest workspace to replace the initial loading shell.
    setTimeout(() => {
      if (location.hash !== '#navhub-login' || document.querySelector('.nh-login-overlay')) return;
      history.replaceState(history.state, '', location.pathname + location.search);
      document.querySelector('.avatar-btn[title="点击登录"]')?.click();
    }, 650);
  };
  const observer = new MutationObserver(check);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(stop, 12000);
  check();
})();`;

// A focused WebContentsView may consume accelerators before the window menu.
function bindShortcuts(owner, contents) {
  contents.on("before-input-event", (event, key) => {
    if (key.type !== "keyDown" || key.alt || key.isComposing) return;
    const command = mac ? key.meta : key.control;
    if (key.control && key.key === "Tab") {
      event.preventDefault();
      owner.command(key.shift ? "prev" : "next");
    } else if (command && !key.shift) {
      const action = { w: "close", t: "home", ",": "settings", r: "reload" }[
        key.key.toLowerCase()
      ];
      if (action || /^[1-9]$/.test(key.key)) {
        event.preventDefault();
        owner.command(
          action || "ordinal",
          key.key === "9" ? -1 : Number(key.key) - 1,
        );
      }
    }
  });
}

class Tab {
  constructor(owner, opener) {
    this.owner = owner;
    this.win = owner.win;
    this.main = !opener;
    this.opener = opener?.id;
    this.id = owner.nextId++;
  }

  discard() {
    const old = this.view;
    this.view = null;
    if (this.owner.visible === old) this.owner.show(null);
    if (old && !old.webContents.isDestroyed())
      old.webContents.close({ waitForBeforeUnload: false });
  }

  update() {
    this.owner.update();
  }
  notice(message) {
    this.owner.notice(message);
  }

  async sso() {
    const url = new URL("/auth/login", home);
    const { response } = await dialog.showMessageBox(this.win, {
      type: "info",
      message: "在系统浏览器中继续单点登录？",
      detail:
        "目标为 " +
        url.host +
        "。浏览器会话与应用分开，如需在应用中登录，请使用密码。",
      buttons: ["取消", "打开浏览器"],
      defaultId: 1,
      cancelId: 0,
    });
    if (response === 1 && !this.win.isDestroyed())
      await shell.openExternal(url.href);
  }

  load(initial) {
    this.discard();
    this.url = initial;
    this.error = "";
    const view = new WebContentsView({
      webPreferences: {
        session: profile(this.main),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: debug,
        disableDialogs: true,
        navigateOnDragDrop: false,
      },
    });
    this.view = view;

    const wc = view.webContents;
    bindShortcuts(this.owner, wc);
    wc.on("page-title-updated", () => this.update());
    if (this.main && initial === home + "#navhub-login") {
      wc.once("dom-ready", () => {
        if (this.view === view && wc.getURL() === initial)
          wc.executeJavaScriptInIsolatedWorld(915, [
            { code: loginFallback },
          ]).catch(() => {});
      });
    }
    if (this.main) wc.setUserAgent(wc.getUserAgent() + " NavHubClient/1.0");
    // Only a recent real input event may spawn a window. Remote pages get no preload.
    let input = 0;
    wc.on("before-mouse-event", (_event, mouse) => {
      if (mouse.type === "mouseDown" || mouse.type === "mouseUp")
        input = Date.now();
    });
    wc.on("before-input-event", (_event, key) => {
      if (key.type === "keyDown" && ["Enter", " "].includes(key.key))
        input = Date.now();
    });
    const dispatch = (raw, popup) => {
      const action = route(home, raw, this.main, popup);
      if (action === "stay") return true;
      if (
        action === "block" ||
        this.error ||
        Date.now() - input > 2500 ||
        this.owner.settings ||
        this.owner.active !== this ||
        this.view !== view
      )
        return false;
      input = 0;
      if (action === "sso")
        this.sso().catch(() => this.notice("无法打开系统浏览器。"));
      else if (this.owner.tabs.length < 31) this.owner.open(raw, this);
      else this.notice("最多保留 30 个网站，请先关闭部分标签页。");
      return false;
    };
    wc.setWindowOpenHandler(({ url, postBody }) => {
      if (postBody || url === "about:blank")
        this.notice("此操作需要在系统浏览器中继续。");
      else dispatch(url, true);
      return { action: "deny" };
    });
    wc.on("will-navigate", (event) => {
      if (!dispatch(event.url, false)) event.preventDefault();
    });
    wc.on("will-redirect", (event) => {
      if (!event.isMainFrame || this.view !== view) return;
      if (route(home, event.url, this.main) !== "stay") {
        event.preventDefault();
        const target = website(event.url);
        this.error = target
          ? "服务器请求跳转到 " + target.host + "，请核对后手动修改服务器地址。"
          : "不支持此跳转。";
        this.update();
      }
    });
    wc.on("will-attach-webview", (event) => event.preventDefault());
    wc.on("did-start-navigation", (event) => {
      if (
        this.view === view &&
        event.isMainFrame &&
        route(home, event.url, this.main) === "stay"
      ) {
        this.error = "";
        this.update();
      }
    });
    wc.on("did-navigate", (_event, url, status) => {
      if (this.view !== view) return;
      if (website(url)) this.url = url;
      if (this.main && status >= 400)
        this.error = "服务器返回 HTTP " + status + "，请检查地址。";
      this.update();
    });
    wc.on("did-navigate-in-page", (_event, url, mainFrame) => {
      if (this.view === view && mainFrame && website(url)) {
        this.url = url;
        this.update();
      }
    });
    wc.on("did-stop-loading", () => this.update());
    wc.on("did-fail-load", (_event, code, reason, url, mainFrame) => {
      if (this.view !== view || !mainFrame || code === -3) return;
      if (website(url)) this.url = url;
      this.error = networkError(reason);
      this.update();
    });
    wc.on("render-process-gone", () => {
      if (this.view !== view) return;
      this.error = "网页已停止响应，请重新加载。";
      this.update();
    });
    this.update();
    wc.loadURL(initial).catch(() => {
      /* did-fail-load handles network errors. */
    });
  }
}

class Workspace {
  constructor() {
    this.tabs = [];
    this.visible = null;
    this.nextId = 0;
    this.first = !home;
    this.settings = this.first;
    this.win = new BrowserWindow({
      width: 1280,
      height: 840,
      minWidth: 720,
      minHeight: 490,
      show: false,
      title: "NavHub",
      backgroundColor: "#f5f7fb",
      ...(mac
        ? {
            titleBarStyle: "hiddenInset",
            trafficLightPosition: { x: 14, y: 15 },
          }
        : { autoHideMenuBar: true }),
      icon: path.join(__dirname, "../assets/icon.png"),
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        devTools: debug,
      },
    });
    const { win } = this;
    const local = win.webContents;
    bindShortcuts(this, local);
    local.on("will-navigate", (event) => event.preventDefault());
    local.setWindowOpenHandler(() => ({ action: "deny" }));
    local.on("will-attach-webview", (event) => event.preventDefault());
    win.on("resize", () => this.resize());
    win.on("closed", () => {
      primary = null;
      this.disposeTabs();
    });
    win.once("ready-to-show", () => win.show());
    win.loadURL(chromeURL).then(() => {
      if (win.isDestroyed()) return;
      if (home) this.open(home);
      else this.update();
    });
  }

  notice(message) {
    if (!this.win.isDestroyed()) this.win.webContents.send("notice", message);
  }
  resize() {
    if (!this.visible) return;
    const [width, height] = this.win.getContentSize();
    this.visible.setBounds({
      x: 0,
      y: BAR,
      width,
      height: Math.max(1, height - BAR),
    });
  }
  show(view) {
    if (this.visible === view || this.win.isDestroyed()) return;
    if (this.visible) this.win.contentView.removeChildView(this.visible);
    this.visible = view;
    if (view) {
      this.win.contentView.addChildView(view);
      this.resize();
      view.webContents.focus();
    } else this.win.webContents.focus();
  }
  open(url, opener) {
    const tab = new Tab(this, opener);
    this.tabs.push(tab);
    this.active = tab;
    tab.load(url);
  }
  select(tab) {
    if (!tab || !this.tabs.includes(tab) || this.busy) return;
    this.settings = false;
    this.active = tab;
    this.update();
  }
  close(tab) {
    const index = this.tabs.indexOf(tab);
    if (index <= 0 || this.busy) return;
    this.tabs.splice(index, 1);
    if (tab === this.active)
      this.active =
        this.tabs.find((other) => other.id === tab.opener) ||
        this.tabs[index - 1];
    tab.discard();
    this.update();
  }
  disposeTabs() {
    this.active = null;
    for (const tab of this.tabs.splice(0)) tab.discard();
  }
  update() {
    if (this.win.isDestroyed()) return;
    const active = this.active;
    const wc = active?.view?.webContents;
    const hist = wc?.navigationHistory;
    const entry =
      home || (debug && instance(process.env.NAVHUB_DEBUG_URL, true)) || DEMO;
    const addr = website(active?.url || entry);
    this.show(this.settings || active?.error ? null : active?.view);
    const tabs = this.tabs.map((tab) => ({
      id: tab.id,
      host: website(tab.url).host,
      title: tab.main
        ? "NavHub"
        : (tab.view?.webContents.getTitle() || website(tab.url).host).slice(
            0,
            80,
          ),
    }));
    this.win.webContents.send("state", {
      mac,
      settings: this.settings,
      first: this.first,
      home: entry,
      demo: entry === DEMO,
      active: active?.id,
      tabs,
      host: addr.host,
      secure: addr.protocol === "https:",
      error: active?.error || "",
      back: hist?.canGoBack(),
      forward: hist?.canGoForward(),
      loading: wc?.isLoadingMainFrame(),
    });
    this.win.setTitle(
      !active || active.main ? "NavHub" : addr.host + " · NavHub",
    );
  }
  tabList() {
    const items = this.tabs.map((tab) => ({
      type: "radio",
      checked: tab === this.active,
      label: tab.main ? "NavHub" : website(tab.url).host.replaceAll("&", "&&"),
      click: () => this.select(tab),
    }));
    items.push(
      { type: "separator" },
      {
        label: "关闭其他网站",
        enabled: this.tabs.length > 1,
        click: () => {
          for (const tab of [...this.tabs])
            if (tab !== this.active) this.close(tab);
        },
      },
    );
    Menu.buildFromTemplate(items).popup({ window: this.win });
  }
  async command(name, value) {
    if (this.busy || this.win.isDestroyed()) return;
    if (this.settings && ["test", "save", "reset", "clear"].includes(name)) {
      if (name === "clear" && this.first) return;
      this.busy = true;
      try {
        const url = name === "reset" ? DEMO : instance(value, debug);
        if (name === "clear") {
          const { response } = await dialog.showMessageBox(this.win, {
            type: "warning",
            message: "清除此实例的浏览数据？",
            detail:
              "将关闭所有标签页并清除当前实例的 Cookie、登录状态及本地缓存。其他实例不受影响。",
            buttons: ["取消", "清除"],
            cancelId: 0,
            defaultId: 0,
          });
          if (response !== 1 || this.win.isDestroyed()) return;
          this.disposeTabs();
          try {
            await Promise.all([
              profile(true).clearData(),
              profile(false).clearData(),
            ]);
          } finally {
            if (!this.win.isDestroyed()) this.open(home);
          }
          return "已清除当前实例数据。";
        }
        if (!url)
          throw new Error(
            "请填写完整的 HTTPS 地址，不包含凭证、查询参数或锚点。",
          );
        if (name !== "reset") {
          let result;
          try {
            result = await probe(url, (address, init) =>
              session.defaultSession.fetch(address, init),
            );
          } catch (error) {
            throw new Error(networkError(error));
          }
          if (name === "test") return result;
        }
        if (this.win.isDestroyed()) return;
        try {
          writeHome(url);
        } catch {
          throw new Error("无法保存地址，请检查本机存储权限。");
        }
        this.disposeTabs();
        home = url;
        this.settings = false;
        this.first = false;
        this.open(home === DEMO ? home : home + "#navhub-login");
      } finally {
        this.busy = false;
      }
      return;
    }
    if (this.first || !this.active) return;
    const active = this.active;
    const wc = active.view.webContents;
    const index = this.tabs.indexOf(active);
    if (name === "settings") {
      this.settings = true;
      this.update();
    } else if (name === "dismiss" || (name === "close" && this.settings))
      this.select(active);
    else if (name === "home") this.select(this.tabs[0]);
    else if (name === "select")
      this.select(this.tabs.find((tab) => tab.id === value));
    else if (name === "close")
      this.close(
        Number.isInteger(value)
          ? this.tabs.find((tab) => tab.id === value)
          : active,
      );
    else if (name === "ordinal") this.select(this.tabs.at(value));
    else if (name === "next")
      this.select(this.tabs[(index + 1) % this.tabs.length]);
    else if (name === "prev") this.select(this.tabs.at(index - 1));
    else if (name === "tabs") this.tabList();
    else if (!this.settings) {
      if (name === "copy") {
        clipboard.writeText(active.url);
        this.notice("已复制链接");
      }
      if (name === "external" && website(active.url))
        await shell.openExternal(active.url);
      if (name === "reload")
        active.error ? active.load(active.url) : wc.reload();
      if (name === "back" && wc.navigationHistory.canGoBack())
        wc.navigationHistory.goBack();
      if (name === "forward" && wc.navigationHistory.canGoForward())
        wc.navigationHistory.goForward();
    }
  }
}

ipcMain.handle("command", async (event, name, value) => {
  if (
    !primary ||
    event.sender !== primary.win.webContents ||
    event.senderFrame !== event.sender.mainFrame ||
    event.senderFrame.url !== chromeURL
  )
    return;
  try {
    return { text: await primary.command(name, value) };
  } catch (error) {
    return { error: error.message };
  }
});

function start() {
  home = initialHome();
  primary = new Workspace();
}
app.whenReady().then(() => {
  const shortcut = (label, accelerator, action, value) => ({
    label,
    accelerator,
    click: () => primary?.command(action, value),
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: "appMenu" }] : []),
      {
        label: "NavHub",
        submenu: [
          shortcut("返回导航", "CmdOrCtrl+T", "home"),
          shortcut("服务器设置", "CmdOrCtrl+,", "settings"),
          { type: "separator" },
          shortcut("关闭标签页", "CmdOrCtrl+W", "close"),
          { role: "close", accelerator: "CmdOrCtrl+Shift+W" },
          ...(!mac ? [{ role: "quit" }] : []),
        ],
      },
      { role: "editMenu" },
      {
        label: "浏览",
        submenu: [
          shortcut("后退", "CmdOrCtrl+[", "back"),
          shortcut("前进", "CmdOrCtrl+]", "forward"),
          shortcut("刷新", "CmdOrCtrl+R", "reload"),
          { role: "togglefullscreen" },
        ],
      },
      {
        label: "标签页",
        submenu: [
          shortcut("下一个标签页", "Ctrl+Tab", "next"),
          shortcut("上一个标签页", "Ctrl+Shift+Tab", "prev"),
          { type: "separator" },
          ...Array.from({ length: 9 }, (_, i) =>
            shortcut(
              i === 8 ? "最后一个标签页" : "标签页 " + (i + 1),
              "CmdOrCtrl+" + (i + 1),
              "ordinal",
              i === 8 ? -1 : i,
            ),
          ),
        ],
      },
      { role: "windowMenu" },
    ]),
  );
  start();
  app.on("activate", () => {
    if (!primary) start();
  });
});
app.on("window-all-closed", () => {
  if (!mac) app.quit();
});
