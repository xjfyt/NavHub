import { describe, it, expect } from "vitest";
import { previewUrl, wallpaperScope, screenUrl } from "./wallpaperLoad";
const id = "remote-b2741105-f908-4e35-b619-5c6ad3f42389";
describe("wallpaper first paint", () => {
  it("separates the guest, user, format and collection snapshots", () => {
    expect(
      new Set([
        wallpaperScope(),
        wallpaperScope("u"),
        wallpaperScope("u", "video"),
        wallpaperScope("u", "", "video"),
      ]).size,
    ).toBe(4);
  });
  it("resolves legacy thumbnails that point to the original", () => {
    expect(previewUrl(id, "full", "full")).toBe(
      "/api/wallpapers/" + id.slice(7) + "/preview",
    );
    expect(previewUrl(id, "full", "thumb")).toBe("thumb");
    expect(previewUrl("builtin", "full", "full")).toBeUndefined();
  });
  it("does not ask an image decoder for a video preview", () => {
    expect(previewUrl(id, "full", "full", "video")).toBeUndefined();
    expect(previewUrl(id, "full", "poster", "video")).toBe("poster");
  });
});

it("offers an on-demand screen size only for local previews on small or metered devices", () => {
  const path = "/api/wallpapers/11111111-2222-3333-4444-555555555555/preview";
  expect(screenUrl(path, 390, 844)).toBe(path + "?size=screen");
  expect(screenUrl(path, 1280, 800)).toBeUndefined();
  expect(screenUrl(path, 1280, 800, true)).toBe(path + "?size=screen");
  expect(screenUrl("https://example.org/preview", 390, 844)).toBeUndefined();
});
