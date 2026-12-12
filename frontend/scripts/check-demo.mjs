// Run only after a demo build. Pages serves the site under a repository path.
import {
  readFileSync,
  rmSync,
  readdirSync,
  writeFileSync,
  statSync,
} from "node:fs";
import assert from "node:assert/strict";
import { join } from "node:path";
const root = "dist-demo";
const index = readFileSync(join(root, "index.html"), "utf8");
assert.match(index, /NavHub · 在线演示/);
assert.doesNotMatch(
  index,
  /navhub_swr|navhub_guest|manifest.webmanifest|(?:src|href)="\//,
);
for (const [, file] of index.matchAll(/(?:href|src)="\.\/([^"]+)"/g))
  assert(statSync(join(root, file)).isFile(), file);
for (const file of ["sw.js", "manifest.webmanifest"])
  rmSync(join(root, file), { force: true });
const files = readdirSync(root, { recursive: true });
for (const name of files) {
  assert(!/\.map$|\.toml$|(^|\/)\.env|\.sql$/i.test(name), name);
  if (!/\.(css|js|html)$/i.test(name)) continue;
  const text = readFileSync(join(root, name), "utf8");
  assert.doesNotMatch(
    text,
    /serviceWorker\.register\(|navhub_swr_v1|https?:\/\/(localhost|127\.0\.0\.1):\d+/i,
    name,
  );
}
assert(files.includes("wallpapers/CREDITS.txt"));
writeFileSync(join(root, ".nojekyll"), "");
