//! One bounded, read-only check against a deployment-defined target.
//! The scheduler never receives the URL, raw errors, headers or response body.
mod adapters;
mod config;
mod discovery;
mod exporters;
mod metrics;
pub(crate) use discovery::discover;

pub use config::{Config, Target};

use crate::config::AppConfig;
pub(crate) use config::allowed;
use config::Endpoint;
use reqwest::{tls::TlsInfo, Client, Response};
use serde_json::{json, Value};
use std::{net::SocketAddr, time::Duration};
use tokio::{
    net::{lookup_host, TcpStream},
    time::{timeout, Instant},
};
use url::{Host, Url};

const DEADLINE: Duration = Duration::from_secs(6);

pub fn targets(cfg: &AppConfig) -> Vec<Target> {
    cfg.services.targets.iter().map(Target::from).collect()
}

pub fn local_hosts(cfg: &AppConfig) -> Vec<String> {
    cfg.services.local_hosts.clone()
}

#[derive(Debug)]
pub struct Reading {
    pub state: String,
    pub latency_ms: Option<i32>,
    pub http_status: Option<i32>,
    pub cert_days: Option<i32>,
    pub cert_expires_at: Option<i64>,
    pub reason: String,
    pub metrics: Value,
}

impl Reading {
    fn new(state: &str, reason: &str) -> Self {
        Self {
            state: state.into(),
            latency_ms: None,
            http_status: None,
            cert_days: None,
            cert_expires_at: None,
            reason: reason.into(),
            metrics: json!({}),
        }
    }

    fn down(reason: &str) -> Self {
        Self::new("down", reason)
    }

    fn unknown(reason: &str) -> Self {
        Self::new("unknown", reason)
    }
}

pub async fn probe(cfg: &AppConfig, id: &str) -> Option<Reading> {
    let endpoint = cfg.services.targets.iter().find(|t| t.id == id)?;
    let start = Instant::now();
    let mut result = timeout(DEADLINE, run(endpoint))
        .await
        .unwrap_or_else(|_| Reading::down("检查超时"));
    if result.state != "unknown" {
        let elapsed = start.elapsed();
        result.latency_ms = Some(elapsed.as_millis().min(i32::MAX as u128) as i32);
        if result.state == "up" && elapsed >= Duration::from_secs(1) {
            result.state = "slow".into();
            result.reason = "响应较慢".into();
        }
    }
    Some(result)
}

async fn run(endpoint: &Endpoint) -> Reading {
    let Some(url) = endpoint.parse_url() else {
        return Reading::unknown("目标配置无效");
    };
    let Some(port) = url.port_or_known_default() else {
        return Reading::unknown("端口无效");
    };
    let addresses: Vec<_> = match url.host() {
        Some(Host::Domain(host)) => {
            let Ok(results) = lookup_host((host, port)).await else {
                return Reading::down("域名解析失败");
            };
            results.collect()
        }
        Some(Host::Ipv4(ip)) => vec![SocketAddr::new(ip.into(), port)],
        Some(Host::Ipv6(ip)) => vec![SocketAddr::new(ip.into(), port)],
        None => return Reading::unknown("缺少目标主机"),
    };
    if addresses.is_empty() {
        return Reading::down("域名无可用地址");
    }
    if !addresses
        .iter()
        .all(|s| allowed(s.ip(), endpoint.allow_private))
    {
        return Reading::unknown("地址策略拒绝");
    }
    if endpoint.kind == "tcp" {
        tcp(&addresses).await
    } else {
        http(endpoint, url, &addresses).await
    }
}

async fn tcp(addresses: &[SocketAddr]) -> Reading {
    match TcpStream::connect(addresses).await {
        Ok(_) => Reading::new("up", ""),
        Err(_) => Reading::down("TCP 连接失败"),
    }
}

async fn http(endpoint: &Endpoint, mut url: Url, addresses: &[SocketAddr]) -> Reading {
    let mut builder = Client::builder()
        .no_proxy()
        .retry(reqwest::retry::never())
        .redirect(reqwest::redirect::Policy::none())
        .tls_info(true);
    if let Some(host) = url.domain() {
        // Pin the vetted answers, keeping the original host for TLS and HTTP.
        builder = builder.resolve_to_addrs(host, addresses);
    }
    let Ok(client) = builder.build() else {
        return Reading::unknown("检查客户端初始化失败");
    };
    if endpoint.kind == "beszel" {
        // One bounded page, with totalItems checked before producing counts.
        url.set_query(Some("perPage=500&fields=status"));
    }
    let mut request = client.get(url);
    if let Some(env) = &endpoint.token_env {
        let Some(auth) = std::env::var(env)
            .ok()
            .and_then(|token| adapters::authorize(request, &endpoint.kind, &token))
        else {
            return Reading::unknown("集成凭据缺失或无效");
        };
        request = auth;
    }
    let Ok(response) = request.send().await else {
        return Reading::down("连接、TLS 验证或 HTTP 请求失败");
    };
    let status = response.status();
    let expiry = certificate_expiry(&response);
    let mut reading = if !status.is_success() {
        match status.as_u16() {
            300..=399 => Reading::down("目标重定向，请配置最终地址"),
            401 | 403 if !matches!(endpoint.kind.as_str(), "http" | "https") => {
                Reading::unknown("集成授权失败")
            }
            _ => Reading::down("HTTP 状态异常"),
        }
    } else {
        match adapters::read(&endpoint.kind, response).await {
            Ok(metrics) => Reading {
                metrics,
                ..Reading::new("up", "")
            },
            Err(reason) => Reading::unknown(reason),
        }
    };
    reading.cert_expires_at = expiry;
    reading.cert_days = expiry.and_then(|expires| {
        let seconds = expires - time::OffsetDateTime::now_utc().unix_timestamp();
        i32::try_from(seconds.div_euclid(86400)).ok()
    });
    reading.http_status = Some(status.as_u16().into());
    reading
}

pub(crate) fn certificate_expiry(response: &Response) -> Option<i64> {
    let der = response.extensions().get::<TlsInfo>()?.peer_certificate()?;
    let (_, certificate) = x509_parser::parse_x509_certificate(der).ok()?;
    Some(certificate.validity().not_after.timestamp())
}

#[cfg(test)]
mod tests;
