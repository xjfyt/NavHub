import { BUILTIN_MOTION_PRESETS } from "../../../constants/wallpapers";
export function extractKeyFromUrl(url: string, param: string): string {
  try {
    return new URL(url).searchParams.get(param) ?? "";
  } catch {
    return "";
  }
}

export function stripKeyFromUrl(url: string, param: string): string {
  try {
    const u = new URL(url);
    u.searchParams.delete(param);
    return u.toString();
  } catch {
    return url;
  }
}

export function injectKeyIntoUrl(
  url: string,
  param: string,
  key: string,
): string {
  if (!key.trim()) return url;
  try {
    const u = new URL(url);
    u.searchParams.set(param, key.trim());
    return u.toString();
  } catch {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}${param}=${encodeURIComponent(key.trim())}`;
  }
}

export const formatBytes = (n: number | null | undefined) => {
  if (!n || n <= 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
};

export const formatDate = (iso: string | null) => {
  if (!iso) return "从未";
  const d = new Date(iso);
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/**
 * 站点名称链接的 href：取来源 API 地址的 origin（protocol//hostname）；
 * 无法解析时退回原始字符串。
 */
export const siteOriginHref = (siteUrl: string): string => {
  try {
    const u = new URL(siteUrl);
    return `${u.protocol}//${u.hostname}`;
  } catch {
    return siteUrl;
  }
};

/**
 * 计算壁纸缩略图 / 预览图的 src：
 * 优先用独立缩略图，其次请求同源预览，旧记录兼容原图。
 * 否则退回远端 thumbnailUrl；都没有则返回 undefined。
 */
export const thumbnailSrc = (w: {
  id?: string;
  originalUrl?: string;
  thumbnailKey: string | null;
  storageKey: string | null;
  thumbnailUrl: string | null;
  mediaType: "video" | "image";
}): string | undefined => {
  const url = w.originalUrl?.split(/[?#]/, 1)[0];
  const bundled = BUILTIN_MOTION_PRESETS.find(
    (p) => p.assetUrl === url || p.thumbUrl === url || p.id === w.id,
  );
  if (bundled) return bundled.thumbUrl;
  if (
    w.id &&
    w.mediaType === "image" &&
    w.storageKey &&
    (!w.thumbnailKey || w.thumbnailKey === w.storageKey)
  )
    return "/api/wallpapers/" + w.id + "/preview";
  if (
    w.thumbnailKey &&
    (w.mediaType !== "video" || w.thumbnailKey !== w.storageKey)
  )
    return `/uploads/${w.thumbnailKey}`;
  if (w.mediaType === "image" && w.storageKey)
    return `/uploads/${w.storageKey}`;
  return w.thumbnailUrl ?? undefined;
};

/** 该壁纸是否有任意可展示的缩略图来源。 */
export const hasThumbnail = (w: {
  thumbnailKey: string | null;
  storageKey: string | null;
  thumbnailUrl: string | null;
}): boolean => Boolean(w.thumbnailUrl || w.thumbnailKey || w.storageKey);
