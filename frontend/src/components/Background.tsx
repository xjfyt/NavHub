import { useEffect, useReducer, useRef, useState } from "react";
import { useAllowsMotion } from "../hooks/useWallpaperPlayback";
import {
  emptyWallpaperDisplay,
  reduceWallpaperDisplay,
  type WallpaperLayer,
} from "../utils/wallpaperDisplay";
import {
  screenUrl,
  readVideoFrame,
  rememberVideoFrame,
  IMAGE_RETRY_DELAYS_MS,
  IMAGE_LOAD_TIMEOUT_MS,
  VIDEO_READY_TIMEOUT_MS,
} from "../utils/wallpaperLoad";

interface BackgroundProps {
  theme: string;
  wallpaperUrl?: string;
  wallpaperMediaType?: "image" | "video";
  wallpaperPosterUrl?: string;
  showWallpaper?: boolean;
  onReady?: (url: string) => void;
  onFailed?: (url: string) => boolean;
}

// Each URL has a single keyed media element from loading to fade-out. Reusing
// the decoded node matters especially for videos and signed S3 redirects.
export function Background({
  theme,
  wallpaperUrl,
  wallpaperMediaType = "image",
  wallpaperPosterUrl,
  showWallpaper,
  onReady,
  onFailed,
}: BackgroundProps) {
  const [display, dispatch] = useReducer(
    reduceWallpaperDisplay,
    undefined,
    emptyWallpaperDisplay,
  );
  const allowMotion = useAllowsMotion();
  const still =
    !allowMotion &&
    wallpaperMediaType === "video" &&
    wallpaperPosterUrl &&
    wallpaperPosterUrl !== wallpaperUrl;
  const target = showWallpaper
    ? still
      ? wallpaperPosterUrl
      : wallpaperUrl
    : undefined;
  const mediaType = still ? "image" : wallpaperMediaType;
  useEffect(() => {
    dispatch({
      type: "target",
      show: !!target,
      url: target,
      posterUrl: wallpaperPosterUrl,
      mediaType,
    });
  }, [target, mediaType, wallpaperPosterUrl]);
  useEffect(() => {
    if (!display.outgoing) return;
    const timer = window.setTimeout(() => dispatch({ type: "fadeDone" }), 800);
    return () => clearTimeout(timer);
  }, [display.outgoing]);

  const layers = new Map<string, WallpaperLayer>();
  if (display.outgoing) layers.set(display.outgoing.url, display.outgoing);
  if (display.shown) layers.set(display.shown.url, display.shown);
  if (target)
    layers.set(target, {
      url: target,
      mediaType,
      posterUrl: wallpaperPosterUrl,
    });
  const poster =
    wallpaperPosterUrl ||
    (!display.shown && target && wallpaperMediaType === "video"
      ? readVideoFrame(target)
      : undefined);
  const placeholder =
    !display.shown && target && poster && poster !== target
      ? poster
      : undefined;
  return (
    <>
      <div className={`bg-layer bg-${theme}`} />
      {placeholder && (
        <div className="bg-wallpaper-frame">
          <img
            alt=""
            aria-hidden="true"
            className={
              mediaType === "video"
                ? "bg-wallpaper-video"
                : "bg-wallpaper-video bg-wallpaper-thumb"
            }
            fetchPriority="high"
            src={placeholder}
            onError={(e) => {
              e.currentTarget.style.visibility = "hidden";
            }}
            key={placeholder}
          />
        </div>
      )}
      {[...layers.values()].map((layer) => (
        <WallpaperFrame
          key={layer.url}
          allowMotion={allowMotion}
          layer={layer}
          shown={display.shown?.url === layer.url}
          fadeIn={!!display.outgoing && display.shown?.url === layer.url}
          outgoing={display.outgoing?.url === layer.url && !!display.shown}
          loading={layer.url === target && display.shown?.url !== target}
          onReady={() => {
            if (layer.url !== target) return;
            dispatch({ type: "ready", layer });
            onReady?.(wallpaperUrl ?? layer.url);
          }}
          onFailed={() => onFailed?.(wallpaperUrl ?? layer.url) ?? false}
        />
      ))}
      <div
        className={
          "bg-scene" +
          (target && (display.shown || placeholder) ? " wallpaper-on" : "")
        }
      />
      <div className="bg-noise" />
    </>
  );
}

function WallpaperFrame({
  layer,
  allowMotion,
  shown,
  fadeIn,
  outgoing,
  loading,
  onReady,
  onFailed,
}: {
  layer: WallpaperLayer;
  allowMotion: boolean;
  shown: boolean;
  fadeIn: boolean;
  outgoing: boolean;
  loading: boolean;
  onReady: () => void;
  onFailed: () => boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const media = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  const video = layer.mediaType === "video";
  const [small] = useState(() =>
    !video
      ? screenUrl(
          layer.posterUrl,
          window.innerWidth,
          window.innerHeight,
          (navigator as Navigator & { connection?: { saveData?: boolean } })
            .connection?.saveData,
        )
      : undefined,
  );
  const [fallback, setFallback] = useState(false);
  const compact = small && !fallback ? small : undefined;
  const handlers = useRef({ onReady, onFailed });
  useEffect(() => {
    const el = media.current;
    if (!(el instanceof HTMLVideoElement)) return;
    const syncPlayback = () => {
      if (document.hidden || !allowMotion || outgoing) el.pause();
      else
        void el.play().catch(() => {
          // The browser can deny autoplay. The decoded frame remains visible.
        });
    };
    syncPlayback();
    document.addEventListener("visibilitychange", syncPlayback);
    return () => {
      document.removeEventListener("visibilitychange", syncPlayback);
      el.pause();
    };
  }, [allowMotion, attempt, outgoing]);
  useEffect(() => {
    handlers.current = { onReady, onFailed };
  });
  useEffect(() => {
    const el = media.current;
    if (!el || !loading) return;
    let done = false;
    let retry: number | undefined;
    const ok = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      handlers.current.onReady();
    };
    const fail = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (compact) {
        setFallback(true);
        return;
      }
      if (handlers.current.onFailed()) return;
      const delay = IMAGE_RETRY_DELAYS_MS[attempt];
      if (delay !== undefined)
        retry = window.setTimeout(() => setAttempt((n) => n + 1), delay);
    };
    const ready = () => {
      if (el instanceof HTMLImageElement) {
        if (!el.naturalWidth) {
          fail();
          return;
        }
        if (el.decode) {
          void el.decode().then(ok, () => (el.naturalWidth ? ok() : fail()));
          return;
        }
      }
      ok();
    };
    const timer = window.setTimeout(
      fail,
      video ? VIDEO_READY_TIMEOUT_MS : IMAGE_LOAD_TIMEOUT_MS,
    );
    el.addEventListener(video ? "loadeddata" : "load", ready);
    el.addEventListener("error", fail);
    if (el instanceof HTMLImageElement && el.complete) ready();
    if (el instanceof HTMLVideoElement) {
      if (el.error) fail();
      else if (el.readyState >= 2) ready();
    }
    return () => {
      done = true;
      clearTimeout(timer);
      clearTimeout(retry);
      el.removeEventListener(video ? "loadeddata" : "load", ready);
      el.removeEventListener("error", fail);
    };
  }, [attempt, loading, video, compact]);
  return (
    <div
      className={
        "bg-wallpaper-frame" + (fadeIn ? " bg-wallpaper-frame-fade" : "")
      }
      aria-hidden="true"
      style={{
        zIndex: shown ? 1 : 0,
        opacity: shown || outgoing ? 1 : 0,
        transition:
          !shown && !outgoing && !loading ? "opacity 450ms ease-out" : "none",
      }}
    >
      {video ? (
        <video
          key={attempt}
          ref={(el) => {
            media.current = el;
          }}
          className="bg-wallpaper-video"
          src={layer.url}
          poster={layer.posterUrl}
          onPlaying={(e) => {
            if (!layer.posterUrl && !readVideoFrame(layer.url))
              rememberVideoFrame(e.currentTarget, layer.url);
          }}
          muted
          loop
          playsInline
          preload="auto"
        />
      ) : (
        <img
          key={attempt}
          alt=""
          ref={(el) => {
            media.current = el;
          }}
          className="bg-wallpaper-video"
          src={compact || layer.url}
          decoding="async"
        />
      )}
    </div>
  );
}
