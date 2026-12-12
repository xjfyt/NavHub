import { describe, expect, it } from "vitest";
import {
  BUILTIN_MOTION_PRESETS,
  buildWallpaperTweaks,
  bundledPool,
  findWallpaperPreset,
  inferWallpaperMediaType,
} from "./wallpapers";
import { allowsMotion } from "../hooks/useWallpaperPlayback";

describe("内置动态壁纸", () => {
  it("视频与首帧海报随应用部署，来源、授权和旧版偏好字段齐全", () => {
    const seen = new Set<string>();
    for (const preset of BUILTIN_MOTION_PRESETS) {
      expect(seen.has(preset.id)).toBe(false);
      seen.add(preset.id);
      const stem =
        import.meta.env.BASE_URL +
        "wallpapers/" +
        preset.id.replace(/^motion-/, "");
      expect(preset.assetUrl).toBe(stem + ".mp4");
      expect(preset.posterUrl).toBe(stem + ".jpg");
      expect(inferWallpaperMediaType(preset.assetUrl)).toBe("video");
      expect(preset.sourceUrl).toMatch(/^https:\/\//);
      expect(preset.license).toBeTruthy();
      expect(findWallpaperPreset(preset.id)).toBe(preset);
      expect(buildWallpaperTweaks(preset)).toMatchObject({
        backgroundMode: "wallpaper",
        wallpaperId: preset.id,
        wallpaperUrl: preset.assetUrl,
        wallpaperMediaType: "video",
        wallpaperPosterUrl: preset.posterUrl,
      });
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });
  it("静态轮换使用独立海报，追加时不修改内置目录", () => {
    const videos = bundledPool("video");
    expect(videos).toEqual(BUILTIN_MOTION_PRESETS);
    videos.pop();
    const stills = bundledPool("image");
    expect(stills).toHaveLength(videos.length + 1);
    for (const p of stills) {
      expect(p.mediaType).toBe("image");
      expect(p.assetUrl).toMatch(/\.jpg$/);
      expect(p.posterUrl).toBeUndefined();
    }
  });
  it("默认遵从减少动态效果与省流偏好，显式选择优先", () => {
    expect(allowsMotion("auto", false)).toBe(true);
    expect(allowsMotion("auto", true)).toBe(false);
    expect(allowsMotion("auto", false, true)).toBe(false);
    expect(allowsMotion("play", true, true)).toBe(true);
    expect(allowsMotion("pause", false)).toBe(false);
  });
});
