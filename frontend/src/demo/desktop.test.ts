import { describe, it, expect } from "vitest";
import { demoDesktop } from "./desktop";
describe("Pages", () => {
  it("uses only the public read-only catalog and bundled media", () => {
    const ws = demoDesktop();
    expect(ws.guest).toBe(true);
    expect(ws.groups).toHaveLength(5);
    for (const g of ws.groups) {
      const sites = ws.icons.filter((i) => i.groupId === g.id);
      expect(sites).toHaveLength(8);
      expect(
        sites.every(
          (i) =>
            i.readOnly &&
            i.imageUrl?.startsWith("/brands/") &&
            i.url?.startsWith("https://"),
        ),
      ).toBe(true);
    }
    expect(new Set(ws.icons.map((i) => i.id)).size).toBe(ws.icons.length);
    expect(ws.widgets.map((w) => w.widget)).toEqual(["search"]);
    expect(ws.preferences.tweaks.wallpaperUrl).toBe("/wallpapers/sea.mp4");
    expect(ws.preferences.tweaks.dockEnabled).toBe(true);
  });
});
