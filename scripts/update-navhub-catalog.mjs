// With frontend dependencies installed, regenerate the offline skill catalog.
// Use --check to verify the committed copy without changing it.
import assert from "node:assert/strict";
import { access, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../frontend/", import.meta.url);
const output = new URL("../skills/navhub/assets/catalog.json", import.meta.url);
const require = createRequire(new URL("package.json", root));
const { createServer } = await import(pathToFileURL(require.resolve("vite")));
// Load the same TypeScript registry as the app, without listening on a port.
const vite = await createServer({
  root: fileURLToPath(root),
  configFile: false,
  appType: "custom",
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});

try {
  const { WIDGET_KINDS, WIDGET_SIZE_DIMENSIONS } = await vite.ssrLoadModule(
    "/src/widgets/index.tsx",
  );
  const widgets = Object.create(null);
  for (const { id, name, defaultSize = "medium" } of WIDGET_KINDS) {
    assert(
      id && name && !widgets[id] && WIDGET_SIZE_DIMENSIONS[defaultSize],
      id,
    );
    widgets[id] = [name, defaultSize];
  }

  const groups = require("./src/constants/starterGroups.json");
  const { brandForHost } = await vite.ssrLoadModule("/src/utils/brandIcons.ts");
  const brands = Object.create(null);
  for (const { sites } of groups) {
    for (const { id, url, aliases } of sites) {
      await access(new URL(`public/brands/${id}.svg`, root));
      for (const host of [new URL(url).hostname, ...aliases]) {
        const key = host
          .toLowerCase()
          .replace(/^www\./, "")
          .replace(/\.$/, "");
        assert.equal(brandForHost(key)?.url, `/brands/${id}.svg`, key);
        brands[key] = id;
      }
    }
  }

  const content = JSON.stringify({ widgets, brands }, null, 2) + "\n";
  if (process.argv.includes("--check")) {
    assert.equal(
      await readFile(output, "utf8"),
      content,
      "Run node scripts/update-navhub-catalog.mjs",
    );
  } else {
    await writeFile(output, content);
  }
  console.log(
    `${WIDGET_KINDS.length} widgets, ${new Set(Object.values(brands)).size} brands, ${Object.keys(brands).length} hosts`,
  );
} finally {
  await vite.close();
}
