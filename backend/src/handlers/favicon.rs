use crate::{
    error::{AppError, AppResult},
    state::AppState,
};
use axum::{
    body::Body,
    extract::{Query, State},
    http::{header, StatusCode},
    response::{IntoResponse, Response},
};
use deadpool_redis::redis::AsyncCommands;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::net::IpAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Mutex, Semaphore};
use url::Url;

mod fetch;
pub(crate) use fetch::client as favicon_client;

#[derive(Debug, Deserialize)]
pub struct FaviconQuery {
    #[serde(alias = "domain")]
    pub url: String,
    #[serde(default = "default_size")]
    pub sz: u16,
    pub asset: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct FaviconSearchQuery {
    #[serde(alias = "domain")]
    pub url: String,
}

#[derive(serde::Serialize)]
pub struct FaviconSearchCandidate {
    pub url: String,
    pub source: String,
}

fn default_size() -> u16 {
    DEFAULT_ICON_SIZE
}

/// INFRA-5: 允许的图标尺寸白名单。请求里的 `sz` 直接拼进上游 URL,
/// 不能让调用方传入任意值(放大攻击面 / 缓存键被任意撑开 / 上游被滥用)。
const ALLOWED_ICON_SIZES: [u16; 5] = [16, 32, 64, 128, 256];
const DEFAULT_ICON_SIZE: u16 = 64;

/// INFRA-5: 把任意请求尺寸收敛到白名单内的安全值。
/// - 命中白名单:原样保留。
/// - 落在白名单范围内但不在集合里:吸附到最接近的允许值(平手向上取)。
/// - 过小(<最小允许值)或过大(>最大允许值)等离谱取值:吸附到边界值,
///   不直接拒绝以保证 favicon 始终可返回(失败开放,返回占位图也比报错好)。
fn snap_icon_size(requested: u16) -> u16 {
    if ALLOWED_ICON_SIZES.contains(&requested) {
        return requested;
    }
    let min = ALLOWED_ICON_SIZES[0];
    let max = ALLOWED_ICON_SIZES[ALLOWED_ICON_SIZES.len() - 1];
    if requested <= min {
        return min;
    }
    if requested >= max {
        return max;
    }
    // 处于 (min, max) 之间但不命中:取绝对差最小的允许值,平手时取较大者。
    ALLOWED_ICON_SIZES
        .iter()
        .copied()
        .min_by_key(|&s| {
            let diff = (s as i32 - requested as i32).unsigned_abs();
            // 平手时偏向更大的尺寸:用 (diff, 反向尺寸) 排序键。
            (diff, u16::MAX - s)
        })
        .unwrap_or(DEFAULT_ICON_SIZE)
}

/// Probe a host through DNS and reject any address pointing at private / loopback /
/// link-local / multicast / reserved space, covering both IPv4 and IPv6.
/// `allow_private` opens a homelab escape hatch that still blocks loopback/multicast/unspecified.
pub(crate) async fn ensure_safe_target(host: &str, allow_private: bool) -> AppResult<()> {
    let host = host.trim_matches(['[', ']']);
    if host.trim_end_matches('.').eq_ignore_ascii_case("localhost") {
        return Err(AppError::BadRequest("invalid host".into()));
    }
    // If the host is itself an IP literal, validate it directly without DNS.
    if let Ok(ip) = host.parse::<IpAddr>() {
        return check_ip(ip, allow_private);
    }
    // Probe both v4 and v6 — port 0 yields all records.
    let iter = tokio::net::lookup_host((host, 0u16))
        .await
        .map_err(|e| AppError::BadRequest(format!("dns failure: {e}")))?;
    let mut saw_any = false;
    for addr in iter {
        saw_any = true;
        check_ip(addr.ip(), allow_private)?;
    }
    if !saw_any {
        return Err(AppError::BadRequest("dns: no records".into()));
    }
    Ok(())
}

fn is_cgnat_v4(v4: std::net::Ipv4Addr) -> bool {
    // RFC 6598 100.64.0.0/10
    v4.octets()[0] == 100 && (v4.octets()[1] & 0xc0) == 0x40
}

fn is_nat64_v6(v6: std::net::Ipv6Addr) -> bool {
    // Well-known NAT64 prefix 64:ff9b::/96 (and 64:ff9b:1::/48)
    let s = v6.segments();
    s[0] == 0x64 && s[1] == 0xff9b
}

fn is_documentation_v6(v6: std::net::Ipv6Addr) -> bool {
    // 2001:db8::/32
    v6.segments()[0] == 0x2001 && v6.segments()[1] == 0xdb8
}

fn check_ip(ip: IpAddr, allow_private: bool) -> AppResult<()> {
    if ip.is_loopback() || ip.is_multicast() || ip.is_unspecified() {
        return Err(AppError::BadRequest("invalid host IP".into()));
    }
    match ip {
        IpAddr::V4(v4) => {
            if v4.is_broadcast() || v4.is_documentation() {
                return Err(AppError::BadRequest("invalid host IP".into()));
            }
            // link-local(169.254/16,含云元数据 169.254.169.254)始终拒绝,
            // 不受 allow_private 影响——homelab 例外只针对 RFC1918 私网。
            if v4.is_link_local() {
                return Err(AppError::BadRequest("invalid host IP (link-local)".into()));
            }
            // CGNAT is not homelab RFC1918; always deny (SSRF / shared-carrier space).
            if is_cgnat_v4(v4) {
                return Err(AppError::BadRequest("invalid host IP (cgnat)".into()));
            }
            if !allow_private && v4.is_private() {
                return Err(AppError::BadRequest("invalid host IP (private)".into()));
            }
        }
        IpAddr::V6(v6) => {
            // Reject IPv4-mapped (::ffff:0:0/96) so attackers can't smuggle a private V4.
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return check_ip(IpAddr::V4(mapped), allow_private);
            }
            let segs = v6.segments();
            // fe80::/10 link-local — 始终拒绝
            let link_local = (segs[0] & 0xffc0) == 0xfe80;
            // fc00::/7 unique-local — 视作私网,受 allow_private 控制
            let unique_local = (segs[0] & 0xfe00) == 0xfc00;
            if link_local {
                return Err(AppError::BadRequest("invalid host IP (link-local)".into()));
            }
            if is_documentation_v6(v6) || is_nat64_v6(v6) {
                return Err(AppError::BadRequest("invalid host IP".into()));
            }
            if !allow_private && unique_local {
                return Err(AppError::BadRequest("invalid host IP (private)".into()));
            }
        }
    }
    Ok(())
}

#[derive(serde::Serialize, Deserialize)]
struct CachedIcon {
    asset: String,
    source: String,
}

// 缓存键包含协议、端口和安全策略，避免跨站复用，以及关掉内网开关后复用内网图。
fn cache_key(state: &AppState, page: &Url, size: u16) -> String {
    format!(
        "favicon:v2:{}:{}:{size}:{page}",
        state.cfg.app.favicon_allow_private_targets, state.cfg.app.tls_accept_invalid_certs
    )
}

pub async fn search(
    State(state): State<Arc<AppState>>,
    Query(q): Query<FaviconSearchQuery>,
) -> AppResult<axum::Json<Vec<FaviconSearchCandidate>>> {
    let page = site_root(&q.url).ok_or_else(|| AppError::BadRequest("invalid url".into()))?;
    let (icons, _) = lookup(&state, &page, 128, None).await?;
    let origin = urlencoding::encode(page.as_str().trim_end_matches('/'));
    Ok(axum::Json(
        icons
            .into_iter()
            .map(|icon| FaviconSearchCandidate {
                url: format!("/api/favicon?url={origin}&sz=128&asset={}", icon.asset),
                source: icon.source,
            })
            .collect(),
    ))
}

pub async fn proxy(
    State(state): State<Arc<AppState>>,
    Query(q): Query<FaviconQuery>,
) -> AppResult<Response> {
    let page = site_root(&q.url).ok_or_else(|| AppError::BadRequest("invalid url".into()))?;
    let size = snap_icon_size(q.sz);
    let (_, bytes) = lookup(&state, &page, size, Some(q.asset.as_deref().unwrap_or(""))).await?;
    if let Some(bytes) = bytes {
        let mime = detect_mime(&bytes);
        return Ok(image_response(bytes, mime));
    }
    Ok(placeholder_response(page.host_str().unwrap_or_default()))
}

type Lookup = (Vec<CachedIcon>, Option<Vec<u8>>);

// None 表示搜索候选清单，Some("") 表示旧版 URL 请求最佳图。
// asset 只匹配已发现图标的摘要，不能用它指定任意上游 URL。
fn selected(icons: &[CachedIcon], asset: &str) -> usize {
    icons.iter().position(|i| i.asset == asset).unwrap_or(0)
}

async fn read_cache(state: &AppState, key: &str, requested: Option<&str>) -> Option<Lookup> {
    let mut conn = state.redis.get().await.ok()?;
    let data: Vec<u8> = conn.get(key).await.ok()?;
    let icons: Vec<CachedIcon> = serde_json::from_slice(&data).ok()?;
    let mut image = None;
    if let Some(asset) = requested {
        if let Some(icon) = icons.get(selected(&icons, asset)) {
            let bytes: Vec<u8> = conn.get(format!("{key}:{}", icon.asset)).await.ok()?;
            if !is_valid_icon(&bytes) {
                return None;
            }
            image = Some(bytes);
        }
    }
    Some((icons, image))
}

// 固定分片避免维护无界在途表。请求取消时 RAII 自动释放锁，不遗留等待者。
static IN_FLIGHT: [Mutex<()>; 128] = [const { Mutex::const_new(()) }; 128];
// 每站最多并发六个候选，限制同时抓取的站点总数和等待时间。
static FETCH_SLOTS: Semaphore = Semaphore::const_new(12);

async fn lookup(
    state: &AppState,
    page: &Url,
    size: u16,
    requested: Option<&str>,
) -> AppResult<Lookup> {
    let key = cache_key(state, page, size);
    if let Some(hit) = read_cache(state, &key, requested).await {
        return Ok(hit);
    }
    let shard = Sha256::digest(key.as_bytes())[0] as usize % IN_FLIGHT.len();
    let _guard = tokio::time::timeout(Duration::from_secs(10), IN_FLIGHT[shard].lock())
        .await
        .map_err(|_| AppError::Unavailable("favicon busy"))?;
    if let Some(hit) = read_cache(state, &key, requested).await {
        return Ok(hit);
    }

    let _slot = tokio::time::timeout(Duration::from_secs(2), FETCH_SLOTS.acquire())
        .await
        .map_err(|_| AppError::Unavailable("favicon busy"))?
        .map_err(|_| AppError::Unavailable("favicon busy"))?;
    let allow_private = state.cfg.app.favicon_allow_private_targets;
    let host = page
        .host_str()
        .ok_or_else(|| AppError::BadRequest("invalid host".into()))?;
    tokio::time::timeout(
        Duration::from_secs(2),
        ensure_safe_target(host, allow_private),
    )
    .await
    .map_err(|_| AppError::BadRequest("dns timeout".into()))??;
    let mut results = fetch::discover(&state.favicon_client, page, allow_private, size).await;
    let icons: Vec<_> = results
        .iter()
        .map(|icon| CachedIcon {
            asset: hex::encode(Sha256::digest(&icon.bytes)),
            source: icon.source.to_string(),
        })
        .collect();
    if let Ok(mut conn) = state.redis.get().await {
        let mut pipe = deadpool_redis::redis::pipe();
        for (icon, result) in icons.iter().zip(&results) {
            pipe.set_ex(format!("{key}:{}", icon.asset), &result.bytes, 86400)
                .ignore();
        }
        // 所有图标写入后发布清单。无真图只短暂缓存，避免整天显示首字母。
        if let Ok(index) = serde_json::to_vec(&icons) {
            pipe.set_ex(&key, index, if icons.is_empty() { 15 } else { 86400 })
                .ignore();
            let _: Result<(), _> = pipe.query_async(&mut conn).await;
        }
    }
    let bytes = requested
        .and_then(|asset| results.get_mut(selected(&icons, asset)))
        .map(|icon| std::mem::take(&mut icon.bytes));
    Ok((icons, bytes))
}

fn resolve_icon_href(page: &str, href: &str) -> Option<String> {
    let href = href.trim();
    if href.is_empty() || href.starts_with('#') || href.len() > 4096 {
        return None;
    }
    let mut url = Url::parse(page).ok()?.join(href).ok()?;
    url.set_fragment(None);
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    Some(url.into())
}

// 保存导航目标时可以有路径和参数，但抓取、日志和缓存只用源站。
fn site_root(input: &str) -> Option<Url> {
    let raw = input.trim();
    if raw.is_empty() {
        return None;
    }
    let mut url = if raw.split(['?', '#']).next()?.contains("://") {
        Url::parse(raw)
    } else {
        Url::parse(&format!("https://{}", raw.trim_start_matches('/')))
    }
    .ok()?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    url.set_path("/");
    url.set_query(None);
    url.set_fragment(None);
    Some(url)
}

/// INFRA-9: 用真实文件魔数(magic bytes)校验下载到的图标确实是图片,
/// 而不是仅凭 content-type/长度这种可被上游谎报的弱信号。
/// - 二进制图片(png/jpeg/gif/webp/ico/bmp 等):交给 `infer` 按魔数识别。
/// - SVG:本质是 text/xml,`infer` 不会识别,这里显式按文本特征判定。
/// - HTML 错误页 / 任意垃圾字节:一律拒绝。
fn is_valid_icon(bytes: &[u8]) -> bool {
    if bytes.len() < 4 {
        return false;
    }
    // 二进制图片:魔数命中即接受(infer 的 is_image 覆盖 png/jpeg/gif/webp/ico/bmp/tiff 等)。
    if infer::is_image(bytes) {
        return true;
    }
    // SVG / XML 文本:infer 识别不了文本格式,显式处理。
    is_svg_bytes(bytes)
}

/// INFRA-9: SVG 是文本(text/xml),没有二进制魔数,显式按文本特征识别。
/// 跳过 UTF-8 BOM 和前导空白后,要么直接是 `<svg`,要么是 `<?xml` 声明后跟 svg 根。
fn is_svg_bytes(bytes: &[u8]) -> bool {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    let trimmed = trim_ascii_ws_start(bytes);
    if trimmed.starts_with(b"<svg") {
        return true;
    }
    if trimmed.starts_with(b"<?xml") {
        // XML 声明开头:在前面一段内容里找 "<svg",避免把任意 XML 当成图标。
        let scan_len = trimmed.len().min(512);
        return find_subslice(&trimmed[..scan_len], b"<svg").is_some();
    }
    false
}

fn trim_ascii_ws_start(mut bytes: &[u8]) -> &[u8] {
    while let [first, rest @ ..] = bytes {
        if first.is_ascii_whitespace() {
            bytes = rest;
        } else {
            break;
        }
    }
    bytes
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn detect_mime(bytes: &[u8]) -> &'static str {
    if is_svg_bytes(bytes) {
        "image/svg+xml"
    } else {
        infer::get(bytes)
            .map(|kind| kind.mime_type())
            .unwrap_or("image/x-icon")
    }
}

fn image_response(bytes: Vec<u8>, mime: &'static str) -> Response {
    // INFRA-3: 用 IntoResponse 元组构造而非 Response::builder().unwrap();
    // 后者在 header 非法时会 panic。这里改为不可失败的构造方式。
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, "private, max-age=86400"),
            (
                header::CONTENT_SECURITY_POLICY,
                "sandbox; default-src 'none'; style-src 'unsafe-inline'",
            ),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        Body::from(bytes),
    )
        .into_response()
}

fn placeholder_response(host: &str) -> Response {
    let letter = host
        .chars()
        .find(|c| c.is_ascii_alphabetic())
        .unwrap_or('?')
        .to_ascii_uppercase();
    let hash = host.bytes().fold(0u32, |acc, b| acc.wrapping_add(b as u32));
    let colors = [
        "#E57373", "#F06292", "#BA68C8", "#9575CD", "#7986CB", "#64B5F6", "#4FC3F7", "#4DD0E1",
        "#4DB6AC", "#81C784", "#AED581", "#DCE775", "#FFF176", "#FFD54F", "#FFB74D", "#FF8A65",
    ];
    let color = colors[(hash as usize) % colors.len()];

    // font-size 过大会被 viewBox 裁掉字冠/字脚，看起来像文字被截断。
    let svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="{}"/><text x="64" y="68" font-family="sans-serif" font-size="56" font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="middle">{}</text></svg>"##,
        color, letter
    );

    // INFRA-3: 同上,避免 Response::builder().unwrap() 的 panic 路径。
    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "image/svg+xml"),
            (header::CACHE_CONTROL, "private, max-age=15"),
        ],
        Body::from(svg),
    )
        .into_response()
}

pub(crate) fn extract_host(input: &str) -> Option<String> {
    let s = input.trim();
    if s.is_empty() {
        return None;
    }
    let with_scheme = if s.contains("://") {
        s.to_string()
    } else {
        format!("https://{s}")
    };
    let parsed = url::Url::parse(&with_scheme).ok()?;
    match parsed.scheme() {
        "http" | "https" => parsed.host_str().map(|h| h.to_string()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_retains_scheme_and_port_but_not_secrets() {
        for (input, expected) in [
            (
                "example.com:8443/docs?next=https://other.test/",
                "https://example.com:8443/",
            ),
            (
                "http://demo.example:8080/path?token=42#x",
                "http://demo.example:8080/",
            ),
            ("//www.example.com/", "https://www.example.com/"),
        ] {
            assert_eq!(site_root(input).unwrap().as_str(), expected);
        }
        assert!(site_root("https://user:secret@example.com").is_none());
        assert!(site_root("ftp://example.com").is_none());
    }

    #[test]
    fn proxy_serves_untrusted_svg_with_sandbox_and_correct_mime() {
        let bytes = b"\xEF\xBB\xBF  <svg></svg>".to_vec();
        let mime = detect_mime(&bytes);
        assert_eq!(mime, "image/svg+xml");
        let response = image_response(bytes, mime);
        assert_eq!(
            response.headers()[header::X_CONTENT_TYPE_OPTIONS],
            "nosniff"
        );
        assert!(response.headers()[header::CONTENT_SECURITY_POLICY]
            .to_str()
            .unwrap()
            .contains("sandbox"));
    }

    #[test]
    fn resolve_icon_href_keeps_cdn_and_relative_icons() {
        let page = "https://auth.example/";
        assert_eq!(
            resolve_icon_href(page, "https://cdn.casbin.org/img/favicon.png").as_deref(),
            Some("https://cdn.casbin.org/img/favicon.png")
        );
        assert_eq!(
            resolve_icon_href(page, "//cdn.casbin.org/img/favicon.png").as_deref(),
            Some("https://cdn.casbin.org/img/favicon.png")
        );
        assert_eq!(
            resolve_icon_href(page, "/icon.svg").as_deref(),
            Some("https://auth.example/icon.svg")
        );
        assert!(resolve_icon_href(page, "javascript:alert(1)").is_none());
        assert!(resolve_icon_href(page, "data:image/svg+xml,xxx").is_none());
    }

    #[test]
    fn rejects_loopback_even_when_private_allowed() {
        assert!(check_ip("127.0.0.1".parse().unwrap(), true).is_err());
        assert!(check_ip("::1".parse().unwrap(), true).is_err());
    }

    #[test]
    fn rejects_private_and_link_local_by_default() {
        assert!(check_ip("10.0.0.5".parse().unwrap(), false).is_err());
        assert!(check_ip("192.168.1.1".parse().unwrap(), false).is_err());
        assert!(check_ip("172.16.0.1".parse().unwrap(), false).is_err());
    }

    #[test]
    fn allows_rfc1918_private_only_when_enabled() {
        assert!(check_ip("10.0.0.5".parse().unwrap(), true).is_ok());
        assert!(check_ip("192.168.1.1".parse().unwrap(), true).is_ok());
    }

    #[test]
    fn cloud_metadata_link_local_blocked_even_when_private_allowed() {
        // SEC-4/5: 169.254.169.254 等 link-local 始终拒绝,即便开启 allow_private。
        assert!(check_ip("169.254.169.254".parse().unwrap(), true).is_err());
        assert!(check_ip("169.254.0.1".parse().unwrap(), false).is_err());
    }

    #[test]
    fn rejects_ipv4_mapped_private_in_ipv6() {
        let ip: IpAddr = "::ffff:10.0.0.1".parse().unwrap();
        assert!(check_ip(ip, false).is_err());
    }

    #[test]
    fn allows_public_ip() {
        assert!(check_ip("1.1.1.1".parse().unwrap(), false).is_ok());
        assert!(check_ip("8.8.8.8".parse().unwrap(), false).is_ok());
    }

    #[test]
    fn rejects_cgnat_and_nat64_and_docs() {
        assert!(check_ip("100.64.0.1".parse().unwrap(), true).is_err());
        assert!(check_ip("100.127.1.1".parse().unwrap(), false).is_err());
        assert!(check_ip("203.0.113.9".parse().unwrap(), false).is_err());
        let nat64: IpAddr = "64:ff9b::1".parse().unwrap();
        assert!(check_ip(nat64, false).is_err());
        let docs6: IpAddr = "2001:db8::1".parse().unwrap();
        assert!(check_ip(docs6, false).is_err());
    }

    #[test]
    fn extract_host_http_https_only() {
        assert_eq!(
            extract_host("https://example.com/foo"),
            Some("example.com".into())
        );
        assert_eq!(extract_host("example.com/foo"), Some("example.com".into()));
        assert!(extract_host("file:///etc/passwd").is_none());
        assert!(extract_host("ftp://example.com/x").is_none());
        assert!(extract_host("gopher://example.com/").is_none());
    }

    // INFRA-5: 尺寸白名单收敛。
    #[test]
    fn snap_size_keeps_whitelisted_values() {
        for s in [16u16, 32, 64, 128, 256] {
            assert_eq!(snap_icon_size(s), s);
        }
    }

    #[test]
    fn snap_size_snaps_to_nearest_in_range() {
        // 介于允许值之间:吸附到最接近的允许值。
        assert_eq!(snap_icon_size(20), 16); // 距 16 差 4, 距 32 差 12
        assert_eq!(snap_icon_size(48), 64); // 平手(距 32/64 各 16)向上取 64
        assert_eq!(snap_icon_size(100), 128); // 距 64 差 36, 距 128 差 28
        assert_eq!(snap_icon_size(33), 32);
    }

    #[test]
    fn snap_size_clamps_absurd_values() {
        // 过小 / 过大都吸附到边界,绝不放任意值进上游 URL。
        assert_eq!(snap_icon_size(0), 16);
        assert_eq!(snap_icon_size(1), 16);
        assert_eq!(snap_icon_size(15), 16);
        assert_eq!(snap_icon_size(257), 256);
        assert_eq!(snap_icon_size(9999), 256);
        assert_eq!(snap_icon_size(u16::MAX), 256);
    }

    // INFRA-9: 用魔数校验真实图片。
    #[test]
    fn valid_icon_accepts_png_magic() {
        // PNG 签名 + 一点 IHDR 填充。
        let mut png = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
        png.extend_from_slice(&[0u8; 16]);
        assert!(is_valid_icon(&png));
    }

    #[test]
    fn valid_icon_accepts_gif_jpeg_ico_webp() {
        // GIF89a
        let mut gif = b"GIF89a".to_vec();
        gif.extend_from_slice(&[0u8; 8]);
        assert!(is_valid_icon(&gif));
        // JPEG SOI + APP0
        assert!(is_valid_icon(&[0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0]));
        // ICO: 00 00 01 00
        assert!(is_valid_icon(&[0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0, 0]));
        // WEBP: RIFF....WEBP
        let webp = [
            b'R', b'I', b'F', b'F', 0x1A, 0, 0, 0, b'W', b'E', b'B', b'P', b'V', b'P', b'8', b' ',
        ];
        assert!(is_valid_icon(&webp));
    }

    #[test]
    fn valid_icon_accepts_svg_text() {
        assert!(is_valid_icon(
            br#"<svg xmlns="http://www.w3.org/2000/svg"></svg>"#
        ));
        assert!(is_valid_icon(
            br#"<?xml version="1.0"?><svg width="16"></svg>"#
        ));
        // 带 BOM + 前导空白
        assert!(is_valid_icon(b"\xEF\xBB\xBF  \n<svg></svg>"));
    }

    #[test]
    fn valid_icon_rejects_html_and_garbage() {
        assert!(!is_valid_icon(
            b"<!DOCTYPE html><html><body>404</body></html>"
        ));
        assert!(!is_valid_icon(b"<html><head></head></html>"));
        assert!(!is_valid_icon(
            b"not an image at all, just plain text bytes here"
        ));
        // 太短
        assert!(!is_valid_icon(b"ab"));
        // 普通 XML 但不是 svg
        assert!(!is_valid_icon(
            br#"<?xml version="1.0"?><rss><channel></channel></rss>"#
        ));
    }
}
