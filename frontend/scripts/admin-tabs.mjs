// Run after "npm run build". All session, workspace and admin data is synthetic.
// Requests never reach a NavHub backend, including actions under confirmation.
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";

const users = ["root", "reader"].map((username, index) => ({
  id: String(index + 1),
  username,
  displayName: index ? "测试读者" : "测试管理员",
  email: username + "@example.org",
  avatarUrl: index ? "/test-unreadable-avatar.svg" : "/icon.svg",
  role: index ? "user" : "superadmin",
  casdoorBound: index === 1,
  hasPassword: index === 0,
  createdAt: "2026-01-01",
  lastSeenAt: null,
}));
const groups = ["研发", "设计"].map((name, index) => ({
  name,
  id: "g" + index,
  ownerId: "1",
  ownerName: "测试管理员",
  icon: "grid",
  pushed: false,
  pushTargetType: "all",
  pushAllowEdit: false,
  sortOrder: index,
  readOnly: false,
}));
const workspace = {
  groups,
  guest: false,
  icons: [
    {
      id: "bookmark1",
      name: "笔记",
      url: "https://notes.example.org/doc?code=private#fragment",
      groupId: groups[0].id,
      sortOrder: 0,
      iconType: "text",
      iconValue: "N",
      size: "sq",
    },
  ],
  widgets: [
    {
      id: "w-monitor",
      groupId: groups[0].id,
      widget: "service-pulse",
      wSpan: 6,
      wRow: 6,
      config: {},
      sortOrder: 0,
    },
  ],
  iframeWhitelist: [],
  preferences: {
    tweaks: { wallpaperShuffle: false, backgroundMode: "theme" },
    customEngines: [],
    pushedGroupWallpapers: {},
    sidebarOrder: [],
  },
};
const fixtures = {
  "/auth/status": {
    authenticated: true,
    ssoEnabled: true,
    passwordEnabled: false,
    appName: "NavHub",
    mustChangePassword: false,
  },
  "/api/me": users[0],
  "/api/services/search-sources": ["知识库"],
  "/api/admin/fleet/usage": {
    today: "2024-02-29",
    rows: [
      {
        deviceId: "host0",
        day: "2024-02-23",
        rx: 2048,
        tx: 1024,
        intervals: 2,
      },
    ],
  },
  "/api/admin/fleet": {
    devices: ["边缘网关", "数据存储", "应用服务"].map((name, i) => ({
      id: "host" + i,
      name,
      kind: "host",
      state: "ok",
      lastSeen: 1780286400,
      threshold: 90,
      deadlineSecs: 180,
      cpu: [26, 39, 53][i],
      memory: [42, 68, 59][i],
      disk: [23, 78, 42][i],
      stats: {
        location: [
          { lat: 31, lon: 121 },
          { lat: 51, lon: 0 },
          { lat: 37, lon: -122 },
        ][i],
        probes: [
          {
            name: ["数据存储", "应用服务", "边缘网关"][i],
            kind: "icmp",
            sent: 10,
            received: 10,
            latencyMs: 63.2,
          },
        ],
        rxBps: 180000,
        txBps: 32000,
        readBps: 60000,
        writeBps: 300000,
        load1: 0.2 + i * 0.24,
        uptimeSecs: 543212 + i * 89000,
        memoryBytes: 2 ** (32 + i),
        diskBytes: 2 ** (36 + i),
        docker: ["web", "api", "cache", "storage", "worker", "metrics"].map(
          (name, j) => ({
            name,
            state: "running",
            health: j < 4 ? "healthy" : undefined,
            cpu: j + 1,
            memoryBytes: 2 ** (23 + j),
          }),
        ),
      },
      recent: Array.from({ length: 30 }, (_, j) => ({
        probes: [
          {
            name: ["数据存储", "应用服务", "边缘网关"][i],
            kind: "icmp",
            sent: 10,
            received: j === 10 ? 8 : 10,
            latencyMs: 63.2,
          },
        ],
        at: 1780286400 - (29 - j) * 60,
        rxBps:
          120000 + Math.sin((i + 1) * j) * 32000 + Math.cos(j * 0.68) * 50000,
        txBps: 56000 + Math.sin(i + 1 + j * 0.7) * 20000 + Math.cos(j) * 18000,
        cpu: 26,
      })),
    })),
    events: [],
  },
  "/api/services": {
    items: [
      {
        id: "svc1",
        name: "图册",
        category: "家庭",
        description: "",
        publicUrl: "https://gallery.example.org",
        localUrl: "http://home.lan",
        publicTarget: "",
        localTarget: "",
        canEdit: true,
        shared: false,
        shareLocal: false,
        maintenance: false,
        external: null,
        internal: null,
      },
    ],
    targets: [],
    localHosts: [],
  },
  "/api/workspace": workspace,
  "/api/admin/dashboard": {
    totalUsers: users.length,
    onlineUsers: 1,
    totalGroups: groups.length,
    totalIcons: 0,
    totalFolders: 0,
    totalWidgets: 0,
    totalWallpapers: 0,
    wallpaperImageCount: 0,
    wallpaperVideoCount: 0,
    wallpaperSourcesTotal: 0,
    wallpaperSourcesEnabled: 0,
    previewReady: 0,
    previewRetry: 0,
    totalIconAssets: 0,
    iconAssetSourcesTotal: 0,
    iconAssetSourcesEnabled: 0,
    topWallpaperSources: [],
    rolesDistribution: { user: 1, superadmin: 1 },
    recentAudit: [],
  },
  "/api/admin/users": users,
  "/api/admin/messages": [
    {
      id: "m1",
      title: "例行维护",
      content: "升级服务",
      level: "info",
      targetType: "all",
      createdAt: "2026-01-02",
    },
  ],
  "/api/admin/sso": {
    enabled: true,
    issuer: "https://example.org",
    clientId: "demo",
    clientSecretSet: true,
    redirectUri: "https://example.org/callback",
    scopes: ["openid"],
  },
  "/api/admin/audit": [
    {
      id: 1,
      actorName: "reader",
      action: "change_role",
      kind: "user",
      ts: "2026-01-02",
      target: "测试用户",
      detail: { old: "user", role: "admin" },
    },
  ],
  "/api/admin/settings": { system: { enable_drag: false } },
};
const server = await preview({
  build: { outDir: process.env.NAVHUB_TEST_DIST || "dist" },
  preview: { host: "127.0.0.1", port: 0, strictPort: true, proxy: {} },
});
const base = server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  const p = await browser.newPage({
    viewport: { width: 1440, height: 920 },
    locale: "zh-CN",
  });
  p.setDefaultTimeout(6000);
  const searches = [];
  const issues = [],
    mutations = [];
  p.on("pageerror", (error) => issues.push(error.message));
  p.on("console", (message) => {
    if (["warning", "error"].includes(message.type()))
      issues.push(message.text().slice(0, 180));
  });
  await p.route("**/*", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!request.url().startsWith(base)) return route.abort();
    if (path === "/test-unreadable-avatar.svg")
      return route.fulfill({
        contentType: "image/svg+xml",
        body: "unreadable",
      });
    if (path === "/api/services/search" && request.method() === "POST") {
      searches.push(request.postDataJSON());
      return route.fulfill({
        json: [{ title: "操作手册", url: "https://docs.example.org/doc/1" }],
      });
    }
    if (request.method() !== "GET") {
      mutations.push([request.method(), path]);
      return route.fulfill({ json: {} });
    }
    if (/^\/(auth|api)\//.test(path))
      return route.fulfill({ json: fixtures[path] ?? [] });
    return route.continue();
  });
  const text = (value) => p.getByText(value, { exact: true });
  const label = (value) => p.getByLabel(value, { exact: true });
  const tab = async (name) => {
    await p.locator(".admin-tabs").getByText(name, { exact: true }).click();
    await p.locator(`section[aria-label="${name}"]`).waitFor();
  };
  const cancel = async (title) => {
    const dialog = p.getByRole("dialog", { name: title, exact: true });
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  };
  // A cold start mounts the guest shell before /api/me resolves. Do not
  // discard a valid extension draft or submit it automatically on either mount.
  await p.goto(
    base +
      "#navhub-add=https://user:test@draft.example.org/doc?code=private#fragment",
  );
  await p.locator("#ai-url").waitFor();
  assert.equal(
    await p.locator("#ai-url").inputValue(),
    "https://draft.example.org/doc",
  );
  assert.equal(p.url(), base);
  await cancel("添加图标");
  assert.deepEqual(mutations, []);
  await label("服务中心").waitFor();
  const launcher = await p.locator(".sidebar-launchpad").boundingBox();
  const avatar = await p.locator(".avatar-btn").boundingBox();
  assert.ok(launcher.y + launcher.height <= avatar.y);
  assert.equal(await p.locator(".sidebar-launchpad + .avatar-btn").count(), 1);
  const pulse = p.locator(".svc-pulse");
  await pulse.locator(".svc-pulse-count").waitFor();
  assert.match(await pulse.innerText(), /1 未监控/);
  await pulse.click();
  await p.locator(".svc-pulse-detail").waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "detached" });
  await p.keyboard.press("Alt+k");
  const command = label("搜索网站、服务和操作");
  await command.fill("安装过程");
  const source = p.locator(".command-sources button");
  await source.waitFor();
  assert.deepEqual(searches, []);
  await source.click();
  const result = p.locator(".command-sources a");
  await result.waitFor();
  assert.equal(
    await result.getAttribute("href"),
    "https://docs.example.org/doc/1",
  );
  assert.deepEqual(searches, [{ source: "知识库", query: "安装过程" }]);
  await command.fill("图册");
  await result.waitFor({ state: "detached" });
  await p.getByRole("option", { name: /图册/ }).waitFor();
  await p.keyboard.press("Enter");
  await text("打开外网").waitFor();
  await label("放大窗口").click();
  await label("还原窗口").click();
  await text("添加服务").click();
  await text("从桌面网站填入").click();
  await label("搜索桌面网站").fill("notes.example.org");
  await p.locator(".svc-import-list button").click();
  assert.equal(await label("服务名称").inputValue(), "笔记");
  assert.equal(
    await p.locator(".service-address input").first().inputValue(),
    "https://notes.example.org/doc",
  );
  await cancel("添加服务");
  await text("监控面板").click();
  const graph = p.locator(".mon-canvas").first();
  await graph.waitFor();
  assert.equal(await p.locator(".mon-server").count(), 3);
  await graph.press("Home");
  assert.equal(await graph.getAttribute("aria-valuenow"), "0");
  await graph.press("End");
  assert.equal(await graph.getAttribute("aria-valuenow"), "29");
  if (process.env.NAVHUB_MONITOR_SHOT) {
    await graph.blur();
    await p.mouse.move(2, 2);
    await p.waitForTimeout(480);
    await p
      .locator(".wb-window")
      .screenshot({ path: process.env.NAVHUB_MONITOR_SHOT });
  }
  await p.locator(".mon-dock").first().click();
  assert.equal(await p.locator(".mon-table tbody tr").count(), 6);
  await label("选择主机").selectOption("");
  await label("监控搜索").fill("web");
  assert.equal(await p.locator(".mon-table tbody tr").count(), 3);
  await label("容器状态").selectOption("quiet");
  await text("没有匹配的容器").waitFor();
  await p.getByRole("button", { name: "网络", exact: true }).click();
  assert.equal(await p.locator(".mon-wide").count(), 3);
  assert.equal(await p.locator(".route-pin").count(), 3);
  assert.equal(await p.locator(".route-world svg > g").count(), 3);
  assert.equal(await p.locator(".route-world .ops-beam").count(), 1);
  await label("定位 应用服务").click();
  assert.equal(await label("来源节点").inputValue(), "host2");
  await label("放大地图").click();
  await text("2×").waitFor();
  await label("全球视图").click();
  if (process.env.NAVHUB_MAP_SHOT) {
    await p.mouse.move(2, 2);
    await p.waitForTimeout(450);
    await p
      .locator(".wb-window")
      .screenshot({ path: process.env.NAVHUB_MAP_SHOT });
  }
  await p.getByRole("button", { name: "流量", exact: true }).click();
  await label("账单月份").waitFor();
  assert.equal(await p.locator(".meter-bars button").count(), 29);
  await label("账单月份").selectOption("2024-01");
  assert.equal(await p.locator(".meter-bars button").count(), 0);
  await p.getByRole("button", { name: "看板", exact: true }).click();
  await text("自定义看板").click();
  const heads = p.locator(".board-head");
  await heads.first().dragTo(heads.nth(1));
  assert.match(await heads.first().innerText(), /最近事件/);
  await label("前移资源占用").click();
  assert.match(await heads.first().innerText(), /资源占用/);
  await p.locator(".board-choices").getByText("资源占用").click();
  assert.equal(await heads.count(), 6);
  await p.locator(".board-controls").getByText("取消").click();
  assert.equal(await p.locator(".board-panel").count(), 7);
  await text("巡检摘要").click();
  await text("导出摘要").waitFor();
  await text("服务概览").click();
  await label("新建空间").click();
  await text("家庭影音").click();
  assert.equal(await label("空间名称").inputValue(), "家庭影音");
  await cancel("新建空间");
  await label("关闭服务中心").click();
  await p.getByRole("button", { name: "服务中心", exact: true }).click();
  await text("打开外网").waitFor();
  await p.getByRole("button", { name: "内网", exact: true }).click();
  await text("打开内网").waitFor();
  await label("编辑服务").click();
  await label("共享给登录成员").check();
  await label("同时共享内网入口").check();
  await text("保存服务").click();
  await cancel("确认共享服务");
  await p.keyboard.press("Escape");
  await p.locator(".service-edit").waitFor({ state: "hidden" });
  await p.keyboard.press("Escape");
  await p.locator(".avatar-btn").click();
  await p.locator(".user-menu").getByText("管理后台", { exact: true }).click();
  const accountAvatar = p.locator(".admin-account .admin-user-avatar img");
  await accountAvatar.waitFor();
  await p.waitForFunction(
    () => document.querySelector(".admin-account img")?.naturalWidth > 0,
  );
  assert.equal(await accountAvatar.getAttribute("src"), "/icon.svg");
  await tab("服务中心");
  await text("打开内网").waitFor();
  await label("搜索服务").fill("empty");
  assert.equal(await p.locator(".svc-tile").count(), 0);
  await label("搜索服务").fill("");
  await text("添加服务").click();
  await label("服务名称").fill("自托管");
  await text("保存服务").click();
  await text("请至少填写一个访问地址").waitFor();
  await cancel("添加服务");
  await tab("用户管理");
  await p
    .locator(".admin-table .admin-user-avatar")
    .filter({ hasText: "测试" })
    .waitFor();
  await label("搜索用户").fill("reader@");
  await label("来源筛选").selectOption("sso");
  await label("测试读者 (@reader) 的角色").selectOption("admin");
  await cancel("修改用户角色");
  assert.equal(await label("测试读者 (@reader) 的角色").inputValue(), "user");
  await label("角色筛选").selectOption("admin");
  await text("没有匹配的用户").waitFor();
  await text("清除筛选").click();
  assert.equal(await p.locator(".admin-table tbody tr").count(), 2);
  await tab("消息推送");
  await label("搜索推送历史").fill("没有这条");
  await text("没有匹配的消息").waitFor();
  await label("消息标题").fill("测试公告");
  await label("消息正文").fill("测试正文");
  await label("推送范围").selectOption("user");
  await label("搜索目标用户").fill("reader");
  await label("目标用户").selectOption("2");
  await text("立即推送").click();
  await cancel("确认推送消息");
  assert.equal(await label("消息标题").inputValue(), "测试公告");
  await tab("推送分类");
  await label("推送 研发").click();
  await label("推送范围").selectOption("user");
  await label("目标用户").selectOption("2");
  await p.getByRole("checkbox").check();
  await text("确认推送").click();
  await cancel("确认推送分类");
  await p.getByRole("dialog", { name: "配置推送" }).getByText("取消").click();
  await label("推送 设计").click();
  assert.equal(await label("推送范围").inputValue(), "all");
  assert.equal(await p.getByRole("checkbox").isChecked(), false);
  await p.keyboard.press("Escape");
  await tab("SSO 接入");
  await text("编辑配置").click();
  assert.equal(await label("客户端密钥").inputValue(), "");
  assert.ok(await label("SSO 全局主身份验证").isDisabled());
  await text("取消").click();
  await label("SSO 全局主身份验证").click();
  await cancel("关闭单点登录");
  await tab("审计日志");
  await label("每页记录数").selectOption("20");
  await p.locator(".adm-actor").click();
  assert.equal(await label("搜索审计日志").inputValue(), "reader");
  await text("详情").click();
  await p.locator(".adm-audit-detail pre").waitFor();
  await tab("系统设置");
  await p.getByLabel("显示配置键和来源").check();
  await text("enable_drag_sort").waitFor();
  await label("公开访问（仅保存配置）").click();
  await cancel("危险操作确认");
  assert.deepEqual(mutations, []);
  assert.deepEqual(issues, []);
  console.log(
    "Admin tabs OK · 7 pages, no writes, no console warnings or errors",
  );
} finally {
  await browser?.close();
  await server.close();
}
