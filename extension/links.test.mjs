import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { home, bookmark, destination } from "./links.mjs";
test("仅申请 activeTab 和 storage，不注入网页或申请站点权限", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("./manifest.json", import.meta.url)),
  );
  assert.deepEqual(manifest.permissions.sort(), ["activeTab", "storage"]);
  for (const field of [
    "host_permissions",
    "content_scripts",
    "optional_permissions",
    "background",
  ])
    assert.equal(field in manifest, false);
});
test("只支持 HTTPS 或本机 HTTP，配置不含查询、凭证和片段", () => {
  for (const url of [
    "https://site.test",
    "http://localhost",
    "http://127.0.0.1:8088",
    "http://[::1]",
  ])
    assert.equal(home(url), url + "/");
  for (const bad of [
    null,
    "",
    "file:///test",
    "chrome://settings",
    "https://site.test?#secret",
    "https://u:p@site.test",
    "https://site.test/?token=1",
    "http://localhost.bad.test",
    "http://localhost@bad.test",
    "javascript:void(0)",
    "data:text/plain,X",
  ])
    assert.equal(home(bad), null);
});
test("草稿只携带规范化的站点与路径，不传递凭证、令牌、锚点或过长链接", () => {
  const input = "https://user:password@site.test/x/y?key=VALUE&secret=abc#tab";
  assert.equal(bookmark(input), "https://site.test/x/y");
  assert.equal(
    destination("https://nav.test/sub/", input),
    "https://nav.test/sub/#navhub-add=https://site.test/x/y",
  );
  assert.equal(destination("http://nav.test", input), null);
  assert.equal(bookmark("https://site.test/" + "a".repeat(2048)), null);
  assert.equal(bookmark("chrome://settings/"), null);
});
