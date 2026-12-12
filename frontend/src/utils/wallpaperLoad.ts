export const IMAGE_RETRY_DELAYS_MS = [1_000, 3_000, 8_000, 15_000];
export const IMAGE_LOAD_TIMEOUT_MS = 20_000;
export const VIDEO_READY_TIMEOUT_MS = 12_000;

export function wallpaperScope(userId?: string, mediaType = "", sourceId = "") {
  return JSON.stringify([userId || "guest", mediaType, sourceId]);
}

// Old saved entries often point "thumbnail" to the full original.
export function previewUrl(
  id?: string,
  url?: string,
  poster?: string,
  type?: string,
) {
  if (poster && poster !== url) return poster;
  if (type !== "video" && id && /^remote-[a-f0-9-]{36}$/i.test(id))
    return "/api/wallpapers/" + id.slice(7) + "/preview";
  return undefined;
}

// Keep the original asset identity for shuffle, retries and preference sync.
export function screenUrl(
  poster: string | undefined,
  width: number,
  height: number,
  saveData = false,
) {
  if (!poster || !/^\/api\/wallpapers\/[a-f0-9-]{36}\/preview$/i.test(poster))
    return;
  if (saveData || Math.max(width, height) <= 1024)
    return poster + "?size=screen";
}

const VIDEO_FRAME_KEY = "navhub_video_frame_v1";
export function readVideoFrame(url: string) {
  try {
    const entry = JSON.parse(sessionStorage.getItem(VIDEO_FRAME_KEY) || "null");
    if (
      entry?.url === url &&
      /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(entry.frame)
    )
      return String(entry.frame);
  } catch {
    /* tab storage unavailable */
  }
}
export function rememberVideoFrame(video: HTMLVideoElement, url: string) {
  // Only same-origin uploads, one thumbnail per tab. Do not persist signed URLs.
  if (
    !/^\/uploads\/[a-z0-9_.%/-]+$/i.test(url) ||
    !video.videoWidth ||
    !video.videoHeight
  )
    return;
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(320 / video.videoWidth, 240 / video.videoHeight, 1);
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = canvas.toDataURL("image/jpeg", 0.68);
    sessionStorage.setItem(VIDEO_FRAME_KEY, JSON.stringify({ url, frame }));
  } catch {
    /* cross-origin media or storage unavailable */
  }
}
