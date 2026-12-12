import { useEffect, useState } from "react";
import { api } from "../api";
import { brandForHost } from "../utils/brandIcons";
import {
  mergeFaviconCandidates,
  pickPreferredFavicon,
  siteOrigin,
  type FaviconCandidate,
} from "../utils/iconSources";

type Result = {
  origin: string;
  attempt: number;
  icons: FaviconCandidate[];
  error?: string;
};

// 用 origin 作为选择和响应的作用域，改路径不会重查，改域名会立即移除旧预览。
export function useSiteIcons(
  value: string,
  active: boolean,
  originalUrl?: string | null,
  originalImage?: string | null,
) {
  const origin = siteOrigin(value);
  const brand = origin ? brandForHost(new URL(origin).hostname) : undefined;
  const [result, setResult] = useState<Result | null>(null);
  const [choice, setChoice] = useState<{
    origin: string | null;
    url: string;
  } | null>(null);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [retry, setRetry] = useState({ origin: "", attempt: 0 });
  const attempt = origin === retry.origin ? retry.attempt : 0;
  const existing =
    origin && originalImage && siteOrigin(originalUrl || "") === origin
      ? originalImage
      : null;
  const local: FaviconCandidate[] = [];
  if (existing?.startsWith("/api/favicon?") || existing?.startsWith("/brands/"))
    local.push({ url: existing, source: "当前图标" });
  if (brand) local.push({ url: brand.url, source: "品牌图标" });

  const matching = result?.origin === origin ? result : null;
  const current = matching?.attempt === attempt ? matching : null;
  const icons = mergeFaviconCandidates([
    ...local,
    ...(matching?.icons ?? []),
    ...(choice?.origin === origin
      ? [{ url: choice.url, source: "已选图标" }]
      : []),
  ]).filter((i) => !failed.has(i.url));
  const selected = pickPreferredFavicon(
    icons,
    choice?.origin === origin ? choice.url : null,
  );
  const shouldFetch =
    active && origin && !current && (attempt > 0 || icons.length === 0);
  useEffect(() => {
    if (!shouldFetch || !origin) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        api
          .faviconSearch(origin, controller.signal)
          .then((icons) => {
            if (!controller.signal.aborted)
              setResult({ origin, attempt, icons });
          })
          .catch((error: unknown) => {
            if (controller.signal.aborted) return;
            const blocked =
              error instanceof Error &&
              /private|invalid host/i.test(error.message);
            setResult({
              origin,
              attempt,
              icons: [],
              error: blocked
                ? "服务器不允许访问该地址"
                : "暂时无法获取站点图标",
            });
          });
      },
      attempt ? 0 : 320,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [origin, attempt, shouldFetch]);

  return {
    brandName: brand?.name,
    selected,
    // 快速回车时也保留自动图标来源。代理与搜索共用缓存，不阻塞保存。
    pendingUrl: shouldFetch && origin ? api.faviconUrl(origin, 128) : null,
    panel: {
      normalizedUrl: origin,
      isSearchingUrl: !!shouldFetch,
      searchNote: current?.error || (icons.length ? null : "未找到可用图标"),
      autoImageUrls: icons,
      selectedAutoImageUrl: selected,
      onSelectAutoImageUrl: (url: string) => setChoice({ origin, url }),
      onImageError: (url: string) =>
        setFailed((prev) => new Set(prev).add(url)),
      onRetry: () => {
        if (!origin) return;
        setFailed(new Set());
        setRetry({ origin, attempt: attempt + 1 });
      },
    },
  };
}
