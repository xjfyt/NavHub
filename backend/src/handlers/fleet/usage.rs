use super::*;
use stats::Stats;

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    device_id: Uuid,
    day: String,
    rx: i64,
    tx: i64,
    intervals: i32,
}

// This endpoint is fetched only when the owner views usage, separate from the
// frequent dashboard refresh. Include the current day even with no samples.
#[derive(Serialize)]
pub struct Calendar {
    today: String,
    rows: Vec<Usage>,
}

pub async fn usage(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Calendar>> {
    calendar(&state.pg, &user).await.map(Json)
}

pub(super) async fn calendar(pg: &PgPool, user: &SessionUser) -> AppResult<Calendar> {
    require_at_least_admin(user.role)?;
    let today = sqlx::query_scalar::<_, String>(
        "SELECT to_char(now() AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD')",
    )
    .fetch_one(pg)
    .await?;
    let rows=sqlx::query_as::<_,Usage>("SELECT t.device_id,to_char(t.day,'YYYY-MM-DD') AS day,t.rx,t.tx,t.intervals
        FROM fleet_traffic t JOIN fleet_devices d ON d.id=t.device_id
        WHERE d.owner_id=$1 AND t.day >= date_trunc('month',$2::date::timestamp) - interval '12 months'
        ORDER BY t.day,t.device_id")
        .bind(user.id).bind(&today).fetch_all(pg).await?;
    Ok(Calendar { today, rows })
}

// Run before overwriting d.stats and in the same transaction. Drop the interval
// across a reboot, a counter reset, an interface change or a missing heartbeat.
pub(super) async fn record(db: &mut PgConnection, id: Uuid, s: &Stats) -> AppResult<()> {
    let (Some(rx), Some(tx), Some(iface), Some(up)) =
        (s.rx_bytes, s.tx_bytes, &s.interface, s.uptime_secs)
    else {
        return Ok(());
    };
    sqlx::query("INSERT INTO fleet_traffic(device_id,day,rx,tx,intervals)
     SELECT id,(now() AT TIME ZONE 'Asia/Shanghai')::date,
        $2-(stats->>'rxBytes')::bigint,$3-(stats->>'txBytes')::bigint,1
     FROM fleet_devices WHERE id=$1 AND due_at>=now() AND stats->>'interface'=$4
        AND (stats->>'uptimeSecs')::bigint < $5 AND (stats->>'rxBytes')::bigint <= $2 AND (stats->>'txBytes')::bigint <= $3
     ON CONFLICT(device_id,day) DO UPDATE SET rx=fleet_traffic.rx+excluded.rx,tx=fleet_traffic.tx+excluded.tx,intervals=fleet_traffic.intervals+1")
        .bind(id).bind(rx as i64).bind(tx as i64).bind(iface).bind(up as i64).execute(db).await?;
    Ok(())
}
