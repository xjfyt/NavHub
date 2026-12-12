// Run after building frontend/dist. This loopback-only page serves synthetic
// data for measuring same-group sorting. It never calls a NavHub backend.
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../frontend/dist/", import.meta.url));
function workspace(n) {
  const group = (id, name) => ({
    id,
    name,
    icon: "grid",
    ownerId: "demo",
    pushed: false,
    sortOrder: Number(id),
    readOnly: false,
  });
  const icons = Array.from({ length: n }, (_, i) => ({
    id: "item" + i,
    groupId: "1",
    name: "图标 " + (i + 1),
    url: "https://example.test/",
    size: "sq",
    color: i % 6,
    letter: String.fromCharCode(65 + (i % 26)),
    isFolder: false,
    imageStyle: "plain",
    imageRadius: "rounded",
    sortOrder: i,
    folderItems: [],
    readOnly: false,
  }));
  icons[6] = {
    ...icons[6],
    isFolder: true,
    name: "文件夹",
    folderItems: icons.slice(8, 12).map((i, j) => ({ ...i, id: "child" + j })),
  };
  return {
    groups: [group("1", "工作"), group("2", "空分类")],
    icons,
    widgets: [],
    preferences: {
      tweaks: { backgroundMode: "theme", wallpaperShuffle: false },
      customEngines: [],
      pushedGroupWallpapers: {},
      sidebarOrder: [],
    },
    iframeWhitelist: [],
    guest: false,
  };
}

// Count only icon rects and whole-document searches for nav items. Layout
// reads of containers, CSS animation time and network latency are separate.
function measure() {
  let run = false,
    scans = 0,
    reads = 0,
    moves = 0,
    frames = [],
    last;
  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    if (run && this.dataset.navItemType === "icon") reads++;
    return rect.call(this);
  };
  const qa = Document.prototype.querySelectorAll;
  Document.prototype.querySelectorAll = function (s) {
    if (run && s.includes("data-nav-item-type")) scans++;
    return qa.call(this, s);
  };
  function frame(t) {
    if (!run) return;
    if (last) frames.push(Math.round(t - last));
    last = t;
    requestAnimationFrame(frame);
  }
  addEventListener(
    "mousedown",
    () => {
      run = true;
      scans = reads = moves = 0;
      frames = [];
      last = null;
      requestAnimationFrame(frame);
    },
    true,
  );
  addEventListener(
    "mousemove",
    () => {
      if (run) moves++;
    },
    true,
  );
  addEventListener(
    "mouseup",
    () => {
      if (!run) return;
      run = false;
      fetch(
        "/report?" +
          new URLSearchParams({
            scans,
            reads,
            moves,
            frames: frames.join(","),
          }),
      );
    },
    true,
  );
}
const html = readFileSync(root + "index.html", "utf8").replace(
  "</head>",
  "<script>(" + measure.toString() + ")()</script></head>",
);
let n = 30;
const server = createServer(async (req, res) => {
  const { pathname: p, searchParams: query } = new URL(
    req.url,
    "http://localhost",
  );
  const json = (x) => {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(x));
  };
  if (p === "/auth/status")
    return json({
      authenticated: true,
      ssoEnabled: false,
      appName: "NavHub drag benchmark",
      mustChangePassword: false,
    });
  if (p === "/api/workspace") return json(workspace(n));
  if (p === "/api/me")
    return json({
      id: "demo",
      username: "demo",
      displayName: "Test",
      role: "user",
      hasPassword: false,
    });
  if (p.endsWith("/reorder-items")) {
    let body = "";
    for await (const part of req) {
      body += part;
      if (body.length > 256000) {
        res.writeHead(413).end();
        return;
      }
    }
    try {
      const order = JSON.parse(body).order;
      console.log(
        JSON.stringify({ n, order: order.slice(0, 6).map((i) => i.id) }),
      );
      return json({});
    } catch {
      res.writeHead(400).end();
      return;
    }
  }
  if (p === "/report") {
    const frames =
      query.get("frames")?.split(",").map(Number).filter(Boolean) ?? [];
    console.log(
      JSON.stringify({
        n,
        scans: Number(query.get("scans")),
        reads: Number(query.get("reads")),
        moves: Number(query.get("moves")),
        frames,
      }),
    );
    return json({});
  }
  if (p.startsWith("/api/")) return json([]);
  if (p === "/") {
    n = [30, 150, 500].includes(Number(query.get("n")))
      ? Number(query.get("n"))
      : 30;
    res.setHeader("Content-Type", "text/html;charset=utf-8");
    return res.end(html);
  }
  const file = resolve(root, "." + p);
  if (
    !file.startsWith(root) ||
    !statSync(file, { throwIfNoEntry: false })?.isFile() ||
    p === "/sw.js"
  ) {
    res.writeHead(404);
    return res.end();
  }
  res.setHeader(
    "Content-Type",
    { ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" }[
      extname(p)
    ] || "application/octet-stream",
  );
  res.end(readFileSync(file));
});
server.listen(0, "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + server.address().port + "/?n=30"),
);
