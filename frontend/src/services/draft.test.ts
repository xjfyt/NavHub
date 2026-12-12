import { it, expect } from "vitest";
import { toDraft, fromSource, validate } from "./draft";
import { resolveEndpoint, validAddress, chooseScope } from "./network";
import type { Service } from "./api";
const imported = fromSource({
  name: "媒体",
  category: "家",
  url: "https://example.org/player?token=secret#id",
});
const item: Service = {
  ...imported,
  id: "a",
  canEdit: true,
  external: null,
  internal: null,
  localUrl: "http://media.lan:8096",
  localTarget: "local",
  shared: true,
  shareLocal: true,
};
it("imports only the website path into a new private draft", () => {
  expect(imported.publicUrl).toBe("https://example.org/player");
  expect(imported.shared).toBe(false);
  expect(imported.publicTarget).toBe("");
  expect(validate(imported)).toBe("");
  expect(validate(fromSource())).not.toBe("");
});
it("rejects unsafe and ambiguous links", () => {
  for (const value of [
    "//localhost",
    "javascript:alert(1)",
    "https://root@example.org",
    "https://user:pass@example.com",
    "http://",
    "file:///example",
    "http:\\test",
    "https://site/path\n",
  ]) {
    expect(validAddress(value)).toBe(false);
    expect(fromSource({ url: value, name: "A", category: "" }).publicUrl).toBe(
      "",
    );
  }
});
it("writes only editable values and unsets detached permissions and targets", () => {
  expect(toDraft({ ...item, localUrl: " " })).toEqual({
    ...imported,
    shared: true,
  });
  expect(toDraft({ ...item, shared: false }).shareLocal).toBe(false);
  expect(validate({ ...item, shareLocal: false, publicUrl: "" })).not.toBe("");
});
it("matches only configured entry hosts, without probing the browser network", () => {
  const hosts = ["DASH.lan."];
  expect(chooseScope("auto", hosts, "dash.lan")).toBe("internal");
  expect(chooseScope("auto", hosts, "dash.lan.example")).toBe("external");
  expect(chooseScope("auto", [], "127.0.0.1")).toBe("external");
  expect(resolveEndpoint(item, "auto", hosts, "dash.lan").url).toBe(
    item.localUrl,
  );
  expect(resolveEndpoint(item, "external", hosts, "dash.lan").url).toBe(
    item.publicUrl,
  );
  expect(
    resolveEndpoint({ ...item, publicUrl: "" }, "external", hosts, "dash.lan")
      .url,
  ).toBe("");
  expect(
    resolveEndpoint({ ...item, localUrl: "" }, "internal", hosts).url,
  ).toBe(item.publicUrl);
});
