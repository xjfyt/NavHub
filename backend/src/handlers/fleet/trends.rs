//! Per-device, bounded rolling windows. Keep the original /history contract intact.
use super::*;
use axum::extract::Query;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Window {
    hours: i32,
}

// Each sample belongs to one interval (start, end]. Slot zero is the newest.
// Group on server time so the client's clock cannot shift data out of view.
fn resolution(kind: &str, hours: i32) -> AppResult<i32> {
    Ok(match (kind, hours) {
        ("host", 1) => 60,
        ("host", 24) => 900,
        ("host", 168) | ("backup", 24) => 3600,
        ("backup", 168 | 720) => 86400,
        _ => return Err(AppError::BadRequest("该设备不支持此时间范围".into())),
    })
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Sample {
    slot: i32,
    first_at: i64,
    last_at: i64,
    n: i64,
    cpu: f64,
    memory: f64,
    disk: f64,
    cpu_peak: f32,
    memory_peak: f32,
    disk_peak: f32,
    rx: Option<f64>,
    tx: Option<f64>,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Runs {
    slot: i32,
    n: i64,
    succeeded: i64,
    last_success: Option<i64>,
    last_failure: Option<i64>,
}

#[derive(Serialize, sqlx::FromRow)]
struct Incident {
    state: String,
    start: i64,
    end: Option<i64>,
}

#[derive(Serialize)]
pub struct Trends {
    end: i64,
    step: i32,
    slots: i32,
    samples: Vec<Sample>,
    runs: Vec<Runs>,
    incidents: Vec<Incident>,
}

pub async fn trends(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Query(window): Query<Window>,
) -> AppResult<Json<Trends>> {
    read(&state.pg, &user, id, window.hours).await.map(Json)
}

async fn read(pg: &PgPool, user: &SessionUser, id: Uuid, hours: i32) -> AppResult<Trends> {
    require_at_least_admin(user.role)?;
    let mut tx = pg.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let (kind, end) = sqlx::query_as::<_, (String, i64)>(
        "SELECT kind, floor(extract(epoch FROM now()))::bigint
         FROM fleet_devices WHERE id=$1 AND owner_id=$2",
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(AppError::NotFound)?;
    let step = resolution(&kind, hours)?;
    let mut result = Trends {
        end,
        step,
        slots: hours * 3600 / step,
        samples: Vec::new(),
        runs: Vec::new(),
        incidents: Vec::new(),
    };
    if kind == "host" {
        result.samples = sqlx::query_as::<_, Sample>(
            "SELECT floor(extract(epoch FROM now()-sampled_at)/$3::int)::int AS slot,
                floor(extract(epoch FROM min(sampled_at)))::bigint first_at,
                floor(extract(epoch FROM max(sampled_at)))::bigint last_at,
                count(*) n, avg(cpu) cpu, avg(memory) memory, avg(disk) disk,
                max(cpu) cpu_peak, max(memory) memory_peak, max(disk) disk_peak,
                avg(rx_bps) rx, avg(tx_bps) tx
             FROM fleet_samples
             WHERE device_id=$1 AND sampled_at>now()-$2::int*interval '1 hour'
                AND sampled_at<=now()
             GROUP BY 1 ORDER BY 1 DESC",
        )
        .bind(id)
        .bind(hours)
        .bind(step)
        .fetch_all(&mut *tx)
        .await?;
    } else {
        result.runs = sqlx::query_as::<_, Runs>(
            "SELECT floor(extract(epoch FROM now()-sampled_at)/$3::int)::int AS slot,
                count(*) n, count(*) FILTER (WHERE success) succeeded,
                floor(extract(epoch FROM max(sampled_at) FILTER (WHERE success)))::bigint last_success,
                floor(extract(epoch FROM max(sampled_at) FILTER (WHERE NOT success)))::bigint last_failure
             FROM fleet_backup_runs
             WHERE device_id=$1 AND sampled_at>now()-$2::int*interval '1 hour'
                AND sampled_at<=now()
             GROUP BY 1 ORDER BY 1 DESC",
        )
        .bind(id).bind(hours).bind(step).fetch_all(&mut *tx).await?;
        result.incidents = sqlx::query_as::<_, Incident>(
            "SELECT state, floor(extract(epoch FROM started_at))::bigint AS start,
                     floor(extract(epoch FROM ended_at))::bigint AS \"end\"
             FROM fleet_events WHERE device_id=$1 AND state IN ('failed','overdue')
                AND (ended_at IS NULL OR ended_at>now()-$2::int*interval '1 hour')
             ORDER BY started_at DESC LIMIT 8",
        )
        .bind(id)
        .bind(hours)
        .fetch_all(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Role;
    use sqlx::Executor;

    #[test]
    fn window_size_is_bounded() {
        for (kind, ranges) in [("host", [1, 24, 168]), ("backup", [24, 168, 720])] {
            for h in ranges {
                let step = resolution(kind, h).unwrap();
                assert_eq!((h * 3600) % step, 0);
                assert!(h * 3600 / step <= 168);
            }
        }
        assert!(resolution("host", 720).is_err());
        assert!(resolution("backup", -1).is_err());
        assert!(resolution("host", i32::MAX).is_err());
    }

    #[tokio::test]
    #[ignore = "requires a local NAVHUB_SERVICES_TEST_URL"]
    async fn postgres_trends() -> anyhow::Result<()> {
        crate::handlers::service_test::isolated(run).await
    }

    async fn run(pg: &PgPool) -> anyhow::Result<()> {
        for m in sqlx::migrate!().iter() {
            pg.execute(m.sql.clone()).await?;
        }
        let mut user = SessionUser {
            id: Uuid::new_v4(),
            username: "reader".into(),
            role: Role::Admin,
            email: "reader@example.test".into(),
        };
        sqlx::query("INSERT INTO users(id,username,email,role) VALUES ($1,'reader','reader@example.test','admin')").bind(user.id).execute(pg).await?;
        let register_body = |kind: &str| Registration {
            name: kind.into(),
            kind: kind.into(),
            deadline_secs: 180,
            threshold: 90,
        };
        let host = register(pg, &user, register_body("host")).await?;
        let backup = register(pg, &user, register_body("backup")).await?;
        sqlx::query(
            "INSERT INTO fleet_samples(device_id,sampled_at,cpu,memory,disk,rx_bps)
            VALUES($1,now()-interval '30 min',12,45,90,NULL),
                  ($1,now()-interval '5 min',10,40,80,0),
                  ($1,now()-interval '6 min',50,10,0,NULL),
                  ($1,now()-interval '25 hours',100,0,0,NULL)",
        )
        .bind(host.id)
        .execute(pg)
        .await?;
        let host_data = read(pg, &user, host.id, 24).await?;
        assert_eq!(host_data.samples.len(), 2);
        assert_eq!(host_data.samples[0].rx, None);
        assert_eq!(host_data.samples[1].rx, Some(0.));
        assert_eq!(host_data.samples[1].cpu, 30.);
        assert_eq!(host_data.samples[1].cpu_peak, 50.);
        assert_eq!(host_data.samples[1].n, 2);
        assert_eq!(read(pg, &user, host.id, 168).await?.samples.len(), 2);
        assert!(read(pg, &user, backup.id, 720).await?.runs.is_empty());
        sqlx::query(
            "INSERT INTO fleet_backup_runs(device_id,sampled_at,success)
            VALUES ($1,now()-interval '31 days',false),
                   ($1,now()-interval '3 days',false),
                   ($1,now()-interval '3 hours',true)",
        )
        .bind(backup.id)
        .execute(pg)
        .await?;
        for status in [StatusCode::NO_CONTENT, StatusCode::TOO_MANY_REQUESTS] {
            assert_eq!(
                events::ingest(pg, &backup.token, events::Report::Backup { success: false })
                    .await?,
                status
            );
        }
        let data = read(pg, &user, backup.id, 720).await?;
        assert_eq!(data.runs.len(), 2);
        assert_eq!(data.runs[1].n, 2);
        assert_eq!(data.runs[1].succeeded, 1);
        assert!(data.runs[1].last_failure > data.runs[1].last_success);
        assert_eq!(data.incidents.len(), 1);
        assert_eq!(data.incidents[0].state, "failed");
        assert!(data.samples.is_empty());
        assert!(!serde_json::to_string(&data)?.contains(&backup.token));
        events::prune(pg).await?;
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM fleet_backup_runs")
            .fetch_one(pg)
            .await?;
        assert_eq!(count, 3);
        user.role = Role::User;
        assert!(read(pg, &user, backup.id, 24).await.is_err());
        user.role = Role::Superadmin;
        user.id = Uuid::new_v4();
        for id in [host.id, backup.id, Uuid::new_v4()] {
            assert!(matches!(
                read(pg, &user, id, 24).await,
                Err(AppError::NotFound)
            ));
        }
        Ok(())
    }
}
