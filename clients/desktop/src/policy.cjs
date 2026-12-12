const { createHash } = require("node:crypto");

const DEMO = "https://xjfyt.github.io/NavHub/";

function website(raw) {
  if (
    typeof raw !== "string" ||
    !/^https?:\/\/[^/]/i.test(raw) ||
    /[\s\\\u0000-\u001f\u007f]/.test(raw) ||
    raw.split("/")[2].includes("@")
  )
    return null;
  try {
    const url = new URL(raw);
    return url.username || url.password ? null : url;
  } catch {
    return null;
  }
}

function instance(raw, debug = false) {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (/[?#]/.test(value) || value.length > 2048) return null;
  const url = website(value);
  if (!url || url.href.length > 2048) return null;
  if (
    url.protocol !== "https:" &&
    !(debug && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
  )
    return null;
  return url.href;
}

function partition(home, main) {
  const key = createHash("sha256").update(home).digest("hex");
  return "persist:navhub-" + (main ? "home-" : "web-") + key;
}

function route(home, raw, main = true, popup = false) {
  const url = website(raw);
  if (!url) return "block";
  const entry = new URL(home);
  if (url.origin === entry.origin && /^\/auth\/login\/?$/.test(url.pathname))
    return "sso";
  if (popup) return "child";
  if (!main) return "stay";
  const prefix = entry.pathname.replace(/\/$/, "");
  return entry.origin === url.origin &&
    (url.pathname === prefix || url.pathname.startsWith(prefix + "/"))
    ? "stay"
    : "child";
}

// Probe without sharing a user's session. Follow only same-origin redirects.
async function probe(home, request = fetch) {
  const signal = AbortSignal.timeout(10000);
  async function fetchPage(address) {
    let url = new URL(address, home);
    for (let n = 0; n < 5; n++) {
      const response = await request(url.href, {
        signal,
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
      });
      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.has("location")
      ) {
        await response.body?.cancel();
        const target = new URL(response.headers.get("location"), url);
        if (target.origin !== url.origin || !website(target.href)) {
          throw new Error(
            "服务器要求跳转到其他地址，请核对后手动填写目标地址。",
          );
        }
        url = target;
        continue;
      }
      if (response.ok) return response;
      await response.body?.cancel();
      if ([401, 403].includes(response.status))
        throw new Error("该地址需要额外认证，请检查访问权限。");
      throw new Error("服务器返回 HTTP " + response.status + "，请检查地址。");
    }
    throw new Error("重定向次数过多，请检查服务器配置。");
  }
  const page = await fetchPage(home);
  await page.body?.cancel();
  if (!page.headers.get("content-type")?.includes("text/html"))
    throw new Error("该地址没有返回网页。");
  if (home === DEMO) return "已连接演示站，数据仅在本次浏览中有效。";
  const status = await fetchPage("/auth/status");
  const chunks = [];
  let size = 0;
  for await (const chunk of status.body || []) {
    if ((size += chunk.byteLength) > 65536) break;
    chunks.push(chunk);
  }
  let auth;
  try {
    auth = JSON.parse(Buffer.concat(chunks).toString());
  } catch {}
  if (size > 65536 || typeof auth?.authenticated !== "boolean") {
    throw new Error("未识别到 NavHub，请填写部署首页的地址。");
  }
  return "连接成功，可使用此 NavHub。";
}

module.exports = { DEMO, website, instance, partition, route, probe };
