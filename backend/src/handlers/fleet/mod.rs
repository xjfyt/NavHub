//! Each write locks the device before changing its state, credential or alert.
use crate::{
    auth::require_at_least_admin,
    error::{AppError, AppResult},
    models::SessionUser,
    state::AppState,
};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    Extension, Json,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{PgConnection, PgPool};
use std::{
    sync::{atomic::AtomicBool, Arc},
    time::Duration,
};
use uuid::Uuid;

mod events;
mod stats;
mod trends;
pub use trends::trends;
mod usage;
pub use events::{report, watch};
pub use usage::usage;
#[cfg(test)]
mod tests;

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Device {
    id: Uuid,
    name: String,
    kind: String,
    state: String,
    last_seen: Option<i64>,
    deadline_secs: i32,
    threshold: i32,
    muted_until: Option<i64>,
    cpu: Option<f32>,
    memory: Option<f32>,
    disk: Option<f32>,
    stats: serde_json::Value,
    recent: serde_json::Value,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Event {
    id: Uuid,
    device_id: Uuid,
    name: String,
    state: String,
    started_at: i64,
    ended_at: Option<i64>,
    muted: bool,
    containers: Vec<String>,
    drives: Vec<String>,
}

#[derive(Serialize)]
pub struct Dashboard {
    devices: Vec<Device>,
    events: Vec<Event>,
}

pub async fn list(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Dashboard>> {
    summary(&state.pg, &user).await.map(Json)
}
async fn summary(pool: &PgPool, user: &SessionUser) -> AppResult<Dashboard> {
    require_at_least_admin(user.role)?;
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let devices = sqlx::query_as::<_, Device>(
        "SELECT d.id,d.name,d.kind,d.state,d.deadline_secs,d.threshold,
         floor(extract(epoch FROM d.last_seen))::bigint last_seen,
         floor(extract(epoch FROM d.muted_until))::bigint muted_until,
         s.cpu,s.memory,s.disk,d.stats,coalesce(s.recent,'[]'::jsonb) recent
         FROM fleet_devices d LEFT JOIN LATERAL (
            SELECT (array_agg(cpu ORDER BY sampled_at DESC))[1] cpu,
                   (array_agg(memory ORDER BY sampled_at DESC))[1] memory,
                   (array_agg(disk ORDER BY sampled_at DESC))[1] disk,
                   jsonb_agg(jsonb_build_object(
                       'at',floor(extract(epoch FROM sampled_at))::bigint,
                       'cpu',cpu,'rxBps',rx_bps,'txBps',tx_bps,'probes',probes
                   ) ORDER BY sampled_at) recent
            FROM (
                SELECT sampled_at,cpu,memory,disk,rx_bps,tx_bps,probes
                FROM fleet_samples WHERE device_id=d.id
                ORDER BY sampled_at DESC LIMIT 30
            ) points
         ) s ON true WHERE d.owner_id=$1 ORDER BY d.created_at",
    )
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;
    let events=sqlx::query_as::<_,Event>(
        "SELECT e.id,e.device_id,d.name,e.state,e.muted,e.containers,e.drives,
         floor(extract(epoch FROM e.started_at))::bigint started_at,
         floor(extract(epoch FROM e.ended_at))::bigint ended_at
         FROM fleet_events e JOIN fleet_devices d ON e.device_id=d.id
         WHERE d.owner_id=$1 ORDER BY (e.ended_at IS NULL) DESC, coalesce(e.ended_at,e.started_at) DESC LIMIT 50"
    ).bind(user.id).fetch_all(&mut *tx).await?;
    tx.commit().await?;
    Ok(Dashboard { devices, events })
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Point {
    at: i64,
    cpu: f64,
    memory: f64,
    disk: f64,
}

pub async fn history(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Vec<Point>>> {
    trend(&state.pg, &user, id).await.map(Json)
}
async fn trend(pg: &PgPool, user: &SessionUser, id: Uuid) -> AppResult<Vec<Point>> {
    require_at_least_admin(user.role)?;
    let result = sqlx::query_as::<_, Point>(
        "SELECT floor(extract(epoch FROM s.sampled_at)/900)::bigint*900 AS at,
         avg(s.cpu) AS cpu, avg(s.memory) AS memory, avg(s.disk) AS disk
         FROM fleet_samples s JOIN fleet_devices d ON d.id=s.device_id
         WHERE s.device_id=$1 AND d.owner_id=$2 AND s.sampled_at>=now()-interval '24 hours'
         GROUP BY 1 ORDER BY 1",
    )
    .bind(id)
    .bind(user.id)
    .fetch_all(pg)
    .await?;
    Ok(result)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Registration {
    name: String,
    kind: String,
    deadline_secs: i32,
    threshold: i32,
}
#[derive(Serialize)]
pub struct Key {
    id: Uuid,
    token: String,
}

fn issue() -> String {
    hex::encode(rand::random::<[u8; 32]>())
}
fn digest(secret: &str) -> Vec<u8> {
    Sha256::digest(secret.as_bytes()).to_vec()
}

async fn audit(db: &mut PgConnection, user: &SessionUser, id: Uuid, action: &str) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO audit_log(actor_id,actor_name,action,target,kind) VALUES($1,$2,$3,$4,'fleet')",
    )
    .bind(user.id)
    .bind(&user.username)
    .bind(action)
    .bind(id.to_string())
    .execute(db)
    .await?;
    Ok(())
}

pub async fn create(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<Registration>,
) -> AppResult<Json<Key>> {
    register(&state.pg, &user, body).await.map(Json)
}

async fn register(pg: &PgPool, user: &SessionUser, body: Registration) -> AppResult<Key> {
    require_at_least_admin(user.role)?;
    let name = body.name.trim();
    if name.is_empty()
        || name.chars().count() > 64
        || name.chars().any(char::is_control)
        || !matches!(body.kind.as_str(), "host" | "backup")
        || !(60..=2678400).contains(&body.deadline_secs)
        || !(1..=100).contains(&body.threshold)
    {
        return Err(AppError::BadRequest(
            "请检查设备名称、类型、阈值与超时时间".into(),
        ));
    }
    let mut tx = pg.begin().await?;
    sqlx::query("SELECT id FROM users WHERE id=$1 FOR UPDATE")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    if sqlx::query_scalar::<_, i64>("SELECT count(*) FROM fleet_devices WHERE owner_id=$1")
        .bind(user.id)
        .fetch_one(&mut *tx)
        .await?
        >= 100
    {
        return Err(AppError::Conflict("每个账号最多可登记 100 项".into()));
    }
    let token = issue();
    let id = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO fleet_devices(owner_id,name,kind,token_hash,deadline_secs,threshold,due_at)
         VALUES($1,$2,$3,$4,$5,$6,now()+$5*interval '1 second') RETURNING id",
    )
    .bind(user.id)
    .bind(name)
    .bind(body.kind)
    .bind(digest(&token))
    .bind(body.deadline_secs)
    .bind(body.threshold)
    .fetch_one(&mut *tx)
    .await?;
    audit(&mut tx, user, id, "fleet.create").await?;
    tx.commit().await?;
    Ok(Key { id, token })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Silence {
    minutes: i32,
}

pub async fn mute(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Json(body): Json<Silence>,
) -> AppResult<StatusCode> {
    change(&state.pg, &user, id, Change::Mute(body.minutes)).await?;
    Ok(StatusCode::NO_CONTENT)
}
pub async fn delete(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    change(&state.pg, &user, id, Change::Remove).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn rotate(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Key>> {
    let token = issue();
    change(&state.pg, &user, id, Change::Rotate(&token)).await?;
    Ok(Json(Key { id, token }))
}
enum Change<'a> {
    Remove,
    Rotate(&'a str),
    Mute(i32),
}
async fn change(pg: &PgPool, user: &SessionUser, id: Uuid, change: Change<'_>) -> AppResult<()> {
    require_at_least_admin(user.role)?;
    let mut tx = pg.begin().await?;
    let (query,action)=match change {
        Change::Remove=>(sqlx::query("DELETE FROM fleet_devices WHERE id=$1 AND owner_id=$2").bind(id).bind(user.id),"fleet.delete"),
        Change::Rotate(token)=>(sqlx::query("UPDATE fleet_devices SET token_hash=$3 WHERE id=$1 AND owner_id=$2").bind(id).bind(user.id).bind(digest(token)),"fleet.rotate"),
        Change::Mute(n) if (0..=10080).contains(&n)=>(sqlx::query("UPDATE fleet_devices SET muted_until=CASE WHEN $3::int=0 THEN NULL ELSE now()+$3*interval '1 minute' END WHERE id=$1 AND owner_id=$2").bind(id).bind(user.id).bind(n),"fleet.mute"),
        _=>return Err(AppError::BadRequest("静默范围为 0 到 10080 分钟".into())),
    };
    if query.execute(&mut *tx).await?.rows_affected() != 1 {
        return Err(AppError::NotFound);
    }
    audit(&mut tx, user, id, action).await?;
    tx.commit().await?;
    Ok(())
}
