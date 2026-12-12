//! One incident per owner and deployment-defined endpoint, even if several
//! services share it. Names, addresses and probe results stay out of messages.
use super::*;
use crate::{auth::require_at_least_admin, service_probe::Reading};

#[derive(sqlx::FromRow)]
struct Binding {
    owner_id: Uuid,
    since: OffsetDateTime,
    down: Option<Uuid>,
    certificate: Option<Uuid>,
    urgent: Option<bool>,
}

enum Change {
    Open(bool),
    Escalate,
    Resolve,
}

fn availability(open: bool, previous_down: bool, state: &str) -> Option<Change> {
    match state {
        "down" if !open && previous_down => Some(Change::Open(true)),
        "up" | "slow" if open => Some(Change::Resolve),
        _ => None,
    }
}

fn certificate(alert: Option<bool>, days: Option<i32>) -> Option<Change> {
    let days = days?;
    match alert {
        None if days <= 14 => Some(Change::Open(days <= 3)),
        Some(false) if days <= 3 => Some(Change::Escalate),
        Some(_) if days > 14 => Some(Change::Resolve),
        _ => None,
    }
}

// The scheduler holds the job lock until both sample and notices commit.
// Exclude in-flight probes that predate a binding change or maintenance window.
pub(super) async fn observe(
    db: &mut PgConnection,
    target: &Target,
    at: OffsetDateTime,
    reading: &Reading,
) -> AppResult<()> {
    let key = sample_key(target);
    let bindings = sqlx::query_as::<_, Binding>(
        "WITH owners AS (
           SELECT e.owner_id, min(greatest(e.resumed_at,b.since)) AS since
           FROM service_entries e JOIN users u ON u.id=e.owner_id
           CROSS JOIN LATERAL (VALUES(e.public_target,e.public_since),(e.local_target,e.local_since)) b(id,since)
           WHERE b.id=$1 AND NOT e.maintenance AND u.role IN ('admin','superadmin')
             AND greatest(e.resumed_at,b.since)<=$2 GROUP BY e.owner_id
         )
         SELECT o.*,d.id AS down,c.id AS certificate,c.urgent
         FROM owners o LEFT JOIN service_alerts d ON d.owner_id=o.owner_id AND d.sample_key=$3
             AND d.kind='down' AND d.ended_at IS NULL AND d.started_at>=o.since
         LEFT JOIN service_alerts c ON c.owner_id=o.owner_id AND c.sample_key=$3
             AND c.kind='certificate' AND c.ended_at IS NULL AND c.started_at>=o.since"
    ).bind(&target.id).bind(at).bind(&key).fetch_all(&mut *db).await?;
    let previous = if reading.state == "down" {
        sqlx::query_as::<_, (String, OffsetDateTime)>(
            "SELECT state,checked_at FROM service_samples WHERE target_id=$1 AND checked_at<$2
           AND checked_at >= $2 - make_interval(secs=>$3) ORDER BY checked_at DESC LIMIT 1",
        )
        .bind(&key)
        .bind(at)
        .bind(3.0 * target.interval_secs as f64)
        .fetch_optional(&mut *db)
        .await?
    } else {
        None
    };
    for b in bindings {
        let repeated = previous
            .as_ref()
            .is_some_and(|(s, t)| s == "down" && *t >= b.since);
        for (kind, change) in [
            (
                "down",
                availability(b.down.is_some(), repeated, &reading.state),
            ),
            ("certificate", certificate(b.urgent, reading.cert_days)),
        ] {
            let Some(change) = change else { continue };
            let recovery = matches!(change, Change::Resolve);
            let title = match change {
                Change::Open(urgent) => {
                    // Replace an obsolete open row from before a rebind silently.
                    sqlx::query("INSERT INTO service_alerts(owner_id,sample_key,kind,started_at,urgent)
                    VALUES ($1,$2,$3,$4,$5) ON CONFLICT(owner_id,sample_key,kind) WHERE ended_at IS NULL
                    DO UPDATE SET id=gen_random_uuid(),started_at=excluded.started_at,
                    urgent=excluded.urgent,acknowledged_at=NULL")
                    .bind(b.owner_id).bind(&key).bind(kind).bind(at).bind(urgent).execute(&mut *db).await?;
                    if kind == "down" {
                        "服务连续两次检查不可用"
                    } else if urgent {
                        "服务证书即将到期，请尽快处理"
                    } else {
                        "服务证书进入续期提醒期"
                    }
                }
                Change::Escalate => {
                    sqlx::query(
                        "UPDATE service_alerts SET urgent=true,acknowledged_at=NULL WHERE id=$1",
                    )
                    .bind(b.certificate)
                    .execute(&mut *db)
                    .await?;
                    "服务证书即将到期，请尽快处理"
                }
                Change::Resolve => {
                    let id = if kind == "down" {
                        b.down
                    } else {
                        b.certificate
                    };
                    sqlx::query("UPDATE service_alerts SET ended_at=$2 WHERE id=$1")
                        .bind(id)
                        .bind(at)
                        .execute(&mut *db)
                        .await?;
                    if kind == "down" {
                        "服务已恢复可用"
                    } else {
                        "服务证书已脱离续期提醒期"
                    }
                }
            };
            sqlx::query("INSERT INTO system_messages(title,content,level,target_type,target_user_id,expires_at)
               VALUES($1,'请在服务中心的监控面板查看告警详情。',$2,'user',$3,now()+interval '7 days')")
               .bind(title).bind(if recovery {"success"} else {"warning"}).bind(b.owner_id).execute(&mut *db).await?;
        }
    }
    Ok(())
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    pub(crate) id: Uuid,
    source_id: Uuid,
    source: String,
    name: String,
    pub(crate) kind: String,
    pub(crate) urgent: bool,
    pub(crate) started_at: i64,
    pub(crate) ended_at: Option<i64>,
    pub(super) acknowledged_at: Option<i64>,
    pub(crate) muted: bool,
    containers: Vec<String>,
    drives: Vec<String>,
}

pub async fn list(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Vec<Alert>>> {
    visible(&state.pg, &user, &service_probe::targets(&state.cfg))
        .await
        .map(Json)
}

pub(crate) async fn visible(
    pg: &PgPool,
    user: &SessionUser,
    targets: &[Target],
) -> AppResult<Vec<Alert>> {
    require_at_least_admin(user.role)?;
    let ids: Vec<_> = targets.iter().map(|t| t.id.as_str()).collect();
    let keys: Vec<_> = targets.iter().map(sample_key).collect();
    // A removed target, a reused ID or an obsolete binding must not be
    // attributed to another service. Prefer the earliest live binding.
    Ok(sqlx::query_as::<_,Alert>(
        "WITH bindings AS (
           SELECT DISTINCT ON (t.key) t.key,e.id,e.name,greatest(b.since,e.resumed_at) AS since
           FROM service_entries e
           CROSS JOIN LATERAL (VALUES(e.public_target,e.public_since),(e.local_target,e.local_since)) b(id,since)
           JOIN unnest($2::text[],$3::text[]) t(id,key) ON t.id=b.id
           WHERE e.owner_id=$1 AND NOT e.maintenance
           ORDER BY t.key,greatest(b.since,e.resumed_at),e.id
        ), events AS (
          SELECT a.id,b.id AS source_id,'service' AS source,b.name,a.kind,a.urgent,
                 a.started_at,a.ended_at,a.acknowledged_at,false AS muted,'{}'::text[] AS containers,'{}'::text[] AS drives
            FROM service_alerts a JOIN bindings b ON a.sample_key=b.key AND a.started_at>=b.since
           WHERE a.owner_id=$1
          UNION ALL
          SELECT f.id,d.id,d.kind,d.name,f.state,f.state IN ('overdue','failed','docker_unhealthy','disk_health'),
                 f.started_at,f.ended_at,f.acknowledged_at,f.muted,f.containers,f.drives
            FROM fleet_events f JOIN fleet_devices d ON f.device_id=d.id WHERE d.owner_id=$1
        )
        SELECT id,source_id,source,name,kind,urgent,muted,containers,drives,
          floor(extract(epoch FROM started_at))::bigint AS started_at,
          floor(extract(epoch FROM ended_at))::bigint AS ended_at,
          floor(extract(epoch FROM acknowledged_at))::bigint AS acknowledged_at
        FROM events WHERE ended_at IS NULL OR ended_at>=now()-interval '30 days'
        ORDER BY (events.ended_at IS NULL) DESC,(events.acknowledged_at IS NULL AND events.ended_at IS NULL) DESC,
           coalesce(events.ended_at,events.started_at) DESC,id LIMIT 200")
        .bind(user.id).bind(ids).bind(keys).fetch_all(pg).await?)
}

pub async fn acknowledge(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    mark(&state.pg, &user, id).await
}
pub(super) async fn mark(pg: &PgPool, user: &SessionUser, id: Uuid) -> AppResult<StatusCode> {
    require_at_least_admin(user.role)?;
    let changed:bool=sqlx::query_scalar("WITH svc AS (
        UPDATE service_alerts SET acknowledged_at=coalesce(acknowledged_at,now())
         WHERE id=$1 AND owner_id=$2 AND ended_at IS NULL RETURNING id
      ), fleet AS (
        UPDATE fleet_events e SET acknowledged_at=coalesce(e.acknowledged_at,now())
          FROM fleet_devices d WHERE e.device_id=d.id AND d.owner_id=$2 AND e.id=$1 AND e.ended_at IS NULL RETURNING e.id
      ) SELECT EXISTS(SELECT FROM svc UNION ALL SELECT FROM fleet)")
        .bind(id).bind(user.id).fetch_one(pg).await?;
    if !changed {
        return Err(AppError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
