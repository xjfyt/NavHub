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
} finally {
  server.kill();
  await b?.close();
}
