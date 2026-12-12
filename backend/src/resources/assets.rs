use super::*;
use sqlx::PgPool;
use std::sync::atomic::{AtomicBool, Ordering};
use time::{Date, Month};

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Domain {
    pub host: String,
    expires: Option<String>,
}
impl Domain {
    pub fn valid(&self) -> bool {
        self.host.contains('.')
            && self.host.len() <= 253
            && self.host.split('.').all(|p| {
                !p.is_empty()
                    && p.len() <= 63
                    && !p.starts_with('-')
                    && !p.ends_with('-')
                    && p.bytes()
                        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            })
            && Url::parse(&format!("https://{}/", self.host))
                .is_ok_and(|u| u.domain() == Some(self.host.as_str()))
            && self.expires.as_deref().is_none_or(valid_date)
    }
}
fn valid_date(d: &str) -> bool {
    let [y, m, d] = d.split('-').collect::<Vec<_>>()[..] else {
        return false;
    };
    y.len() == 4
        && m.len() == 2
        && d.len() == 2
        && Month::try_from(m.parse::<u8>().unwrap_or(0)).is_ok_and(|m| {
            Date::from_calendar_date(y.parse().unwrap_or(-1), m, d.parse().unwrap_or(0)).is_ok()
                && y.parse::<u16>().is_ok()
        })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Image {
    repository: String,
    tag: String,
    digest: Option<String>,
    upstream: Option<String>,
}
fn valid_digest(d: &str) -> bool {
    d.strip_prefix("sha256:").is_some_and(|v| {
        v.len() == 64
            && v.bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    })
}
fn slug(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}
fn repo(s: &str) -> bool {
    s.split('/').count() == 2 && s.split('/').all(slug)
}
impl Image {
    pub fn valid(&self) -> bool {
        matches!(self.repository.split_once('/'),Some(("ghcr.io"|"docker.io",path)) if repo(path))
            && slug(&self.tag)
            && self.digest.as_deref().is_none_or(valid_digest)
            && self.upstream.as_deref().is_none_or(repo)
    }
    pub fn reference(&self) -> String {
        format!("{}:{}", self.repository, self.tag)
    }
    async fn remote(&self) -> anyhow::Result<String> {
        let (registry, path) = self.repository.split_once('/').context("repository")?;
        let (auth, service, endpoint) = if registry == "ghcr.io" {
            ("ghcr.io", "ghcr.io", "ghcr.io")
        } else {
            (
                "auth.docker.io",
                "registry.docker.io",
                "registry-1.docker.io",
            )
        };
        let token = Url::parse(&format!(
            "https://{auth}/token?service={service}&scope=repository:{path}:pull"
        ))?;
        let data = read(client(&token).await?.get(token)).await?;
        let token = data["token"].as_str().context("token")?;
        let url = Url::parse(&format!(
            "https://{endpoint}/v2/{path}/manifests/{}",
            self.tag
        ))?;
        let r=client(&url).await?.head(url).bearer_auth(token)
            .header("accept","application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json")
            .send().await?;
        ensure!(r.status().is_success(), "manifest");
        let digest = r
            .headers()
            .get("docker-content-digest")
            .context("digest")?
            .to_str()?;
        ensure!(valid_digest(digest), "digest format");
        Ok(digest.to_owned())
    }
}
// The public latest-release link redirects to a tag. Inspect Location without
// following it or consuming a shared anonymous REST API quota.
fn release_tag(repo: &str, location: &str) -> Option<String> {
    let to = Url::parse("https://github.com/")
        .ok()?
        .join(location)
        .ok()?;
    if to.origin().ascii_serialization() != "https://github.com"
        || !to.username().is_empty()
        || to.password().is_some()
    {
        return None;
    }
    let (project, tag) = to.path().strip_prefix('/')?.split_once("/releases/tag/")?;
    (project.eq_ignore_ascii_case(repo) && slug(tag)).then(|| tag.to_owned())
}
async fn latest(repo: &str) -> anyhow::Result<String> {
    let url = Url::parse(&format!("https://github.com/{repo}/releases/latest"))?;
    let res = client(&url).await?.head(url).send().await?;
    ensure!(res.status().is_redirection(), "no release");
    let location = res
        .headers()
        .get(reqwest::header::LOCATION)
        .context("missing redirect")?
        .to_str()?;
    release_tag(repo, location).context("release link")
}

async fn record(db: &PgPool, key: &str, value: Option<String>) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO resource_observations(resource_key,current_value,last_good)
        VALUES ($1,$2,CASE WHEN $2::text IS NOT NULL THEN now() END)
        ON CONFLICT (resource_key) DO UPDATE SET
        checked_at=now(),last_good=COALESCE(EXCLUDED.last_good,resource_observations.last_good),
        current_value=COALESCE(EXCLUDED.current_value,resource_observations.current_value),
        changes=CASE WHEN EXCLUDED.current_value <> resource_observations.current_value
            THEN jsonb_build_array(jsonb_build_object('at',extract(epoch from now())::bigint,'previous',resource_observations.current_value)) ||
                (resource_observations.changes - 7)
            ELSE resource_observations.changes END")
        .bind(key).bind(value).execute(db).await?;
    Ok(())
}
async fn dns(host: &str) -> anyhow::Result<String> {
    Ok(public_ips(host, 443)
        .await?
        .iter()
        .map(|a| a.ip().to_string())
        .collect::<Vec<_>>()
        .join(", "))
}
async fn cert(host: &str) -> anyhow::Result<String> {
    let url = Url::parse(&format!("https://{host}/"))?;
    let r = client(&url).await?.head(url).send().await?;
    Ok(service_probe::certificate_expiry(&r)
        .context("tls")?
        .to_string())
}
async fn sample(state: &AppState, stop: &AtomicBool, owner: Uuid) -> anyhow::Result<()> {
    let c = &state.cfg.services.resources;
    for d in &c.domains {
        if stop.load(Ordering::Relaxed) {
            return Ok(());
        }
        let (ips, tls) = tokio::join!(dns(&d.host), cert(&d.host));
        record(&state.pg, &format!("{owner}/dns/{}", d.host), ips.ok()).await?;
        record(&state.pg, &format!("{owner}/cert/{}", d.host), tls.ok()).await?;
    }
    for i in &c.images {
        if stop.load(Ordering::Relaxed) {
            return Ok(());
        }
        record(
            &state.pg,
            &format!("{owner}/image/{}", i.reference()),
            i.remote().await.ok(),
        )
        .await?;
        if let Some(repo) = &i.upstream {
            record(
                &state.pg,
                &format!("{owner}/release/{repo}"),
                latest(repo).await.ok(),
            )
            .await?;
        }
    }
    sqlx::query("DELETE FROM resource_observations WHERE checked_at<now()-interval '90 days'")
        .execute(&state.pg)
        .await?;
    Ok(())
}
pub(crate) async fn watch(state: Arc<AppState>, stop: Arc<AtomicBool>) {
    let Some(owner) = state.cfg.services.resources.owner else {
        return;
    };
    let cfg = &state.cfg.services.resources;
    if cfg.images.is_empty() && cfg.domains.is_empty() {
        return;
    }
    loop {
        let active = sqlx::query_scalar::<_,bool>(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id=$1 AND role IN ('admin','superadmin') AND NOT must_change_password)"
        ).bind(owner).fetch_one(&state.pg).await;
        let active_owner = match active {
            Ok(allowed) => allowed,
            Err(_) => {
                tracing::warn!("asset owner lookup failed");
                false
            }
        };
        if active_owner && sample(&state, &stop, owner).await.is_err() {
            tracing::warn!("resource snapshot failed")
        }
        if !crate::tasks::sleep_or_shutdown(
            Duration::from_secs(if active_owner { 3600 } else { 60 }),
            &stop,
        )
        .await
        {
            break;
        }
    }
}
pub(super) async fn list(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Value>> {
    let c = &state.cfg.services.resources;
    if !c.permits(&user) {
        return Ok(Json(json!({"domains":[],"images":[]})));
    }
    let snapshot: Value = sqlx::query_scalar(
        "SELECT coalesce(jsonb_object_agg(resource_key,jsonb_build_object(
            'at',extract(epoch from checked_at)::bigint,'ok',last_good=checked_at,
            'value',current_value,'changes',changes)),'{}'::jsonb)
        FROM resource_observations WHERE resource_key LIKE $1",
    )
    .bind(format!("{}/%", user.id))
    .fetch_one(&state.pg)
    .await?;
    let get = |kind: &str, id: &str| &snapshot[format!("{}/{kind}/{id}", user.id)];
    let domains = c
        .domains
        .iter()
        .map(|d| {
            json!({
                "host": d.host,
                "expires": d.expires,
                "dns": get("dns",&d.host),
                "cert": get("cert",&d.host),
            })
        })
        .collect::<Vec<_>>();
    let images = c
        .images
        .iter()
        .map(|i| {
            json!({
                "image": i.reference(),
                "digest": i.digest,
                "remote": get("image",&i.reference()),
                "upstream": i.upstream,
                "release": i.upstream.as_ref().map(|r|get("release",r)),
            })
        })
        .collect::<Vec<_>>();
    Ok(Json(json!({"domains":domains,"images":images})))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn latest_link_is_scoped_to_the_selected_repository() {
        let repo = "xjfyt/NavHub";
        assert_eq!(
            release_tag(repo, "https://github.com/xjfyt/NavHub/releases/tag/v0.3.0").as_deref(),
            Some("v0.3.0")
        );
        assert!(release_tag(repo, "//other.example/xjfyt/NavHub/releases/tag/v1").is_none());
        assert!(release_tag(repo, "/other/NavHub/releases/tag/v1").is_none());
        assert!(release_tag(repo, "/xjfyt/NavHub/releases").is_none());
    }
    #[test]
    fn restrict_assets() {
        assert!(valid_date("2028-02-29") && !valid_date("2027-02-29"));
        assert!(!repo("a/../x") && !repo("a/b?x") && repo("library/redis"));
        assert!(valid_digest(&format!("sha256:{}", "a".repeat(64))));
        assert!(!valid_digest("sha256:latest"));
        assert!(!Domain {
            host: "127.0.0.1".into(),
            expires: None
        }
        .valid());
    }
    #[tokio::test]
    #[ignore = "isolated postgres"]
    async fn history_is_bounded_and_survives_failure() -> anyhow::Result<()> {
        crate::handlers::service_test::isolated(async |db| {
            sqlx::query(include_str!(
                "../../migrations/048_resource_observations.sql"
            ))
            .execute(db)
            .await?;
            for n in 0..12 {
                record(db, "x", Some(n.to_string())).await?;
            }
            record(db, "x", Some("11".into())).await?;
            record(db, "x", None).await?;
            let (v, h): (String, Value) = sqlx::query_as(
                "SELECT current_value,changes FROM resource_observations WHERE resource_key='x'",
            )
            .fetch_one(db)
            .await?;
            assert_eq!(v, "11");
            assert_eq!(h.as_array().unwrap().len(), 8);
            assert_eq!(h[0]["previous"], "10");
            Ok(())
        })
        .await
    }
}
