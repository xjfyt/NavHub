//! Superadmins can opt in to sending only the published alias/status pairs
//! to one deployer-defined receiver. The browser cannot choose a destination.
use super::*;
use crate::service_probe::allowed;
use reqwest::Client;
use sha2::{Digest, Sha256};
use std::{sync::atomic::AtomicBool, time::Duration};
use tokio::{net::lookup_host, time::timeout};
use url::Url;
pub(super) struct Hook {
    url: Url,
    token: String,
}

fn validate(raw: &str, token: String) -> Option<Hook> {
    let url = Url::parse(raw).ok()?;
    if url.scheme() != "https"
        || url.domain().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || !(16..=4096).contains(&token.len())
        || !token.bytes().all(|b| b.is_ascii_graphic())
    {
        return None;
    }
    Some(Hook { url, token })
}

pub(super) fn config() -> Option<Hook> {
    validate(
        &std::env::var("NAVHUB_PORTAL_WEBHOOK").ok()?,
        std::env::var("NAVHUB_PORTAL_TOKEN").ok()?,
    )
}

async fn send(hook: &Hook, key: Uuid, body: Vec<u8>) -> Option<()> {
    let host = hook.url.domain()?;
    let addresses: Vec<_> = lookup_host((host, hook.url.port_or_known_default()?))
        .await
        .ok()?
        .collect();
    if addresses.is_empty() || addresses.iter().any(|addr| !allowed(addr.ip(), false)) {
        return None;
    }
    let client = Client::builder()
        .no_proxy()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .resolve_to_addrs(host, &addresses)
        .build()
        .ok()?;
    let res = client
        .post(hook.url.clone())
        .header("Content-Type", "application/json")
        .header("Idempotency-Key", key.to_string())
        .bearer_auth(&hook.token)
        .body(body)
        .send()
        .await
        .ok()?;
    res.status().is_success().then_some(())
}

#[derive(sqlx::FromRow)]
pub(super) struct Job {
    id: Uuid,
    revision: Uuid,
    delivered: Option<String>,
}

pub(super) async fn claim(pg: &PgPool) -> AppResult<Option<Job>> {
    Ok(sqlx::query_as(
        "WITH candidate AS (
           SELECT p.id FROM service_portals p JOIN users u ON p.owner_id=u.id
           WHERE p.webhook AND u.role='superadmin' AND p.due_at<=now() ORDER BY p.due_at LIMIT 1 FOR UPDATE OF p SKIP LOCKED
         ) UPDATE service_portals p SET due_at=now()+interval '30 seconds' FROM candidate c WHERE c.id=p.id
           RETURNING p.id,p.revision,p.delivered"
    ).fetch_optional(pg).await?)
}

// One outstanding snapshot per page. A new state supersedes an undelivered one.
// The delivery key stays stable during retries, even after a process restart.
pub(super) async fn dispatch<F: std::future::Future<Output = Option<()>>>(
    pg: &PgPool,
    targets: &[service_probe::Target],
    job: Job,
    deliver: impl FnOnce(Uuid, Vec<u8>) -> F,
) -> AppResult<()> {
    let Some(snapshot) = page::snapshot(pg, job.id, targets).await? else {
        return Ok(());
    };
    let body = serde_json::to_vec(&snapshot)?;
    let digest = hex::encode(Sha256::digest(&body));
    let unchanged = job.delivered.as_deref() == Some(digest.as_str());
    let key:Option<Uuid>=sqlx::query_scalar(
        "UPDATE service_portals SET pending=$3,delivery_id=CASE WHEN pending=$3 AND delivery_id IS NOT NULL THEN delivery_id ELSE gen_random_uuid() END,
           failures=CASE WHEN pending=$3 THEN failures ELSE 0 END
         WHERE id=$1 AND revision=$2 AND webhook RETURNING delivery_id")
       .bind(job.id).bind(job.revision).bind(&digest).fetch_optional(pg).await?;
    let Some(key) = key else { return Ok(()) };
    if unchanged {
        return Ok(());
    }
    let delivered = matches!(
        timeout(Duration::from_secs(6), deliver(key, body)).await,
        Ok(Some(()))
    );
    sqlx::query(
      "UPDATE service_portals SET delivered=CASE WHEN $3 THEN pending ELSE delivered END,
         sent_at=CASE WHEN $3 THEN now() ELSE sent_at END, failures=CASE WHEN $3 THEN 0 ELSE least(1000, failures+1) END,
         due_at=CASE WHEN $3 THEN due_at ELSE now()+make_interval(secs=>least(900,30*(1 << least(failures,5)))) END
       WHERE id=$1 AND revision=$2 AND delivery_id=$4 AND webhook")
      .bind(job.id).bind(job.revision).bind(delivered).bind(key).execute(pg).await?;
    Ok(())
}
pub(crate) async fn watch(state: Arc<AppState>, shutdown: Arc<AtomicBool>) {
    if !state.cfg.services.publishing_enabled() {
        return;
    }
    let Some(hook) = config() else { return };
    let targets = service_probe::targets(&state.cfg);
    while crate::tasks::sleep_or_shutdown(Duration::from_secs(3), &shutdown).await {
        let result = match claim(&state.pg).await {
            Ok(Some(job)) => {
                dispatch(&state.pg, &targets, job, |key, body| send(&hook, key, body)).await
            }
            Ok(None) => Ok(()),
            Err(error) => Err(error),
        };
        if result.is_err() {
            tracing::warn!("status publication scheduling unavailable")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn webhook_requires_fixed_https_origin_and_token() {
        let token = "x".repeat(32);
        assert!(validate("https://alerts.example.test/nav", token.clone()).is_some());
        for bad in [
            "http://alerts.example.test",
            "https://127.0.0.1",
            "https://user@alerts.example.test",
            "https://alerts.example.test?k=1",
            "file:///tmp",
        ] {
            assert!(validate(bad, token.clone()).is_none());
        }
        assert!(validate("https://example.test", "x\r\n".repeat(12)).is_none());
        assert!(validate("https://example.test", "".into()).is_none());
    }
}
