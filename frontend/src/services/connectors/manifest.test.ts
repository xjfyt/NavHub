import { it, expect } from "vitest";
import { duplicates, parseManifest } from "./manifest";
const item = {
  name: "媒体",
  publicUrl: "https://media.lan",
  localUrl: "http://nas.home:8096",
};
const manifest = (items: unknown[]) => ({ version: 1, items });
it("imports only private and unmonitored links", () => {
  expect(parseManifest(manifest([item]))[0]).toEqual({
    ...item,
    category: "Docker",
    description: "",
    shared: false,
    shareLocal: false,
    publicTarget: "",
    localTarget: "",
    maintenance: false,
  });
});
it("never loads credentials, unexpected fields or malformed links", () => {
  for (const bad of [
    { shared: true },
    { localTarget: "x" },
    { name: " " },
    { localUrl: "javascript:alert(1)" },
    { publicUrl: "http://me@example.org" },
    { localUrl: "https://demo/?token=abc" },
    { description: "\n" },
  ])
    expect(() => parseManifest(manifest([{ ...item, ...bad }]))).toThrow();
  for (const bad of [
    { version: 2, items: [item] },
    null,
    manifest(Array(129).fill(item)),
  ])
    expect(() => parseManifest(bad)).toThrow();
});
it("deduplicates both directions across the directory and the file", () => {
  const prev = {
    ...parseManifest(manifest([item]))[0],
    id: "id",
    external: null,
    internal: null,
    canEdit: true,
  };
  const rows = parseManifest(
    manifest([
      item,
      { name: "a", localUrl: "https://MEDIA.lan:443/" },
      { name: "b", publicUrl: item.localUrl },
      { name: "e", localUrl: "http://demo.local" },
      { name: "e2", publicUrl: "http://demo.local/" },
    ]),
  );
  expect(
    duplicates(rows, { items: [prev], localHosts: [], targets: [] }),
  ).toEqual([true, true, true, false, true]);
});
