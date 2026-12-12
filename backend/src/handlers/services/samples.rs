use super::*;
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(sqlx::FromRow)]
struct Observation {
    target_id: String,
    state: String,
    checked_at: OffsetDateTime,
    latency_ms: Option<i32>,
    http_status: Option<i32>,
    cert_days: Option<i32>,
    cert_expires_at: Option<i64>,
    reason: String,
    metrics: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Sample {
    scope: &'static str,
    pub(super) state: String,
    checked_at: i64,
    latency_ms: Option<i32>,
    http_status: Option<i32>,
    cert_days: Option<i32>,
    cert_expires_at: Option<i64>,
    reason: String,
    metrics: Value,
}

impl Sample {
    fn new(scope: &'static str, row: Option<&Observation>, details: bool) -> Self {
        let detail = row.filter(|_| details);
        Sample {
            scope,
            state: row.map_or_else(|| "unknown".into(), |r| r.state.clone()),
            checked_at: row.map_or(0, |r| r.checked_at.unix_timestamp()),
            latency_ms: detail.and_then(|r| r.latency_ms),
            http_status: detail.and_then(|r| r.http_status),
            cert_days: detail.and_then(|r| r.cert_days),
            cert_expires_at: detail.and_then(|r| r.cert_expires_at),
            reason: detail.map(|r| r.reason.clone()).unwrap_or_default(),
            metrics: detail.map_or_else(|| json!({}), |r| r.metrics.clone()),
        }
    }
}

// One index lookup per distinct visible target, independent of the number
// of services using it. No probes or history aggregations on this read path.
pub(super) async fn render(
    db: &mut PgConnection,
    entries: Vec<Entry>,
    user: &SessionUser,
    targets: &[Target],
) -> AppResult<Vec<Service>> {
    let configured: HashMap<_, _> = targets
        .iter()
        .map(|t| (t.id.as_str(), (sample_key(t), t.interval_secs)))
        .collect();
    let ids: Vec<_> = entries
        .iter()
        .flat_map(|e| e.draft.bindings())
        .filter_map(|id| configured.get(id).map(|(key, _)| key.as_str()))
        .collect();
    let mut latest = HashMap::new();
    if !ids.is_empty() {
        let rows = sqlx::query_as::<_,Observation>(
            "SELECT s.* FROM (SELECT DISTINCT unnest($1::text[]) AS id) t
             CROSS JOIN LATERAL (
                SELECT * FROM service_samples WHERE target_id=t.id AND checked_at>=now()-interval '30 days'
                ORDER BY checked_at DESC LIMIT 1
             ) s",
        ).bind(&ids).fetch_all(db).await?;
        for row in rows {
            latest.insert(row.target_id.clone(), row);
        }
    }
    let now = OffsetDateTime::now_utc();
    Ok(entries
        .into_iter()
        .map(|e| {
            let can_edit = e.can_edit(user);
            let summary = |scope, id: &str, since| {
                if id.is_empty()
                    || (!can_edit
                        && (!e.draft.shared || (scope == "internal" && !e.draft.share_local)))
                {
                    return None;
                }
                let row = configured
                    .get(id)
                    .and_then(|(key, _)| latest.get(key))
                    .filter(|r| {
                        !e.draft.maintenance
                            && r.checked_at >= since
                            && r.checked_at >= e.resumed_at
                    });
                let mut sample = Sample::new(scope, row, can_edit);
                if let (Some(row), Some((_, interval))) = (row, configured.get(id)) {
                    if (now - row.checked_at).whole_seconds() > 3 * *interval as i64 {
                        sample.state = "stale".into();
                        sample.reason = if can_edit {
                            "超过三个检查周期未更新".into()
                        } else {
                            String::new()
                        };
                    }
                } else if can_edit && !configured.contains_key(id) {
                    sample.reason = "监控目标已移除".into();
                }
                Some(sample)
            };
            let external = summary("external", &e.draft.public_target, e.public_since);
            let internal = summary("internal", &e.draft.local_target, e.local_since);
            let mut draft = e.draft;
            if !can_edit {
                draft.public_target.clear();
                draft.local_target.clear();
                if !draft.share_local && (draft.shared || user.id != e.owner_id) {
                    draft.local_url.clear();
                }
            }
            Service {
                id: e.id,
                can_edit,
                draft,
                external,
                internal,
            }
        })
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct History {
    pub(super) samples: Vec<Sample>,
    pub(super) uptime24h: Option<f64>,
    pub(super) uptime7d: Option<f64>,
    pub(super) uptime30d: Option<f64>,
}

pub async fn history(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<History>> {
    let mut tx = state.pg.begin().await?;
    let entry = Entry::managed(&mut tx, &user, id).await?;
    let result = read(&mut tx, &entry, &service_probe::targets(&state.cfg)).await?;
    tx.commit().await?;
    Ok(Json(result))
}

pub(super) async fn read(
    db: &mut PgConnection,
    entry: &Entry,
    targets: &[Target],
) -> AppResult<History> {
    let mut history = History {
        samples: vec![],
        uptime24h: None,
        uptime7d: None,
        uptime30d: None,
    };
    for (scope, id, since) in [
        ("external", &entry.draft.public_target, entry.public_since),
        ("internal", &entry.draft.local_target, entry.local_since),
    ] {
        let Some(target) = targets.iter().find(|t| t.id == *id) else {
            continue;
        };
        let key = sample_key(target);
        let rows = sqlx::query_as::<_, Observation>(
            "SELECT s.* FROM service_samples s WHERE target_id=$1
             AND checked_at>=greatest($2,now()-interval '30 days')
             AND NOT EXISTS (
                SELECT FROM service_pauses p WHERE p.service_id=$3
                 AND checked_at>=p.paused_at AND (p.resumed_at IS NULL OR checked_at<p.resumed_at))
             ORDER BY checked_at DESC LIMIT 24",
        )
        .bind(&key)
        .bind(since)
        .bind(entry.id)
        .fetch_all(&mut *db)
        .await?;
        history
            .samples
            .extend(rows.iter().map(|r| Sample::new(scope, Some(r), true)));
        if scope == "external" || entry.draft.public_target.is_empty() {
            (history.uptime24h, history.uptime7d, history.uptime30d) = sqlx::query_as(
                "SELECT avg(healthy) FILTER (WHERE checked_at>=now()-interval '24 hours'),
                        avg(healthy) FILTER (WHERE checked_at>=now()-interval '7 days'),
                        avg(healthy)
                 FROM (
                    SELECT checked_at, (CASE WHEN state='down' THEN 0 ELSE 100 END)::float8 AS healthy
                    FROM service_samples WHERE target_id=$1 AND checked_at>=greatest($2,now()-interval '30 days')
                     AND state IN ('up','slow','down')
                     AND NOT EXISTS (
                        SELECT FROM service_pauses p WHERE p.service_id=$3
                         AND checked_at>=p.paused_at AND (p.resumed_at IS NULL OR checked_at<p.resumed_at))
                 ) s",
            ).bind(&key).bind(since).bind(entry.id).fetch_one(&mut *db).await?;
        }
    }
    history
        .samples
        .sort_by_key(|s| std::cmp::Reverse(s.checked_at));
    Ok(history)
}
