import { useSyncExternalStore } from "react";

const key = "navhub_wallpaper_playback";
const reducedMotion = "(prefers-reduced-motion: reduce)";
type PlayMode = "auto" | "play" | "pause";

function connection() {
  return (
    navigator as Navigator & {
      connection?: EventTarget & { saveData?: boolean };
    }
  ).connection;
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia(reducedMotion);
  const network = connection();
  media.addEventListener("change", onChange);
  network?.addEventListener("change", onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener(key, onChange);
  return () => {
    media.removeEventListener("change", onChange);
    network?.removeEventListener("change", onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener(key, onChange);
  };
}

let inMemory: PlayMode | undefined;
function readMode(): PlayMode {
  if (inMemory) return inMemory;
  try {
    const mode = localStorage.getItem(key);
    return mode === "play" || mode === "pause" ? mode : "auto";
  } catch {
    return "auto";
  }
}

export function setWallpaperPlayback(value: string) {
  if (value !== "play" && value !== "pause" && value !== "auto") return;
  try {
    localStorage.setItem(key, value);
    inMemory = undefined;
  } catch {
    // Device storage can be unavailable in private windows.
    inMemory = value;
  }
  window.dispatchEvent(new Event(key));
}

export function useWallpaperPlayback() {
  return useSyncExternalStore(subscribe, readMode);
}

export function allowsMotion(
  mode: PlayMode,
  reduced: boolean,
  saveData = false,
) {
  return mode === "play" || (mode === "auto" && !reduced && !saveData);
}

function canPlay() {
  return allowsMotion(
    readMode(),
    window.matchMedia(reducedMotion).matches,
    connection()?.saveData,
  );
}

export function useAllowsMotion() {
  return useSyncExternalStore(subscribe, canPlay);
}
