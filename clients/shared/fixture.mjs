// Run with Node 22+. Two loopback origins exercise navigation without visiting a third party.
import { createServer } from "node:http";
import { once } from "node:events";
import { pathToFileURL } from "node:url";

const page = (title, content) => `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>${title}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:18px system-ui;max-width:700px;margin:2rem auto;padding:0 16px;color:#172e52}
a,button,input{font:inherit;padding:12px;display:block;margin:10px 0}
button,a{color:white;background:#2156bd;border-radius:10px;text-decoration:none;border:none;cursor:pointer}
input{max-width:85%}</style><h2>${title}</h2>${content}</html>`;

export async function startFixture(port = 18765, otherPort = 18766) {
  const servers = [];
  async function listen(n, handle) {
    const server = createServer((req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Frame-Options", "DENY");
      handle(req, res);
    });
    server.listen(n, "127.0.0.1");
    await once(server, "listening");
    servers.push(server);
    return "http://127.0.0.1:" + server.address().port;
  }
  function close() {
    for (const server of servers) server.close();
  }
  let home;
  const other = await listen(otherPort, (req, res) => {
    if (req.url === "/approve") {
      res.end(
        page(
          "模拟授权",
          `
        <a id="allow" href="${home}/auth/callback?code=test">同意</a>
        <a id="deny" href="${home}/auth/callback?error=denied">拒绝</a>`,
        ),
      );
    } else if (req.url === "/redirect") {
      res.writeHead(302, { Location: "/article" });
      res.end();
    } else if (req.url === "/next") {
      res.end(page("第二页", '<p id="next">请按返回键回到文章</p>'));
    } else {
      res.end(
        page(
          "站外文章",
          '<a id="next" href="/next">阅读下一页</a><a id="child" target="_blank" href="/next">新窗口阅读</a>',
        ),
      );
    }
  });
  try {
    home = await listen(port, (req, res) => {
      const authed = /(?:^|; )fixture=1(?:;|$)/.test(req.headers.cookie || "");
      switch (req.url) {
        case "/auth/login?return_to=%2F":
          res.writeHead(307, {
            "Set-Cookie": "flow=test; SameSite=Lax; HttpOnly; Path=/auth",
            Location: other.replace("127.0.0.1", "localhost") + "/approve",
          });
          res.end();
          break;
        case "/auth/callback?code=test":
        case "/auth/callback?error=denied": {
          const ok =
            req.url.endsWith("code=test") &&
            /(?:^|; )flow=test(?:;|$)/.test(req.headers.cookie || "");
          const cookies = ["flow=; HttpOnly; Path=/auth; Max-Age=0"];
          if (ok)
            cookies.push(
              "fixture=1; SameSite=Lax; HttpOnly; Path=/; Max-Age=600",
            );
          res.writeHead(307, {
            "Set-Cookie": cookies,
            Location: ok ? "/" : "/?nh_sso=error",
          });
          res.end();
          break;
        }
        case "/auth/status":
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              authenticated: authed,
              passwordEnabled: true,
              ssoEnabled: true,
              appName: "NavHub",
            }),
          );
          break;
        case "/toggle":
          if (req.method !== "POST") {
            res.writeHead(405);
            res.end();
            break;
          }
          res.writeHead(303, {
            "Set-Cookie": `fixture=1; SameSite=Strict; HttpOnly; Path=/; Max-Age=${authed ? 0 : 600}`,
            Location: "/",
          });
          res.end();
          break;
        case "/unavailable":
          res.writeHead(503);
          res.end("unavailable");
          break;
        case "/away":
          res.writeHead(302, { Location: other + "/article" });
          res.end();
          break;
        default:
          res.end(
            page(
              "NavHub 客户端验收",
              `
            <input id="memo" placeholder="关闭网页后应保留输入">
            <a id="blank" href="${other}/article" target="_blank" rel="noopener noreferrer">图标 · 新窗口</a>
            <button id="popup" onclick="window.open('${other}/redirect','_blank','noopener,noreferrer')">搜索 · 弹窗及重定向</button>
            <a id="current" href="${other}/article">普通链接 · 当前页</a>
            <button id="assign" onclick="location.assign('${other}/article')">Dock · 当前页跳转</button>
            <a id="same" href="/article" target="_blank">同源新窗口</a>
            <button id="sso" onclick="location.href='/auth/login?return_to=%2F'">测试单点登录</button>
            <form method="post" action="/toggle"><button id="session">${authed ? "注销测试会话" : "建立测试会话"}</button></form>
            <small>仅模拟 HttpOnly Cookie，不使用账号或密码。</small>`,
            ),
          );
      }
    });
    return { home, other, close };
  } catch (err) {
    close();
    throw err;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const fixture = await startFixture();
  console.log(fixture.home, fixture.other);
}
