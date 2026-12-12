//! Operators own this file configuration. The API only accepts an opaque target id.
use anyhow::{ensure, Context};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::net::IpAddr;
use url::{Host, Url};

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Config {
    pub(crate) resources: crate::resources::Config,
    pub(crate) allowed_user_ids: Option<Vec<uuid::Uuid>>,
    pub(super) discovery_file: Option<std::path::PathBuf>,
    pub(super) local_hosts: Vec<String>,
    pub(super) targets: Vec<Endpoint>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Endpoint {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub url: String,
    #[serde(default)]
    pub allow_private: bool,
    #[serde(default)]
    pub token_env: Option<String>,
    #[serde(default = "default_interval")]
    pub interval_secs: u64,
}

fn default_interval() -> u64 {
    60
}

/// Separate DTO to avoid serializing even the name of the token variable or the URL.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    /// Scope stored samples by endpoint, without persisting the private URL.
    #[serde(skip)]
    pub(crate) identity: String,
    pub tls: bool,
    pub id: String,
    pub label: String,
    pub kind: String,
    pub interval_secs: u64,
}

impl From<&Endpoint> for Target {
    fn from(t: &Endpoint) -> Self {
        Self {
            identity: hex::encode(
                Sha256::new()
                    .chain_update(&t.kind)
                    .chain_update([0])
                    .chain_update(&t.url)
                    .finalize(),
            ),
            tls: t.parse_url().is_some_and(|url| url.scheme() == "https"),
            id: t.id.clone(),
            label: t.label.clone(),
            kind: t.kind.clone(),
            interval_secs: t.interval_secs,
        }
    }
}

fn valid_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && host.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

impl Config {
    pub fn validate(&mut self) -> anyhow::Result<()> {
        self.resources.validate()?;
        ensure!(
            self.local_hosts.len() <= 64 && self.targets.len() <= 128,
            "services 配置超过数量限制"
        );
        if let Some(file) = &self.discovery_file {
            ensure!(
                file.is_absolute() && file.extension().is_some_and(|x| x == "json"),
                "services.discovery_file 需要 JSON 文件的绝对路径"
            );
        }
        for host in &mut self.local_hosts {
            let parsed = Host::parse(host)
                .ok()
                .context("services.local_hosts 需要合法主机名")?;
            if let Host::Domain(name) = &parsed {
                ensure!(
                    valid_host(name),
                    "services.local_hosts 请仅填写主机名，不含端口与路径"
                );
            }
            *host = parsed.to_string();
        }
        let mut ids = HashSet::new();
        for (i, t) in self.targets.iter().enumerate() {
            ensure!(
                !t.id.is_empty()
                    && t.id.len() <= 64
                    && t.id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                    && ids.insert(&t.id),
                "services.targets[{i}] 标识重复或格式无效"
            );
            ensure!(
                !t.label.trim().is_empty()
                    && t.label.chars().count() <= 80
                    && !t.label.chars().any(char::is_control),
                "services.targets[{i}] 显示名无效"
            );
            ensure!(
                (30..=3600).contains(&t.interval_secs),
                "services.targets[{i}] 检查间隔须在 30 至 3600 秒内"
            );
            ensure!(
                t.parse_url().is_some(),
                "services.targets[{i}] 类型、URL、地址策略或凭据配置无效"
            );
        }
        Ok(())
    }
}

impl Endpoint {
    pub fn parse_url(&self) -> Option<Url> {
        let raw = self.url.as_str();
        if raw.len() > 2048
            || raw.contains(['\\', '?', '#'])
            || raw.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            return None;
        }
        let (scheme, rest) = raw.split_once("://")?;
        let authority = rest.split('/').next()?;
        if authority.is_empty() || authority.contains(['@', '%']) || authority.ends_with(':') {
            return None;
        }
        match self.kind.as_str() {
            "http" | "jellyfin" | "kuma" | "prometheus" | "glances" | "openlist" | "headscale"
            | "casdoor" | "outline" | "navhub" | "postgres" | "redis" | "rustfs"
                if matches!(scheme, "http" | "https") => {}
            "https" | "immich" | "proxmox" | "beszel" | "qbittorrent" | "syncthing"
                if scheme == "https" => {}
            "tcp" if scheme == "tcp" && rest == authority => {}
            _ => return None,
        }
        if let Some(key) = &self.token_env {
            if scheme != "https"
                || !matches!(
                    self.kind.as_str(),
                    "immich"
                        | "kuma"
                        | "prometheus"
                        | "glances"
                        | "postgres"
                        | "redis"
                        | "rustfs"
                        | "proxmox"
                        | "beszel"
                        | "qbittorrent"
                        | "syncthing"
                )
                || key.strip_prefix("NAVHUB_SERVICE_")?.is_empty()
                || key.len() > 128
                || !key
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
            {
                return None;
            }
        } else if matches!(
            self.kind.as_str(),
            "immich" | "proxmox" | "beszel" | "qbittorrent" | "syncthing"
        ) {
            return None;
        }
        let url = Url::parse(raw).ok()?;
        if url.port_or_known_default()? == 0 {
            return None;
        }
        // TCP is a non-special URL scheme. Parse it with the same IP and
        // hostname rules as HTTP, including alternative literal spellings.
        match Host::parse(url.host_str()?).ok()? {
            Host::Domain(name) if valid_host(&name) => {}
            Host::Ipv4(ip) if allowed(ip.into(), self.allow_private) => {}
            Host::Ipv6(ip) if allowed(ip.into(), self.allow_private) => {}
            _ => return None,
        }
        Some(url)
    }
}

/// Only explicitly opted-in targets can resolve to RFC 1918 / ULA. Reject
/// special-use networks even there, including mapped IPv4 and cloud metadata.
pub(crate) fn allowed(ip: IpAddr, private: bool) -> bool {
    match ip {
        IpAddr::V4(ip) if ip.is_private() => private,
        IpAddr::V4(ip) => {
            !ip.is_documentation()
                && !matches!(
                    ip.octets(),
                    [0 | 127 | 224..=255, ..]
                        | [100, 64..=127, ..]
                        | [169, 254, ..]
                        | [192, 0, 0, _]
                        | [192, 88, 99, _]
                        | [198, 18..=19, ..]
                        | [168, 63, 129, 16]
                )
        }
        IpAddr::V6(ip) if ip.is_unique_local() => {
            private && ip.segments() != [0xfd00, 0xec2, 0, 0, 0, 0, 0, 0x254]
        }
        IpAddr::V6(ip) => {
            matches!(ip.segments()[0], 0x2000..=0x3fff)
                && !matches!(
                    ip.segments(),
                    [0x2001, 0..=0x1ff | 0xdb8, ..] | [0x2002, ..] | [0x3fff, 0..=0xfff, ..]
                )
        }
    }
}
