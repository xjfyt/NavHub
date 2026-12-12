//! Reduce the body to approved scalar fields before returning to the scheduler.
//! Upstream payloads may contain user identities, local addresses and URLs with credentials.
use reqwest::{
    header::{HeaderValue, AUTHORIZATION},
    RequestBuilder, Response,
};
use serde::Deserialize;
use serde_json::{json, Value};

const MAX_BYTES: usize = 512 * 1024;

pub(super) fn authorize(
    request: RequestBuilder,
    kind: &str,
    token: &str,
) -> Option<RequestBuilder> {
    if token.is_empty() || token.len() > 4096 || !token.bytes().all(|b| b.is_ascii_graphic()) {
        return None;
    }
    let (key, raw) = match kind {
        "kuma" => return Some(request.basic_auth("", Some(token))),
        "immich" | "syncthing" => ("x-api-key", token.to_owned()),
        "prometheus" | "qbittorrent" | "glances" | "postgres" | "redis" | "rustfs" => {
            (AUTHORIZATION.as_str(), format!("Bearer {token}"))
        }
        "beszel" => (AUTHORIZATION.as_str(), token.to_owned()),
        "proxmox" => {
            let (user, secret) = token.split_once('=')?;
            if secret.is_empty() || !user.contains('@') || !user.contains('!') {
                return None;
            }
            (AUTHORIZATION.as_str(), format!("PVEAPIToken={token}"))
        }
        _ => return None,
    };
    let mut value = HeaderValue::from_str(&raw).ok()?;
    value.set_sensitive(true);
    Some(request.header(key, value))
}

pub(super) async fn read(kind: &str, mut response: Response) -> Result<Value, &'static str> {
    if matches!(kind, "http" | "https") {
        return Ok(json!({}));
    }
    // These endpoints expect a complete HTTP 200, never a proxy's 202 or 204.
    if matches!(
        kind,
        "openlist"
            | "headscale"
            | "casdoor"
            | "outline"
            | "navhub"
            | "postgres"
            | "redis"
            | "rustfs"
    ) && response.status() != reqwest::StatusCode::OK
    {
        return Err("健康检查响应状态不匹配");
    }
    const TOO_LARGE: &str = "指标响应超过 512 KiB";
    if response
        .content_length()
        .is_some_and(|len| len > MAX_BYTES as u64)
    {
        return Err(TOO_LARGE);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "读取指标失败")? {
        if chunk.len() > MAX_BYTES - bytes.len() {
            return Err(TOO_LARGE);
        }
        bytes.extend_from_slice(&chunk);
    }
    match kind {
        "postgres" | "redis" | "rustfs" => super::exporters::parse(kind, &bytes),
        _ => parse(kind, &bytes).ok_or("指标格式不匹配"),
    }
}

#[derive(Deserialize)]
struct Immich {
    photos: u64,
    videos: u64,
    usage: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Jellyfin {
    version: String,
}

pub(super) fn version_number(raw: &str) -> Option<Value> {
    let version = raw.split(['-', '+']).next()?;
    if !(2..=4).contains(&version.split('.').count())
        || !version.split('.').all(|v| {
            v.bytes().all(|b| b.is_ascii_digit()) && v.parse::<u16>().is_ok() && v.len() <= 5
        })
    {
        return None;
    }
    Some(json!({"版本":version}))
}

fn discovery_document(bytes: &[u8]) -> Option<Value> {
    let doc: Value = serde_json::from_slice(bytes).ok()?;
    // Only inspect metadata. Never request or return URLs advertised by the issuer.
    for field in ["issuer", "authorization_endpoint", "jwks_uri"] {
        let url = url::Url::parse(doc.get(field)?.as_str()?).ok()?;
        if !matches!(url.scheme(), "https" | "http") || !url.has_host() {
            return None;
        }
    }
    let types = doc.get("response_types_supported")?.as_array()?;
    if types.is_empty()
        || !types
            .iter()
            .all(|v| v.as_str().is_some_and(|s| !s.trim().is_empty()))
    {
        return None;
    }
    Some(json!({"OIDC 发现":"可用","响应类型":types.len().to_string()}))
}

pub(super) fn parse(kind: &str, bytes: &[u8]) -> Option<Value> {
    match kind {
        "navhub" => bytes.is_empty().then(|| json!({"服务":"已就绪"})),
        "outline" => bytes
            .trim_ascii()
            .eq_ignore_ascii_case(b"OK")
            .then(|| json!({"健康检查":"通过"})),
        "headscale" => {
            let data: Value = serde_json::from_slice(bytes).ok()?;
            (data.get("status")? == "pass").then(|| json!({"数据库连接":"正常"}))
        }
        "casdoor" => discovery_document(bytes),
        "openlist" => {
            let data: Value = serde_json::from_slice(bytes).ok()?;
            if data.get("code")? != 200 {
                return None;
            }
            // The public version field may also contain a commit, frontend build and timestamp.
            let version = data
                .get("data")?
                .get("version")?
                .as_str()?
                .split_ascii_whitespace()
                .next()?;
            version_number(version.strip_prefix('v').unwrap_or(version))
        }
        "kuma" => kuma(std::str::from_utf8(bytes).ok()?),
        "immich" => {
            let data: Immich = serde_json::from_slice(bytes).ok()?;
            Some(json!({
                "照片": data.photos.to_string(),
                "视频": data.videos.to_string(),
                "已用空间": format!("{:.2} GiB", data.usage as f64 / 1073741824.0),
            }))
        }
        "jellyfin" => {
            let data: Jellyfin = serde_json::from_slice(bytes).ok()?;
            version_number(&data.version)
        }
        _ => super::metrics::parse(kind, bytes),
    }
}

fn kuma(text: &str) -> Option<Value> {
    let mut counts = [0u32; 4];
    for line in text.lines() {
        // Uptime Kuma emits one labeled sample per monitor. Only read the
        // numeric field following the last brace, never the labels.
        let Some(sample) = line.trim_start().strip_prefix("monitor_status{") else {
            continue;
        };
        let value = sample.rsplit_once('}')?.1.split_ascii_whitespace().next()?;
        let count = counts.get_mut(value.parse::<usize>().ok()?)?;
        *count += 1;
    }
    let total = counts.iter().sum::<u32>();
    (total > 0).then(|| {
        json!({
            "监控总数":total.to_string(),
            "在线":counts[1].to_string(),
            "离线":counts[0].to_string(),
            "待定":counts[2].to_string(),
            "维护":counts[3].to_string(),
        })
    })
}
