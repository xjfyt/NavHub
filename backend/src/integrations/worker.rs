//! Use the same current bindings and owner filters as the private inbox.
//! Outbound requests never hold a DB connection and never include names.
use super::*;
use std::{
    collections::BTreeMap,
    sync::atomic::{AtomicBool, Ordering},
};
use time::OffsetDateTime;
use transport::Channel;

pub async fn watch(state: Arc<AppState>, shutdown: Arc<AtomicBool>) {
    while crate::tasks::sleep_or_shutdown(Duration::from_secs(60), &shutdown).await {
        if daily(&state).await.is_err() {
            tracing::warn!("daily review unavailable")
        }
        for c in &state.cfg.integrations.channels {
            if shutdown.load(Ordering::Relaxed) {
                return;
            }
            if dispatch(&state, c).await.is_err() {
                tracing::warn!("notification worker unavailable")
            }
        }
    }
}

pub(super) async fn daily(state: &AppState) -> AppResult<()> {
    let owners: Vec<Uuid> = sqlx::query_scalar(
        "SELECT d.owner_id FROM automation_daily d JOIN users u ON u.id=d.owner_id
      WHERE d.next_at<=now() AND NOT u.must_change_password AND u.role IN ('admin','superadmin') ORDER BY next_at LIMIT 16",
    )
    .fetch_all(&state.pg)
    .await?;
    for id in owners {
        let text = inspect(state, id).await?.text();
        // The daily message is local only and committed together with its next slot.
        sqlx::query("WITH run AS (
            UPDATE automation_daily d SET last_sent=now(),last_summary=$2,next_at=CASE WHEN slot>now() THEN slot ELSE slot+interval '24 hours' END
            FROM (SELECT date_trunc('day',now(),'UTC')+hour_utc*interval '1 hour' AS slot
             FROM automation_daily WHERE owner_id=$1) s
            WHERE d.owner_id=$1 AND d.next_at<=now() AND EXISTS(SELECT FROM users WHERE id=$1 AND NOT must_change_password AND role IN ('admin','superadmin')) RETURNING d.owner_id
           ) INSERT INTO system_messages(title,content,level,target_type,target_user_id,expires_at)
            SELECT '每日运维巡检','巡检已完成，请打开服务中心的「自动化」查看报告。','info','user',owner_id,now()+interval '7 days' FROM run")
        .bind(id).bind(text).execute(&state.pg).await?;
    }
    sqlx::query("DELETE FROM automation_reviews WHERE expires_at<now()-interval '1 minute'")
        .execute(&state.pg)
        .await?;
    sqlx::query("DELETE FROM automation_receipts WHERE created_at<now()-interval '31 days'")
        .execute(&state.pg)
        .await?;
    Ok(())
}

fn category(kind: &str) -> &'static str {
    match kind {
        "certificate" => "证书",
        "docker_restart" => "容器重启",
        "docker_unhealthy" => "容器状态",
        "disk_health" => "磁盘健康",
        "warning" => "主机资源",
        "overdue" => "心跳逾期",
        "failed" => "备份失败",
        "down" => "服务不可用",
        _ => "其他",
    }
}

type Event = (Uuid, &'static str, &'static str);
fn changes(alerts: &[Alert], since: i64, now: i64) -> Vec<Event> {
    let mut items = Vec::new();
    for a in alerts {
        if a.muted {
            continue;
        }
        let label = category(&a.kind);
        if a.started_at >= since && a.started_at >= now - 86400 {
            items.push((a.id, if a.urgent { "urgent" } else { "open" }, label));
        }
        if a.ended_at.is_some_and(|v| v >= since && v >= now - 86400) {
            items.push((a.id, "resolved", label));
        }
    }
    items
}

fn message(changes: &[Event]) -> String {
    let mut grouped = BTreeMap::new();
    for &(_, phase, label) in changes {
        let action = match phase {
            "urgent" => "紧急",
            "resolved" => "恢复",
            _ => "提醒",
        };
        *grouped.entry((action, label)).or_insert(0) += 1;
    }
    let mut text = "NavHub · 监控事件".to_owned();
    for ((state, name), n) in grouped {
        text.push_str(&format!("\n{state} · {name} × {n}"));
    }
    text.push_str("\n登录服务中心查看详情。");
    text
}

async fn dispatch(state: &AppState, c: &Channel) -> AppResult<()> {
    let Some((transport, binding)) = c.load() else {
        return Ok(());
    };
    deliver(state, c.owner_id, c.kind, &binding, async |text| {
        transport.send(&text).await
    })
    .await
}

pub(super) async fn deliver(
    state: &AppState,
    owner: Uuid,
    channel: Kind,
    binding: &[u8],
    emit: impl AsyncFnOnce(String) -> Option<()>,
) -> AppResult<()> {
    let lease = Uuid::new_v4();
    let kind = channel.key();
    let Some(since) = sqlx::query_scalar::<_, i64>(
        "UPDATE automation_channels SET lease=$3,next_at=now()+interval '2 minutes'
         WHERE owner_id=$1 AND kind=$2 AND binding=$4 AND next_at<=now()
           AND EXISTS(SELECT FROM users WHERE id=$1 AND NOT must_change_password AND role IN ('admin','superadmin'))
         RETURNING ceil(extract(epoch FROM enabled_since))::bigint",
    )
    .bind(owner)
    .bind(kind)
    .bind(lease)
    .bind(binding)
    .fetch_optional(&state.pg)
    .await?
    else {
        return Ok(());
    };
    let alerts = events(state, owner).await?;
    let mut changes = changes(&alerts, since, OffsetDateTime::now_utc().unix_timestamp());
    if !changes.is_empty() {
        let ids: Vec<_> = changes.iter().map(|x| x.0).collect();
        let seen = sqlx::query_as::<_, (Uuid,String)>("SELECT event_id,phase FROM automation_receipts WHERE owner_id=$1 AND kind=$2 AND event_id=ANY($3)")
        .bind(owner).bind(kind).bind(ids).fetch_all(&state.pg).await?;
        changes.retain(|&(id, phase, _)| !seen.iter().any(|(done, p)| *done == id && p == phase));
    }
    let sent = !changes.is_empty();
    if sent {
        let active: bool = sqlx::query_scalar("SELECT EXISTS(SELECT FROM automation_channels c JOIN users u ON u.id=c.owner_id WHERE c.lease=$1 AND NOT u.must_change_password AND u.role IN ('admin','superadmin'))")
        .bind(lease).fetch_one(&state.pg).await?;
        if !active {
            return Ok(());
        }
        if !matches!(
            tokio::time::timeout(Duration::from_secs(10), emit(message(&changes))).await,
            Ok(Some(()))
        ) {
            sqlx::query("UPDATE automation_channels SET lease=NULL,failures=least(failures+1,31),next_at=now()+make_interval(mins=>least(30,1<<least(failures,5))) WHERE lease=$1")
            .bind(lease).execute(&state.pg).await?;
            return Ok(());
        }
    }
    let mut tx = state.pg.begin().await?;
    let updated = sqlx::query("UPDATE automation_channels SET lease=NULL,next_at=now()+interval '45 seconds',failures=CASE WHEN $2 THEN 0 ELSE failures END,
        last_sent=CASE WHEN $2 THEN now() ELSE last_sent END WHERE lease=$1").bind(lease).bind(sent).execute(&mut *tx).await?;
    if updated.rows_affected() == 1 && sent {
        let ids: Vec<_> = changes.iter().map(|x| x.0).collect();
        let phases: Vec<_> = changes.iter().map(|x| x.1).collect();
        sqlx::query("INSERT INTO automation_receipts(owner_id,kind,event_id,phase) SELECT $1,$2,x.id,x.phase FROM unnest($3::uuid[],$4::text[]) x(id,phase) ON CONFLICT DO NOTHING")
            .bind(owner).bind(kind).bind(ids).bind(phases).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn generic_batch() {
        let id = Uuid::new_v4();
        let text = message(&[
            (id, "urgent", "证书"),
            (Uuid::new_v4(), "urgent", "证书"),
            (id, "resolved", "证书"),
        ]);
        assert!(text.contains("紧急 · 证书 × 2"));
        assert!(text.contains("恢复 · 证书 × 1"));
        assert!(!text.contains(&id.to_string()));
        assert_eq!(category("https://private.invalid/secret"), "其他");
    }
}
