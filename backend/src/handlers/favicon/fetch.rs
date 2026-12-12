use super::{check_ip, is_svg_bytes, is_valid_icon, resolve_icon_href};
use futures::{stream, StreamExt};
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::Client;
use std::{collections::HashSet, sync::Arc, time::Duration};
use tokio::time::timeout;
use url::{Host, Url};

const MAX_ICON_BYTES: usize = 3 * 1024 * 1024;
const MAX_HEAD_BYTES: usize = 384 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_millis(2500);

// 校验连接器真正使用的地址，避免校验和建立 HTTPS 连接时两次 DNS 结果不一致。
struct CheckedDns(bool);
impl Resolve for CheckedDns {
    fn resolve(&self, name: Name) -> Resolving {
        let allow_private = self.0;
        Box::pin(async move {
            let addresses: Vec<_> = tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            if addresses.is_empty()
                || addresses
                    .iter()
                    .any(|a| check_ip(a.ip(), allow_private).is_err())
            {
                return Err("invalid favicon destination".into());
            }
            Ok(Box::new(addresses.into_iter()) as Addrs)
        })
    }
}

pub(crate) fn client(allow_private: bool, accept_invalid_certs: bool) -> reqwest::Result<Client> {
    Client::builder()
        .user_agent("Mozilla/5.0 (compatible; NavHub/1.0; Site Icon Discovery)")
        .no_proxy()
        .dns_resolver(Arc::new(CheckedDns(allow_private)))
        .danger_accept_invalid_certs(accept_invalid_certs)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(REQUEST_TIMEOUT)
        .build()
}

fn valid_destination(url: &Url, allow_private: bool) -> bool {
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return false;
    }
    // reqwest 不会对 IP 字面量调用 DNS 解析器。每一跳都必须单独检查。
    match url.host() {
        Some(Host::Domain(d)) => !d.trim_end_matches('.').eq_ignore_ascii_case("localhost"),
        Some(Host::Ipv4(ip)) => check_ip(ip.into(), allow_private).is_ok(),
        Some(Host::Ipv6(ip)) => check_ip(ip.into(), allow_private).is_ok(),
        None => false,
    }
}

async fn get(client: &Client, mut url: Url, allow_private: bool) -> Option<reqwest::Response> {
    for _ in 0..=3 {
        if !valid_destination(&url, allow_private) {
            return None;
        }
        let resp = client.get(url.clone()).send().await.ok()?;
        if resp.status().is_success() {
            return Some(resp);
        }
        if !resp.status().is_redirection() {
            return None;
        }
        url = url
            .join(
                resp.headers()
                    .get(reqwest::header::LOCATION)?
                    .to_str()
                    .ok()?,
            )
            .ok()?;
    }
    None
}

// 仅取有限长度的首页前缀。截断位置可能处于多字节字符中间。
async fn from_page(client: &Client, page: Url, allow_private: bool) -> Vec<(String, &'static str)> {
    let Some(mut resp) = get(client, page, allow_private).await else {
        return Vec::new();
    };
    let mut head = Vec::new();
    while let Ok(Some(chunk)) = resp.chunk().await {
        let start = head.len().saturating_sub(6);
        head.extend_from_slice(&chunk[..chunk.len().min(MAX_HEAD_BYTES - head.len())]);
        if head.len() == MAX_HEAD_BYTES
            || head[start..]
                .windows(7)
                .any(|w| w.eq_ignore_ascii_case(b"</head>"))
        {
            break;
        }
    }
    parse_icons(&String::from_utf8_lossy(&head), resp.url().as_str())
}

fn parse_icons(html: &str, page: &str) -> Vec<(String, &'static str)> {
    use scraper::{Html, Selector};
    let document = Html::parse_document(html);
    let base = document
        .select(&Selector::parse("base[href]").unwrap())
        .next()
        .and_then(|el| resolve_icon_href(page, el.attr("href")?));
    let base = base.as_deref().unwrap_or(page);
    let mut found: Vec<_> = document
        .select(&Selector::parse("link[rel][href]").unwrap())
        .take(512)
        .filter_map(|el| {
            let kind = el.attr("rel")?.split_ascii_whitespace().find_map(|rel| {
                match rel.to_ascii_lowercase().as_str() {
                    "apple-touch-icon" | "apple-touch-icon-precomposed" => Some("触屏图标"),
                    "icon" => Some("站点图标"),
                    _ => None,
                }
            })?;
            let href = resolve_icon_href(base, el.attr("href")?)?;
            let svg = el.attr("type") == Some("image/svg+xml")
                || href.split('?').next()?.ends_with(".svg");
            let size = el
                .attr("sizes")
                .unwrap_or("")
                .split_ascii_whitespace()
                .filter_map(|s| s.split(['x', 'X']).next()?.parse::<usize>().ok())
                .max()
                .unwrap_or(if kind == "触屏图标" { 180 } else { 32 });
            Some((if svg { 513 } else { size.min(512) }, href, kind))
        })
        .collect();
    found.sort_by_key(|v| std::cmp::Reverse(v.0));
    let mut seen = HashSet::new();
    found
        .into_iter()
        .filter(|v| seen.insert(v.1.clone()))
        .take(6)
        .map(|(_, url, source)| (url, source))
        .collect()
}

pub(super) struct Icon {
    pub bytes: Vec<u8>,
    pub source: &'static str,
    quality: usize,
}

async fn load(
    client: &Client,
    url: &str,
    source: &'static str,
    allow_private: bool,
) -> Option<Icon> {
    let mut resp = get(client, Url::parse(url).ok()?, allow_private).await?;
    if resp
        .content_length()
        .is_some_and(|len| len > MAX_ICON_BYTES as u64)
    {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = resp.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_ICON_BYTES {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    if !is_valid_icon(&bytes) {
        return None;
    }
    let quality = if is_svg_bytes(&bytes) {
        513
    } else if let Ok(size) = imagesize::blob_size(&bytes) {
        let side = size.width.min(size.height);
        if side < 8 || size.width.max(size.height) > 4096 {
            return None;
        }
        side.min(512)
    } else if bytes.starts_with(&[0, 0, 1, 0]) && bytes.len() > 22 {
        // ICO 可能包含多个分辨率，部分解析器无法识别。
        32
    } else {
        return None;
    };
    Some(Icon {
        bytes,
        source,
        quality,
    })
}

async fn collect_icons(
    client: &Client,
    urls: Vec<(String, &'static str)>,
    allow_private: bool,
    icons: &mut Vec<Icon>,
) {
    let mut jobs = stream::FuturesUnordered::new();
    for (url, source) in urls {
        jobs.push(async move {
            timeout(REQUEST_TIMEOUT, load(client, &url, source, allow_private))
                .await
                .ok()
                .flatten()
        });
    }
    while let Some(icon) = jobs.next().await {
        if let Some(icon) = icon {
            if !icons.iter().any(|i| i.bytes == icon.bytes) {
                icons.push(icon);
            }
        }
    }
}

// 仅在普通公网域名本站抓取失败时询问第三方，只发送域名。
// 开启内网模式后不向第三方披露任何站点。
fn external_allowed(page: &Url, allow_private: bool) -> bool {
    !allow_private
        && page.port().is_none()
        && page.domain().is_some_and(|domain| {
            domain.contains('.')
                && ![
                    ".lan",
                    ".local",
                    ".internal",
                    ".home",
                    ".arpa",
                    ".localhost",
                    ".test",
                ]
                .iter()
                .any(|suffix| domain.trim_end_matches('.').ends_with(suffix))
        })
}

pub(super) async fn discover(
    client: &Client,
    page: &Url,
    allow_private: bool,
    size: u16,
) -> Vec<Icon> {
    let direct = format!("{page}favicon.ico");
    let (links, fallback) = tokio::join!(
        timeout(
            REQUEST_TIMEOUT,
            from_page(client, page.clone(), allow_private)
        ),
        timeout(
            REQUEST_TIMEOUT,
            load(client, &direct, "默认图标", allow_private)
        )
    );
    let mut links = links.unwrap_or_default();
    links.retain(|(url, _)| url != &direct);
    if links.is_empty() && !matches!(fallback, Ok(Some(_))) {
        links.push((format!("{page}apple-touch-icon.png"), "触屏图标"));
    }
    let mut icons: Vec<_> = fallback.ok().flatten().into_iter().collect();
    // 超时保留已完成的结果，慢 CDN 不拖住其余候选。
    let _ = timeout(
        Duration::from_millis(2600),
        collect_icons(client, links, allow_private, &mut icons),
    )
    .await;
    if icons.is_empty() && external_allowed(page, allow_private) {
        let host = page.domain().unwrap_or_default();
        let services = vec![
            (format!("https://icons.duckduckgo.com/ip3/{host}.ico"), "DuckDuckGo"),
            (format!("https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&url=https://{host}&size={size}"), "Google")
        ];
        collect_icons(client, services, false, &mut icons).await;
    }
    icons.sort_by_key(|i| (std::cmp::Reverse(i.quality), i.source));
    icons.truncate(4);
    icons
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_selects_large_icons_resolves_base_and_deduplicates() {
        let html = r#"<head><base href="/app/">
            <link rel="shortcut ICON" href="16.png" sizes="16x16">
            <link rel="apple-touch-icon-precomposed" href="//cdn.example/180.png">
            <link rel="ICON" href="brand.svg">
            <link rel="icon" href="brand.svg#duplicate">
            <link rel="icon" href="app.png" sizes="32x32 192x192">
            <link rel="icon" href="javascript:void(0)">
            <link rel="icon" href="https://user:password@example.com/">
            <link rel="preconnect" href="https://cdn.example/"></head>"#;
        let links = parse_icons(html, "https://example.com/welcome/");
        assert_eq!(
            links.iter().map(|l| l.0.as_str()).collect::<Vec<_>>(),
            [
                "https://example.com/app/brand.svg",
                "https://example.com/app/app.png",
                "https://cdn.example/180.png",
                "https://example.com/app/16.png",
            ]
        );
    }

    #[test]
    fn private_targets_do_not_leak_to_external_services() {
        for site in [
            "http://home.lan",
            "https://wiki",
            "https://app.local",
            "http://10.0.0.1",
            "http://company.example:8080",
        ] {
            assert!(!external_allowed(&Url::parse(site).unwrap(), false));
        }
        let public = Url::parse("https://www.example.com").unwrap();
        assert!(external_allowed(&public, false));
        assert!(!external_allowed(&public, true));
    }

    #[test]
    fn validates_each_redirect_destination() {
        for site in [
            "http://127.0.0.1/",
            "http://[::1]",
            "http://[::ffff:127.0.0.1]",
            "http://169.254.169.254/",
            "https://localhost./",
            "ftp://example.com/",
            "https://u:p@example.com/",
        ] {
            assert!(!valid_destination(&Url::parse(site).unwrap(), true));
        }
        let private = Url::parse("http://10.0.0.1:8888").unwrap();
        assert!(!valid_destination(&private, false));
        assert!(valid_destination(&private, true));
    }

    #[tokio::test]
    #[ignore = "requires public network access"]
    async fn live_site_icons() {
        let http = client(false, false).unwrap();
        let mut sites = 0;
        for site in [
            "https://www.baidu.com",
            "https://github.com",
            "https://www.rust-lang.org",
            "https://developer.mozilla.org",
        ] {
            let now = std::time::Instant::now();
            let icons = discover(&http, &Url::parse(site).unwrap(), false, 128).await;
            eprintln!(
                "{} {:?} {:?}",
                site,
                now.elapsed(),
                icons
                    .iter()
                    .map(|i| (i.source, i.quality, i.bytes.len()))
                    .collect::<Vec<_>>()
            );
            sites += usize::from(!icons.is_empty());
        }
        assert!(sites > 0);
    }
}
