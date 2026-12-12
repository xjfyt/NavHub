//! Separate categories keep healthy host samples from closing Docker incidents.
use super::*;
use stats::{Container, Health, State as ContainerState};
use std::collections::BTreeMap;

#[derive(Default, Serialize, Deserialize, PartialEq, Eq)]
struct Baseline {
    count: Option<u64>,
    unhealthy: bool,
    failed: bool,
    restarted: bool,
}

impl Baseline {
    fn observe(&self, c: &Container) -> Self {
        let running = matches!(c.state, ContainerState::Running);
        let unhealthy = match c.health {
            Some(Health::Unhealthy) => true,
            Some(Health::Healthy) if running => false,
            // A missing check or a warmup is not a recovery signal.
            _ => self.unhealthy,
        };
        let failed = matches!(c.state, ContainerState::Dead | ContainerState::Restarting)
            || (self.failed && !running);
        let restarted = match (self.count, c.restart_count) {
            (Some(old), Some(new)) => new > old || (self.restarted && !running),
            _ => self.restarted,
        };
        Self {
            count: c.restart_count.or(self.count),
            unhealthy,
            failed,
            restarted,
        }
    }

    fn health_alarm(&self) -> bool {
        self.failed || self.unhealthy
    }
}

type Snapshot = BTreeMap<String, Baseline>;

/// Caller already holds the device lock. A missing snapshot does not change the
/// baseline. A complete empty snapshot explicitly retires all tracked names.
pub(super) async fn record(db: &mut PgConnection, id: Uuid, stats: &Stats) -> AppResult<()> {
    let Some(containers) = &stats.docker else {
        return Ok(());
    };
    let sqlx::types::Json(previous) = sqlx::query_scalar::<_, sqlx::types::Json<Snapshot>>(
        "SELECT docker_baseline FROM fleet_devices WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&mut *db)
    .await?;
    let mut current = Snapshot::new();
    for c in containers {
        let old = previous.get(&c.name);
        current.insert(
            c.name.clone(),
            old.unwrap_or(&Baseline::default()).observe(c),
        );
    }
    if previous != current {
        for (state, active) in [
            (
                "docker_unhealthy",
                Baseline::health_alarm as fn(&Baseline) -> bool,
            ),
            ("docker_restart", |b| b.restarted),
        ] {
            let affected = |snapshot: &Snapshot| {
                snapshot
                    .iter()
                    .filter(|(_, b)| active(b))
                    .map(|(name, _)| name.clone())
                    .collect::<Vec<_>>()
            };
            let old = affected(&previous);
            let names = affected(&current);
            if old != names {
                let retired = old.iter().any(|name| !current.contains_key(name));
                transition(db, id, state, &names, retired).await?;
            }
        }
        sqlx::query("UPDATE fleet_devices SET docker_baseline=$2 WHERE id=$1")
            .bind(id)
            .bind(sqlx::types::Json(current))
            .execute(db)
            .await?;
    }
    Ok(())
}

async fn transition(
    db: &mut PgConnection,
    id: Uuid,
    state: &str,
    names: &[String],
    retired: bool,
) -> AppResult<()> {
    let closing = names.is_empty();
    let announced = if closing {
        sqlx::query_scalar::<_, bool>(
            "UPDATE fleet_events SET ended_at=now()
             WHERE device_id=$1 AND state=$2 AND ended_at IS NULL RETURNING NOT muted",
        )
        .bind(id)
        .bind(state)
        .fetch_optional(&mut *db)
        .await?
    } else {
        let inserted = sqlx::query_scalar::<_, bool>(
            "INSERT INTO fleet_events(device_id,state,containers,muted)
             SELECT id,$2,$3,coalesce(muted_until>now(),false) FROM fleet_devices WHERE id=$1
             ON CONFLICT DO NOTHING RETURNING NOT muted",
        )
        .bind(id)
        .bind(state)
        .bind(names)
        .fetch_optional(&mut *db)
        .await?;
        if inserted.is_none() {
            sqlx::query(
                "UPDATE fleet_events SET containers=$3
                         WHERE device_id=$1 AND state=$2 AND ended_at IS NULL",
            )
            .bind(id)
            .bind(state)
            .bind(names)
            .execute(&mut *db)
            .await?;
        }
        inserted
    };
    if announced == Some(true) && !(closing && retired) {
        let title = match (state, closing) {
            ("docker_restart", true) => "容器重启次数已稳定",
            ("docker_restart", false) => "检测到容器重启",
            (_, true) => "容器状态已恢复",
            (_, false) => "检测到容器状态异常",
        };
        // Generic copy only: the owner-scoped event view provides the names.
        sqlx::query("INSERT INTO system_messages(title,content,level,target_type,target_user_id,expires_at)
            SELECT $2,'请在服务中心的设备与事件页面查看详情。',$3,'user',owner_id,now()+interval '7 days'
            FROM fleet_devices WHERE id=$1 AND (muted_until IS NULL OR muted_until<=now())")
            .bind(id).bind(title).bind(if closing {"success"} else {"warning"}).execute(db).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
