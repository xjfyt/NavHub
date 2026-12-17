import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const server = spawn(
  process.execPath,
  [fileURLToPath(new URL("../../scripts/drag-benchmark.mjs", import.meta.url))],
  { stdio: ["ignore", "pipe", "inherit"] },
);
const reader = createInterface({ input: server.stdout });
const reports = [],
  orders = [];
const base = await new Promise((resolve, reject) => {
  server.on("exit", () =>
    reject(
      new Error("Build frontend/dist with npm run build before measuring."),
    ),
  );
  reader.on("line", (s) => {
    if (s.startsWith("http://")) return resolve(s.split("?")[0]);
    const data = JSON.parse(s);
    (data.frames ? reports : orders).push(data);
  });
});
let b;
try {
  b = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
    headless: true,
  });
  for (let n of [30, 150, 500]) {
    const p = await b.newPage({
      viewport: { width: 1440, height: 850 },
      serviceWorkers: "block",
    });
    await p.goto(base + "?n=" + n);
    await p.locator(".nav-grid .icon-cell-inner").first().waitFor();
    await p.waitForTimeout(950);
    for (let i = 0; i < 4; i++) {
      const cells = p.locator(".nav-grid .icon-cell-inner");
      const a = await cells.nth(0).boundingBox(),
        t = await cells.nth(3).boundingBox();
      await p.mouse.move(a.x + 40, a.y + 40);
      await p.mouse.down();
      await p.mouse.move(t.x + 7, t.y + 73, { steps: 24 });
      await p.waitForTimeout(90);
      await p.mouse.up();
      await p.waitForTimeout(330);
    }
    const sample = reports.filter((r) => r.n === n);
    const data = sample.flatMap((r) => r.frames).sort((a, b) => a - b);
    console.log(
      n,
      JSON.stringify({
        drops: orders.filter((r) => r.n === n).length,
        scans: sample.map((x) => x.scans),
        reads: sample.map((x) => x.reads),
        frames: data.length,
        p95: data[Math.floor(0.95 * data.length)],
        max: data.at(-1),
      }),
    );
    assert.equal(sample.length, 4);
    assert.ok(data.length > 0);
    assert.ok(sample.every((x) => x.scans === 0 && x.reads === 0));
    assert.equal(orders.filter((r) => r.n === n).length, 4);
    await p.close();
  }
  const p = await b.newPage({
    viewport: { width: 1440, height: 850 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(10000);
  await p.goto(base);
  const shortcut = p.locator(".shortcut-dock").getByRole("button", {
    name: "图标 1",
    exact: true,
  });
  await shortcut.click({ button: "right" });
  await p.getByText("固定到快捷栏", { exact: true }).click();
  const source = await shortcut.boundingBox();
  const destination = await p
    .locator('.nav-grid [data-nav-item-id="item3"]')
    .boundingBox();
  const saved = p.waitForRequest(
    (req) => req.url().endsWith("/reorder-items"),
    {
      timeout: 10000,
    },
  );
  await p.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await p.mouse.down();
  await p.mouse.move(destination.x + 8, destination.y + 40, { steps: 18 });
  await p.mouse.up();
  const { order } = (await saved).postDataJSON();
  assert.equal(order.filter((item) => item.id === "item0").length, 1);
  assert.ok(order.findIndex((item) => item.id === "item0") > 0);
  assert.equal(await shortcut.getAttribute("data-pinned"), "true");
  await p.route("**/api/workspace/drop", async (route) => {
    const response = await p.request.get(new URL("/api/workspace", base).href);
    const { icons } = await response.json();
    await route.fulfill({
      json: {
        groupIds: ["1", "2"],
        icons: icons.map((icon) =>
          icon.id === "item0" ? { ...icon, groupId: "2", sortOrder: 0 } : icon,
        ),
        widgets: [],
        undoId: null,
      },
    });
  });
  // dnd-kit captures the click that follows mouseup for 50 ms.
  await p.waitForTimeout(80);
  await p.locator('[data-group-id="2"]').click();
  await p.locator('[data-group-id="2"].active').waitFor();
  const moved = p.waitForResponse(
    (response) => response.url().endsWith("/api/workspace/drop"),
    { timeout: 10000 },
  );
  await p.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await p.mouse.down();
  await p.mouse.move(destination.x + 8, destination.y + 40, { steps: 18 });
  await p.mouse.up();
  const drop = (await moved).request().postDataJSON();
  assert.equal(drop.id, "item0");
  assert.equal(drop.sourceGroupId, "1");
  assert.equal(drop.targetGroupId, "2");
  const movedIcon = p.locator('.nav-grid [data-nav-item-id="item0"]');
  await movedIcon.waitFor();
  await p.waitForTimeout(80);
  await p.locator('[data-group-id="1"]').click();
  await movedIcon.waitFor({ state: "detached" });
  assert.equal(await shortcut.getAttribute("data-pinned"), "true");
  await p.close();
  console.log("Dock shortcut repositions the existing desktop icon");
} finally {
  server.kill();
  await b?.close();
}
