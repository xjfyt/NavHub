export const BUILTIN_ICON_PREFIX = "builtin:";

export function buildBuiltinIconUrl(name: string): string {
  return `${BUILTIN_ICON_PREFIX}${name}`;
}

export function parseBuiltinIconUrl(value?: string | null): string | null {
  if (!value || !value.startsWith(BUILTIN_ICON_PREFIX)) return null;
  return value.slice(BUILTIN_ICON_PREFIX.length) || null;
}

export function normalizeSiteUrl(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  // host:port 应按站点地址处理。未知协议、带凭据的地址不参与自动抓取。
  const hasScheme =
    /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/:?#]+:\d+(?:[/?#]|$)/.test(raw);
  if (hasScheme && !/^https?:\/\//i.test(raw)) return null;
  const withScheme = hasScheme ? raw : `https://${raw.replace(/^\/\//, "")}`;
  try {
    const parsed = new URL(withScheme);
    return parsed.hostname && !parsed.username && !parsed.password
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

export function siteOrigin(value: string): string | null {
  const normalized = normalizeSiteUrl(value);
  return normalized ? new URL(normalized).origin : null;
}

export function verifiedFavicon(url: string): boolean {
  if (!url.startsWith("/api/favicon?")) return false;
  const params = new URLSearchParams(url.slice(url.indexOf("?") + 1));
  return (
    !!params.get("url") && /^[a-f0-9]{64}$/.test(params.get("asset") || "")
  );
}

/**
 * SEC-9: 仅放行 http/https 的安全跳转地址。
 * 用户可控的图标/书签 URL 在 `window.open` / `location.href` / `<a href>` 之前必须经此过滤,
 * 否则 `javascript:`、`data:`、`vbscript:` 等伪协议会造成存储型 XSS。
 * 返回规范化后的安全 URL;不安全或无法解析时返回 null。
 */
export function safeHttpUrl(value?: string | null): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (!raw) return null;
  // 已带任意 scheme(含 javascript:)则原样解析、按 protocol 判定;否则视为缺省 https 的站点地址。
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)
    ? raw
    : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * A11Y-1: 把「站点 URL + 是否新标签页打开」决策成一个真实 <a> 的属性集合。
 *
 * 站点磁贴改用原生 <a href> 渲染后,中键 / Ctrl/Cmd-点击 / 右键复制链接等浏览器原生
 * 行为即自动可用,无需 JS 重写。href 必须经 SEC-9 的 safeHttpUrl 过滤:
 *   - 合法 http/https      → { href, (target/rel) }
 *   - javascript:/data: 等 → null(调用方据此渲染为非跳转的禁用态,绝不输出不安全 href)
 *   - 空 / null / "#" 占位  → null
 *
 * newTab 缺省为 true,以保持改造前「始终新标签页打开」的默认行为;传 false(对应
 * iconOpen="current" 偏好)时同标签页打开,不带 target / rel。
 */
export function resolveSiteLink(
  url?: string | null,
  opts?: { newTab?: boolean },
): { href: string; target?: string; rel?: string } | null {
  if (!url || url === "#") return null;
  const href = safeHttpUrl(url);
  if (!href) return null;
  const newTab = opts?.newTab ?? true;
  return newTab
    ? { href, target: "_blank", rel: "noopener noreferrer" }
    : { href };
}

export interface FaviconCandidate {
  url: string;
  source: string;
}

/**
 * 只保留服务端确认过的真实图标。
 * `/api/favicon` 在抓不到图时会返回首字母 SVG，放进候选格会把「已选图标预览」
 * 和「首字母占位」挤成一团乱字。没有真图时留给左侧的回退字符。
 */
export function mergeFaviconCandidates(
  remote: FaviconCandidate[],
): FaviconCandidate[] {
  const seen = new Set<string>();
  const out: FaviconCandidate[] = [];
  for (const candidate of remote) {
    const url = candidate.url?.trim();
    if (!url || seen.has(url)) continue;
    // 新版代理带已验证的图片摘要。兼容旧服务端返回的远程图片，忽略首字母占位。
    if (
      !verifiedFavicon(url) &&
      !/^https?:\/\//i.test(url) &&
      !/^\/brands\/[a-z0-9_-]+\.svg$/i.test(url)
    )
      continue;
    seen.add(url);
    out.push({ url, source: candidate.source || "站点图标" });
  }
  return out;
}

export function pickPreferredFavicon(
  candidates: FaviconCandidate[],
  selected?: string | null,
): string | null {
  return (
    candidates.find((candidate) => candidate.url === selected)?.url ??
    candidates[0]?.url ??
    null
  );
}

export function inferNameFromUrl(value: string): string {
  const normalized = normalizeSiteUrl(value);
  if (!normalized) return "";
  try {
    const host = new URL(normalized).hostname.replace(/^www\./, "");
    const [first] = host.split(".");
    if (!first) return host;
    return first.charAt(0).toUpperCase() + first.slice(1);
  } catch {
    return "";
  }
}
