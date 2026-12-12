//! Queue and leases live in PostgreSQL. A stalled process loses its lease;
//! the next claim changes started_at, fencing out the abandoned result.
use super::*;
use crate::service_probe::Reading;
use futures::future::join_all;

pub(super) async fn enqueue(
    db: &mut PgConnection,
    draft: &Draft,
    targets: &[Target],
    manual: bool,
) -> AppResult<()> {
    if draft.maintenance {
        return Err(AppError::Conflict("服务维护中".into()));
    }
    let mut ids: Vec<_> = draft
        .bindings()
        .into_iter()
        .filter(|id| targets.iter().any(|t| t.id == *id))
        .collect();
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() {
        return if manual {
            Err(AppError::BadRequest("未配置可用监控目标".into()))
        } else {
            Ok(())
        };
    }
    // Automatic binding/resume never bypasses the minimum interval by
    // repeatedly unbinding and re-binding a shared target.
    let queued = sqlx::query(
        "INSERT INTO service_jobs(target_id,requested_at)
         SELECT id, CASE WHEN $2 THEN now() END FROM unnest($1::text[]) id ORDER BY id
         ON CONFLICT (target_id) DO UPDATE
          SET due_at=CASE WHEN $2 THEN now()
                    ELSE greatest(now(),service_jobs.started_at+interval '15 seconds') END,
              requested_at=CASE WHEN $2 THEN now() ELSE service_jobs.requested_at END
          WHERE NOT $2 OR (service_jobs.lease_until<=now()
               AND (service_jobs.requested_at IS NULL OR service_jobs.requested_at <= now()-interval '15 seconds'))",
    ).bind(ids).bind(manual).execute(db).await?.rows_affected();
    if manual && queued == 0 {
        return Err(AppError::Conflict(
            "正在检查或请求过于频繁，请稍后重试".into(),
        ));
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
pub(super) struct Lease {
    target_id: String,
    started_at: OffsetDateTime,
}

pub(super) async fn claim(pg: &PgPool, targets: &[Target]) -> AppResult<Vec<Lease>> {
    let ids: Vec<_> = targets.iter().map(|t| t.id.as_str()).collect();
    Ok(sqlx::query_as(
        "WITH due AS (
           SELECT j.target_id FROM service_jobs j
            WHERE j.target_id=ANY($1) AND j.due_at<=now() AND j.lease_until<=now()
              AND EXISTS (
                SELECT FROM service_entries e JOIN users u ON u.id=e.owner_id
                 WHERE NOT e.maintenance AND (e.shared OR u.role IN ('admin','superadmin'))
                  AND ((e.public_target<>'' AND e.public_target=j.target_id)
                    OR (e.local_target<>'' AND e.local_target=j.target_id))
              )
            ORDER BY j.due_at,j.target_id LIMIT 8 FOR UPDATE SKIP LOCKED
         )
         UPDATE service_jobs j SET started_at=clock_timestamp(),lease_until=clock_timestamp()+interval '20 seconds'
          FROM due WHERE j.target_id=due.target_id RETURNING j.target_id,j.started_at",
    ).bind(ids).fetch_all(pg).await?)
}

// No connections are held during network I/O. Timestamp at probe start
// prevents in-flight results crossing a binding or maintenance transition.
pub(super) async fn finish(
    pg: &PgPool,
    lease: &Lease,
    target: &Target,
    reading: Reading,
) -> AppResult<()> {
    let mut tx = pg.begin().await?;
    let accepted=sqlx::query(
        "WITH finished AS (
           UPDATE service_jobs SET lease_until='-infinity',
            due_at=CASE WHEN due_at>started_at THEN due_at ELSE started_at+make_interval(secs=>$3) END
           WHERE target_id=$1 AND started_at=$2 AND lease_until>now()
           RETURNING target_id,started_at
         )
         INSERT INTO service_samples(target_id,checked_at,state,latency_ms,http_status,cert_days,reason,metrics,cert_expires_at)
         SELECT $10,started_at,$4,$5,$6,$7,$8,$9,$11 FROM finished",
    ).bind(&lease.target_id).bind(lease.started_at).bind(target.interval_secs as f64)
        .bind(&reading.state).bind(reading.latency_ms).bind(reading.http_status)
        .bind(reading.cert_days).bind(&reading.reason).bind(&reading.metrics).bind(sample_key(target))
        .bind(reading.cert_expires_at).execute(&mut *tx).await?.rows_affected();
    if accepted == 1 {
        alerts::observe(&mut tx, target, lease.started_at, &reading).await?;
    }
    tx.commit().await?;
    Ok(())
}

pub(crate) async fn poll(state: &AppState, targets: &[Target]) -> AppResult<()> {
    let jobs = claim(&state.pg, targets).await?;
    let results = join_all(jobs.into_iter().map(|job| async move {
        if let Some(target) = targets.iter().find(|t| t.id == job.target_id) {
            if let Some(reading) = service_probe::probe(&state.cfg, &job.target_id).await {
                return finish(&state.pg, &job, target, reading).await;
            }
        }
        Ok(())
    }))
    .await;
    results.into_iter().collect()
}

pub(crate) async fn prune(pg: &PgPool) -> AppResult<()> {
    sqlx::query(
        "DELETE FROM service_samples WHERE ctid IN (
           SELECT ctid FROM service_samples WHERE checked_at<now()-interval '30 days'
             ORDER BY checked_at LIMIT 5000 FOR UPDATE SKIP LOCKED)",
    )
    .execute(pg)
    .await?;
    sqlx::query("DELETE FROM service_alerts a WHERE a.ended_at<now()-interval '30 days'
       OR (a.ended_at IS NULL AND NOT EXISTS (SELECT FROM service_samples s WHERE s.target_id=a.sample_key
           AND s.checked_at>=now()-interval '30 days'))")
        .execute(pg).await?;
    sqlx::query("DELETE FROM service_pauses WHERE resumed_at<now()-interval '30 days'")
        .execute(pg)
        .await?;
    Ok(())
}
