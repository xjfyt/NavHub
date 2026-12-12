//! Only explicitly enrolled, operator-owned sources. No remote URL comes from an API request.
mod assets;
mod search;
use crate::{
    auth,
    error::{AppError, AppResult},
    models::SessionUser,
    service_probe,
    state::AppState,
};
use anyhow::{ensure, Context};
pub(crate) use assets::watch;
use axum::{
    extract::State,
    routing::{get, post},
    Extension, Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashSet, sync::Arc, time::Duration};
use url::Url;
use uuid::Uuid;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Config {
    owner: Option<Uuid>,
    domains: Vec<assets::Domain>,
    images: Vec<assets::Image>,
    sources: Vec<search::Source>,
}

impl Config {
    pub(crate) fn validate(&self) -> anyhow::Result<()> {
        let count = self.domains.len() + self.images.len() + self.sources.len();
        ensure!(
            count <= 48 && (count == 0 || self.owner.is_some()),
            "services.resources 需要 owner 且不能超过 48 项"
        );
        let mut ids = HashSet::new();
        for d in &self.domains {
            ensure!(
                d.valid() && ids.insert(d.host.clone()),
                "域名或到期日无效、重复"
            );
        }
        for i in &self.images {
            ensure!(
                i.valid() && ids.insert(i.reference()),
                "镜像仓库、标签或摘要无效、重复"
            );
        }
        for s in &self.sources {
            ensure!(s.valid() && ids.insert(s.id.clone()), "搜索源无效、重复");
        }
        Ok(())
    }
    fn permits(&self, user: &SessionUser) -> bool {
        auth::require_at_least_admin(user.role).is_ok() && self.owner == Some(user.id)
    }
}

pub(crate) fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/services/resources", get(assets::list))
        .route("/services/search-sources", get(search::list))
        .route("/services/search", post(search::query))
}

async fn public_ips(host: &str, port: u16) -> anyhow::Result<Vec<std::net::SocketAddr>> {
    let mut ips = tokio::time::timeout(
        Duration::from_secs(3),
        tokio::net::lookup_host((host, port)),
    )
    .await??
    .take(32)
    .collect::<Vec<_>>();
    ensure!(
        !ips.is_empty() && ips.iter().all(|a| service_probe::allowed(a.ip(), false)),
        "not public"
    );
    ips.sort_unstable();
    ips.dedup();
    Ok(ips)
}
async fn client(url: &Url) -> anyhow::Result<reqwest::Client> {
    let host = url.domain().context("host")?;
    let addresses = public_ips(host, url.port().unwrap_or(443)).await?;
    Ok(reqwest::Client::builder()
        .resolve_to_addrs(host, &addresses)
        .tls_info(true)
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(5))
        .user_agent("NavHub")
        .build()?)
}
async fn read(req: reqwest::RequestBuilder) -> anyhow::Result<Value> {
    let mut r = req.send().await?;
    ensure!(r.status().is_success(), "upstream");
    let mut bytes = Vec::new();
    while let Some(chunk) = r.chunk().await? {
        ensure!(
            bytes.len() + chunk.len() <= 512 * 1024,
            "response too large"
        );
        bytes.extend_from_slice(&chunk);
    }
    Ok(serde_json::from_slice(&bytes)?)
}
