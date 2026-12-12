import { createDockActivity, dockSites } from "../utils/dockActivity";
import { expect, it } from "vitest";
import { collectPins } from "./ShortcutDock";
import type { IconView } from "../types";

const links = Array.from(
  { length: 12 },
  (_, i) => ({ id: String(i), url: "https://example.org/" + i }) as IconView,
);
it("maintains pin order, ignoring duplicates, inaccessible links and folders", () => {
  const icons = [
    ...links,
    { ...links[0], id: "folder", isFolder: true },
    { ...links[0], id: "invalid", url: "javascript:void(0)" },
  ];
  expect(
    collectPins(icons, ["5", "folder", "old", "invalid", "2", "5"]).map(
      (i) => i.id,
    ),
  ).toEqual(["5", "2"]);
});
it("uses at most ten links and accepts older preferences", () => {
  expect(collectPins(links)).toHaveLength(0);
  expect(
    collectPins(
      links,
      links.map((i) => i.id),
    ),
  ).toHaveLength(10);
});

it("shows a launcher even before any links are pinned", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { Dock } = await import("./ShortcutDock");
  const noop = () => {};
  const html = renderToStaticMarkup(
    createElement(Dock, {
      pins: [],
      showLaunchpad: noop,
      open: noop,
      sites: [],
      activity: createDockActivity(undefined, null),
      pin: noop,
      openCtx: noop,
      changePins: noop,
      hideDock: noop,
    }),
  );
  expect(html).toContain('aria-label="启动器"');
});

it("starts with six sites and prioritizes pins, then frequent and recent visits", () => {
  const history = createDockActivity(undefined, null);
  const ranked = () =>
    dockSites(links, [links[8]], history.snapshot()).map((i) => i.id);
  expect(ranked()).toEqual(["8", "0", "1", "2", "3", "4"]);
  ["7", "6", "7", "5", "8", "old"].forEach(history.record);
  expect(ranked()).toEqual(["8", "7", "5", "6", "0", "1"]);
  history.hide("7");
  expect(ranked()).not.toContain("7");
  history.reset();
  expect(ranked()).toEqual(["8", "0", "1", "2", "3", "4"]);
});

it("keeps activity local to the user and does not store site URLs", () => {
  const saved = new Map<string, string>();
  const storage = {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => {
      saved.set(k, v);
    },
  };
  const read = (user?: string) => createDockActivity(user, storage);
  read("one").record("7");
  expect(read("one").snapshot().visits).toEqual([["7", 1]]);
  expect(read("two").snapshot().visits).toEqual([]);
  expect(read().snapshot().visits).toEqual([]);
  expect([...saved.values()].join("")).not.toContain("https://");
  for (const key of saved.keys()) saved.set(key, "broken");
  expect(read("one").snapshot().visits).toEqual([]);
});

it("caps automatic suggestions at eight, and keeps all ten explicit pins", () => {
  const history = createDockActivity(undefined, null);
  links.forEach((i) => history.record(i.id));
  const usage = history.snapshot();
  expect(dockSites(links, [], usage)).toHaveLength(8);
  const pins = links.slice(0, 10);
  expect(dockSites(links, pins, usage)).toEqual(pins);
});
