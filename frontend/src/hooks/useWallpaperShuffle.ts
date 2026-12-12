import { useCallback, useEffect, useRef, useState } from "react";
import {
  bundledPool,
  BUNDLED_SOURCE,
  normalizeShuffleInterval,
  type WallpaperPreset,
} from "../constants/wallpapers";
import { Tweaks, RemoteWallpaperItem } from "../types";
import { api } from "../api";
import { parseCachedWallpaperPreset } from "../utils/wallpaperUrl";
import {
  pickRandomFromPool,
  shouldPickOnPoolLoad,
} from "../utils/wallpaperDisplay";
import { previewUrl, wallpaperScope } from "../utils/wallpaperLoad";

const POOL_RETRY_DELAYS_MS = [5_000, 15_000, 30_000];

// Selection is immediate. Background owns decoding, transitions and cancellation.
export function useWallpaperShuffle(tweaks: Tweaks, userId?: string) {
  const shuffleEnabled =
    tweaks.wallpaperShuffle !== false && tweaks.backgroundMode !== "theme";
  const interval = normalizeShuffleInterval(tweaks.wallpaperShuffleInterval);
  const mediaType = tweaks.wallpaperShuffleMediaType || "";
  const sourceId =
    import.meta.env.MODE === "demo"
      ? BUNDLED_SOURCE
      : tweaks.wallpaperShuffleSource || "";
  const scope = wallpaperScope(userId, mediaType, sourceId);
  const [shufflePreset, setPreset] = useState<WallpaperPreset | null>(() => {
    try {
      const raw = localStorage.getItem("navhub_last_wallpaper");
      if (!raw || JSON.parse(raw)?.scope !== scope) return null;
      return parseCachedWallpaperPreset(raw);
    } catch {
      return null;
    }
  });
  const pool = useRef<WallpaperPreset[]>([]);
  const current = useRef(shufflePreset);
  const failed = useRef(new Set<string>());
  const previousScope = useRef(scope);
  const pinnedBeforeShuffle = useRef<string | undefined>(undefined);
  const select = useCallback((next: WallpaperPreset | null) => {
    if (!next || next.assetUrl === current.current?.assetUrl) return false;
    current.current = next;
    setPreset(next);
    return true;
  }, []);
  const nextPreset = useCallback(() => {
    const candidates = pool.current.filter(
      (p) => !failed.current.has(p.assetUrl),
    );
    return select(pickRandomFromPool(candidates, current.current?.id ?? null));
  }, [select]);
  const onReady = useCallback(
    (url: string) => {
      if (url !== current.current?.assetUrl) return;
      try {
        localStorage.setItem(
          "navhub_last_wallpaper",
          JSON.stringify({ ...current.current, scope }),
        );
      } catch {
        /* quota */
      }
    },
    [scope],
  );
  const onFailed = useCallback(
    (url: string) => {
      if (url !== current.current?.assetUrl) return false;
      failed.current.add(url);
      // Bound fallback work during an outage.
      return failed.current.size <= 3 && nextPreset();
    },
    [nextPreset],
  );

  useEffect(() => {
    if (!shuffleEnabled) {
      pinnedBeforeShuffle.current = tweaks.wallpaperUrl;
      return;
    }
    const pinnedUrl = pinnedBeforeShuffle.current;
    pinnedBeforeShuffle.current = undefined;
    let alive = true;
    let retryTimer: number | undefined;
    let retries = 0;
    const changed = previousScope.current !== scope;
    previousScope.current = scope;
    pool.current = [];
    failed.current.clear();
    const params = {
      limit: 100,
      mediaType: mediaType || undefined,
      sourceId: sourceId || undefined,
    };
    const load = () => {
      api
        .wallpapers(params)
        .then((resp) => {
          if (!alive) return;
          pool.current = resp.items.map(remoteToPreset);
          const cached = current.current;
          if (
            shouldPickOnPoolLoad(
              !!cached && !changed && !failed.current.has(cached.assetUrl),
              pool.current.length,
            )
          ) {
            nextPreset();
          } else if (cached) {
            const fresh = pool.current.find((p) => p.id === cached.id);
            if (
              fresh &&
              (fresh.assetUrl !== cached.assetUrl ||
                fresh.posterUrl !== cached.posterUrl)
            ) {
              current.current = fresh;
              setPreset(fresh);
            }
          }
          // Include older images without holding up the first selection.
          if (resp.total > 100) {
            const offset =
              100 *
              (1 +
                Math.floor(Math.random() * (Math.ceil(resp.total / 100) - 1)));
            void api
              .wallpapers({ ...params, offset })
              .then((more) => {
                if (alive) pool.current.push(...more.items.map(remoteToPreset));
              })
              .catch(() => {});
          }
        })
        .catch(() => {
          if (!alive) return;
          const delay = POOL_RETRY_DELAYS_MS[retries++];
          if (delay !== undefined) retryTimer = window.setTimeout(load, delay);
        });
    };
    if (sourceId === BUNDLED_SOURCE) {
      pool.current = bundledPool(mediaType);
      const previous = current.current;
      // Entering shuffle from a pinned wallpaper should change the picture
      // even on the first click or when the cached selection is the same.
      if (pinnedUrl && (!previous || previous.assetUrl === pinnedUrl)) {
        const pinned = pool.current.find((p) => p.assetUrl === pinnedUrl);
        select(pickRandomFromPool(pool.current, pinned?.id ?? null));
      } else if (
        changed ||
        !pool.current.some((p) => p.assetUrl === previous?.assetUrl)
      )
        nextPreset();
    } else load();
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      failed.current.clear();
      nextPreset();
    }, interval * 1000);
    return () => {
      alive = false;
      clearTimeout(retryTimer);
      clearInterval(timer);
    };
  }, [
    shuffleEnabled,
    scope,
    mediaType,
    sourceId,
    interval,
    nextPreset,
    select,
    tweaks.wallpaperUrl,
  ]);
  return {
    shufflePreset,
    shuffleEnabled,
    shuffleActive: shuffleEnabled && !!shufflePreset,
    nextPreset,
    onReady,
    onFailed,
  };
}

function remoteToPreset(w: RemoteWallpaperItem): WallpaperPreset {
  return {
    id: `remote-${w.id}`,
    name: w.title ?? "在线壁纸",
    provider: w.sourceName ?? "远程壁纸库",
    providerUrl: w.pageUrl ?? "",
    sourceUrl: w.pageUrl ?? w.url,
    license: "",
    author: w.author ?? undefined,
    mediaType: w.mediaType,
    assetUrl: w.url,
    thumbUrl: w.thumbnailUrl ?? w.url,
    posterUrl: previewUrl(
      "remote-" + w.id,
      w.url,
      w.thumbnailUrl ?? undefined,
      w.mediaType,
    ),
  };
}
