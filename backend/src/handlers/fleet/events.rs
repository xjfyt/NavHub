use super::*;
use stats::Stats;

mod docker;

#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Report {
    Host {
        cpu: f32,
        memory: f32,
        disk: f32,
        #[serde(default)]
        stats: Box<Stats>,
    },
    Backup {
        success: bool,
    },
}
impl Report {
    pub(super) fn status(&self, kind: &str, threshold: i32) -> AppResult<&'static str> {
        match self {
            Report::Host {
                cpu,
                memory,
                disk,
                stats,
            } if kind == "host" && stats.valid() => {
                let metrics = [*cpu, *memory, *disk];
                if metrics.iter().all(|v| (0.0..=100.0).contains(v)) {
                    return Ok(if metrics.iter().any(|v| *v >= threshold as f32) {
                        "warning"
                    } else {
                        "ok"
                    });
                }
            }
            Report::Backup { success } if kind == "backup" => {
                return Ok(if *success { "ok" } else { "failed" })
            }
            _ => {}
        }
        Err(AppError::BadRequest("设备类型或上报数据不正确".into()))
    }
}

pub async fn report(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Report>,
) -> AppResult<StatusCode> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|t| t.len() == 64 && t.bytes().all(|c| c.is_ascii_hexdigit()))
        .ok_or(AppError::Unauthorized)?;
    ingest(&state.pg, token, body).await
}

pub(super) async fn ingest(pg: &PgPool, token: &str, body: Report) -> AppResult<StatusCode> {
    let mut tx = pg.begin().await?;
    let (id, kind, threshold, limited) = sqlx::query_as::<_, (Uuid, String, i32, bool)>(
        "SELECT d.id,d.kind,d.threshold,coalesce(d.last_seen>now()-interval '10 seconds',false)
         FROM fleet_devices d JOIN users u ON u.id=d.owner_id
         WHERE token_hash=$1 AND u.role IN ('admin','superadmin') FOR UPDATE OF d",
    )
    .bind(digest(token))
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError::Unauthorized)?;
    let status = body.status(&kind, threshold)?;
    if limited {
        return Ok(StatusCode::TOO_MANY_REQUESTS);
    }
    let stats = if let Report::Host {
        cpu,
        memory,
        disk,
        stats,
    } = body
    {
        usage::record(&mut tx, id, &stats).await?;
        docker::record(&mut tx, id, &stats).await?;
        drives(&mut tx, id, &stats).await?;
        sqlx::query("INSERT INTO fleet_samples(device_id,cpu,memory,disk,rx_bps,tx_bps,probes) VALUES ($1,$2,$3,$4,$5,$6,$7)")
            .bind(id)
            .bind(cpu)
            .bind(memory)
            .bind(disk)
            .bind(stats.rx_bps)
            .bind(stats.tx_bps)
            .bind(stats.probes.as_ref().map(sqlx::types::Json))
            .execute(&mut *tx)
            .await?;
        *stats
    } else {
        sqlx::query("INSERT INTO fleet_backup_runs(device_id,success) VALUES ($1,$2)")
            .bind(id)
            .bind(status == "ok")
            .execute(&mut *tx)
            .await?;
        Stats::default()
    };
    sqlx::query("UPDATE fleet_devices SET last_seen=now(),due_at=now()+deadline_secs*interval '1 second',state=$2,stats=$3 WHERE id=$1")
        .bind(id).bind(status).bind(sqlx::types::Json(stats)).execute(&mut *tx).await?;
    incident(&mut tx, id, status).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

// Caller holds the device row lock. A string of unhealthy samples maps to one
// open incident. Recovery is sent only for alarms that were actually announced.
async fn incident(db: &mut PgConnection, id: Uuid, status: &str) -> AppResult<()> {
    let recovery = status == "ok";
    let announce = if recovery {
        sqlx::query_scalar::<_, bool>(
            "UPDATE fleet_events SET ended_at=now() WHERE device_id=$1 AND ended_at IS NULL
             AND state IN ('overdue','failed','warning') RETURNING NOT muted",
        )
        .bind(id)
        .fetch_optional(&mut *db)
        .await?
        .unwrap_or(false)
    } else {
        sqlx::query_scalar::<_, bool>(
            "INSERT INTO fleet_events(device_id,state,muted)
             SELECT id,$2,coalesce(muted_until>now(),false) FROM fleet_devices WHERE id=$1
             ON CONFLICT DO NOTHING RETURNING NOT muted",
        )
        .bind(id)
        .bind(status)
        .fetch_optional(&mut *db)
        .await?
        .unwrap_or(false)
    };
    if announce {
        // The general admin messages tab can see all system messages. Keep device details private.
        sqlx::query("INSERT INTO system_messages(title,content,level,target_type,target_user_id,expires_at)
            SELECT $2,'请在管理后台的设备与事件页面查看详情。',$3,'user',owner_id,now()+interval '7 days'
            FROM fleet_devices WHERE id=$1 AND (muted_until IS NULL OR muted_until<=now())")
            .bind(id).bind(if recovery{"监控项已恢复"}else{match status{"overdue"=>"心跳已逾期","failed"=>"备份失败",_=>"资源使用率达到阈值"}})
            .bind(if recovery{"success"}else{"warning"}).execute(db).await?;
    }
    Ok(())
}
pub(super) async fn scan(pg: &PgPool) -> AppResult<()> {
    let mut tx = pg.begin().await?;
    let ids = sqlx::query_scalar::<_, Uuid>(
        "WITH overdue AS (
            SELECT d.id FROM fleet_devices d JOIN users u ON u.id=d.owner_id
            WHERE d.due_at<=now() AND d.state<>'overdue' AND u.role IN ('admin','superadmin')
            ORDER BY d.due_at LIMIT 100 FOR UPDATE OF d SKIP LOCKED
         ) UPDATE fleet_devices SET state='overdue' FROM overdue
           WHERE fleet_devices.id=overdue.id RETURNING fleet_devices.id",
    )
    .fetch_all(&mut *tx)
    .await?;
    for id in ids {
        incident(&mut tx, id, "overdue").await?
    }
    tx.commit().await?;
    Ok(())
}
pub(super) async fn prune(pg: &PgPool) -> AppResult<()> {
    sqlx::query("DELETE FROM fleet_samples WHERE ctid IN (
       SELECT ctid FROM fleet_samples WHERE sampled_at<now()-interval '7 days' LIMIT 10000 FOR UPDATE SKIP LOCKED)")
       .execute(pg).await?;
    sqlx::query("DELETE FROM fleet_backup_runs WHERE ctid IN (
       SELECT ctid FROM fleet_backup_runs WHERE sampled_at<now()-interval '30 days' LIMIT 10000 FOR UPDATE SKIP LOCKED)")
       .execute(pg).await?;
    sqlx::query("DELETE FROM fleet_traffic WHERE day < date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai') - interval '12 months'").execute(pg).await?;
    sqlx::query("DELETE FROM fleet_events WHERE ended_at<now()-interval '30 days'")
        .execute(pg)
        .await?;
    Ok(())
}

pub async fn watch(state: Arc<AppState>, shutdown: Arc<AtomicBool>) {
    let mut cleanup = tokio::time::Instant::now();
    loop {
        if let Err(error) = scan(&state.pg).await {
            tracing::warn!(%error,"fleet deadline check failed")
        }
        if tokio::time::Instant::now() >= cleanup {
            if let Err(error) = prune(&state.pg).await {
                tracing::warn!(%error,"fleet cleanup failed")
            }
            cleanup = tokio::time::Instant::now() + Duration::from_secs(300);
        }
        if !crate::tasks::sleep_or_shutdown(Duration::from_secs(20), &shutdown).await {
            break;
        }
    }
}

// Keep a separate incident until each affected label has a fresh good sample.
// A partial snapshot or a retired disk is not proof of recovery.
async fn drives(db: &mut PgConnection, id: Uuid, stats: &Stats) -> AppResult<()> {
    if stats.drive_alarm().is_none() && stats.healthy_drives().is_empty() {
        return Ok(());
    }
    let previous = sqlx::query_as::<_,(Vec<String>,bool)>(
        "SELECT drives,muted FROM fleet_events WHERE device_id=$1 AND state='disk_health' AND ended_at IS NULL FOR UPDATE")
        .bind(id).fetch_optional(&mut *db).await?;
    let (old, muted) = previous.unwrap_or_default();
    let healthy = stats.healthy_drives();
    let mut next: Vec<_> = old
        .iter()
        .filter(|n| !healthy.contains(n))
        .cloned()
        .collect();
    next.extend(stats.failed_drives());
    next.sort_unstable();
    next.dedup();
    if next == old {
        return Ok(());
    }
    let recovery = next.is_empty();
    let notify = if recovery {
        sqlx::query("UPDATE fleet_events SET ended_at=now() WHERE device_id=$1 AND state='disk_health' AND ended_at IS NULL")
            .bind(id).execute(&mut *db).await?;
        !muted
    } else if old.is_empty() {
        sqlx::query_scalar::<_,bool>("INSERT INTO fleet_events(device_id,state,drives,muted)
           SELECT id,'disk_health',$2,coalesce(muted_until>now(),false) FROM fleet_devices WHERE id=$1 RETURNING NOT muted")
           .bind(id).bind(&next).fetch_one(&mut *db).await?
    } else {
        let more = next.iter().any(|n| !old.contains(n));
        sqlx::query("UPDATE fleet_events SET drives=$2,acknowledged_at=CASE WHEN $3 THEN NULL ELSE acknowledged_at END
             WHERE device_id=$1 AND state='disk_health' AND ended_at IS NULL")
             .bind(id).bind(&next).bind(more).execute(&mut *db).await?;
        more && !muted
    };
    if notify {
        sqlx::query(
            "INSERT INTO system_messages(title,content,level,target_type,target_user_id,expires_at)
         SELECT $2,'请在服务中心的监控面板查看磁盘详情。',$3,'user',owner_id,now()+interval '7 days'
         FROM fleet_devices WHERE id=$1 AND (muted_until IS NULL OR muted_until<=now())",
        )
        .bind(id)
        .bind(if recovery {
            "磁盘健康检查已恢复"
        } else {
            "磁盘健康检查异常"
        })
        .bind(if recovery { "success" } else { "warning" })
        .execute(db)
        .await?;
    }
    Ok(())
}
