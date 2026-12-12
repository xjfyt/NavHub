//! Owner-scoped operations. Nothing is scheduled or sent on a fresh install.
#[cfg(test)]
mod tests;
mod transport;
mod worker;
use crate::{
    auth::require_at_least_admin,
    error::{AppError, AppResult},
    handlers::services::alerts::{self, Alert},
    models::SessionUser,
    state::AppState,
};
use axum::{
    extract::{DefaultBodyLimit, State},
    http::StatusCode,
    routing::{get, post},
    Extension, Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::PgPool;
use std::{sync::Arc, time::Duration};
pub use transport::Config;
use transport::{Assistant, Kind};
use uuid::Uuid;
pub use worker::watch;

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/admin/integrations", get(status))
        .route("/admin/integrations/channel", post(change_channel))
        .route("/admin/integrations/daily", post(schedule))
        .route("/admin/integrations/preview", post(preview))
        .route("/admin/integrations/ask", post(ask))
        .layer(DefaultBodyLimit::max(2048))
}

async fn events(state: &AppState, owner: Uuid) -> AppResult<Vec<Alert>> {
    // Background jobs carry only the owner's ID. Their role is always read
    // from the DB first; no session credentials are stored by the worker.
    let (role, username, email) = sqlx::query_as::<_, (crate::models::Role, String, String)>(
        "SELECT role,username,email FROM users WHERE id=$1 AND NOT must_change_password AND role IN ('admin','superadmin')",
    )
    .bind(owner)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(AppError::Forbidden("admin_required"))?;
    let user = SessionUser {
        id: owner,
        role,
        username,
        email,
    };
    alerts::visible(&state.pg, &user, &crate::service_probe::targets(&state.cfg)).await
}

#[derive(Default, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Summary {
    hosts: i64,
    active: i64,
    backups: i64,
    failed_backups: i64,
    peak_cpu: Option<i32>,
    peak_memory: Option<i32>,
    peak_disk: Option<i32>,
    #[sqlx(default)]
    open: i64,
    #[sqlx(default)]
    urgent: i64,
    #[sqlx(default)]
    outages: i64,
    #[sqlx(default)]
    certificate: i64,
    #[sqlx(default)]
    docker: i64,
    #[sqlx(default)]
    recoveries: i64,
}

impl Summary {
    fn classify(&mut self, events: &[Alert], now: i64) {
        for e in events {
            if let Some(end) = e.ended_at {
                self.recoveries += i64::from(end >= now - 86400);
            } else {
                self.open += 1;
                self.urgent += i64::from(e.urgent);
                match e.kind.as_str() {
                    "down" => self.outages += 1,
                    "certificate" => self.certificate += 1,
                    "docker_unhealthy" | "docker_restart" => self.docker += 1,
                    _ => {}
                }
            }
        }
    }
    fn text(&self) -> String {
        let show = |v: Option<i32>| v.map_or_else(|| "无样本".to_owned(), |n| format!("{n}%"));
        format!(
           concat!(
             "已上报且未逾期主机 {}/{}，备份失败或逾期 {}/{}。\n",
             "近 24 小时 CPU、内存、磁盘峰值分别为 {}、{}、{}。\n",
             "可见告警中未结束 {} 项，紧急 {} 项。服务中断 {} 项，证书 {} 项，容器 {} 项。近 24 小时已恢复 {} 项。"
           ),
           self.active, self.hosts, self.failed_backups, self.backups,
           show(self.peak_cpu), show(self.peak_memory), show(self.peak_disk),
           self.open, self.urgent, self.outages, self.certificate, self.docker, self.recoveries,
        )
    }
}

async fn inspect(state: &AppState, id: Uuid) -> AppResult<Summary> {
    let mut summary = sqlx::query_as::<_, Summary>(
    "WITH devices AS (SELECT id,kind,state,last_seen,due_at FROM fleet_devices WHERE owner_id=$1),
     peaks AS (SELECT round(max(cpu))::int AS peak_cpu,round(max(memory))::int AS peak_memory,
        round(max(disk))::int AS peak_disk FROM fleet_samples s JOIN devices d ON s.device_id=d.id
        WHERE sampled_at>=now()-interval '24 hours')
     SELECT * FROM peaks CROSS JOIN (
        SELECT count(*) FILTER(WHERE kind='host') AS hosts,
        count(*) FILTER(WHERE kind='host' AND last_seen IS NOT NULL AND due_at>now()) AS active,
        count(*) FILTER(WHERE kind='backup') AS backups,
        count(*) FILTER(WHERE kind='backup' AND (state='failed' OR due_at<=now())) AS failed_backups
        FROM devices) counts")
    .bind(id)
    .fetch_one(&state.pg)
    .await?;
    summary.classify(
        &events(state, id).await?,
        time::OffsetDateTime::now_utc().unix_timestamp(),
    );
    Ok(summary)
}

fn assistant(state: &AppState, id: Uuid) -> Option<&Assistant> {
    state
        .cfg
        .integrations
        .assistant
        .as_ref()
        .filter(|a| a.owners.contains(&id))
}

async fn status(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Value>> {
    require_at_least_admin(user.role)?;
    let summary = inspect(&state, user.id).await?;
    let channels = sqlx::query_as::<_, (String, Vec<u8>, i32, Option<i64>)>(
        "SELECT kind,binding,failures,floor(extract(epoch from last_sent))::bigint
         FROM automation_channels WHERE owner_id=$1",
    )
    .bind(user.id)
    .fetch_all(&state.pg)
    .await?;
    let routes: Vec<_> = state
        .cfg
        .integrations
        .channels
        .iter()
        .filter(|c| c.owner_id == user.id)
        .map(|c| {
            let key = c.load().map(|(_, k)| k);
            let sub = channels
                .iter()
                .find(|(kind, binding, ..)| kind == c.kind.key() && Some(binding) == key.as_ref());
            json!({
                "kind": c.kind,
                "ready": key.is_some(),
                "enabled": sub.is_some(),
                "failures": sub.map_or(0, |s| s.2),
                "lastSent": sub.and_then(|s| s.3)
            })
        })
        .collect();
    let daily = sqlx::query_as::<_, (i16,i64,Option<i64>,Option<String>)>(
        "SELECT hour_utc,floor(extract(epoch from next_at))::bigint,
                floor(extract(epoch from last_sent))::bigint,last_summary
         FROM automation_daily WHERE owner_id=$1",
    )
    .bind(user.id)
    .fetch_optional(&state.pg)
    .await?
    .map(|(hour,next,last,report)| {
        json!({"hourUtc":hour,"nextAt":next,"lastSent":last,"report":report})
    });
    let ai = assistant(&state, user.id).and_then(|a| {
        Some(json!({
            "provider": a.provider,
            "model": a.model,
            "host": a.url()?.host_str(),
            "ready": a.binding().is_some()
        }))
    });
    Ok(Json(
        json!({"summary":summary,"channels":routes,"daily":daily,"assistant":ai}),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Subscription {
    kind: Kind,
    enabled: bool,
}

async fn change_channel(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(input): Json<Subscription>,
) -> AppResult<StatusCode> {
    require_at_least_admin(user.role)?;
    if !input.enabled {
        sqlx::query("DELETE FROM automation_channels WHERE owner_id=$1 AND kind=$2")
            .bind(user.id)
            .bind(input.kind.key())
            .execute(&state.pg)
            .await?;
    } else {
        let (_, binding) = state
            .cfg
            .integrations
            .channels
            .iter()
            .find(|c| c.owner_id == user.id && c.kind == input.kind)
            .and_then(|c| c.load())
            .ok_or(AppError::Unavailable("channel_unconfigured"))?;
        sqlx::query("INSERT INTO automation_channels(owner_id,kind,binding) VALUES($1,$2,$3)
        ON CONFLICT(owner_id,kind) DO UPDATE SET binding=excluded.binding,enabled_since=now(),next_at=now(),lease=NULL,failures=0,last_sent=NULL
        WHERE automation_channels.binding<>excluded.binding")
        .bind(user.id).bind(input.kind.key()).bind(binding).execute(&state.pg).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Schedule {
    hour_utc: i16,
}

async fn schedule(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(input): Json<Schedule>,
) -> AppResult<StatusCode> {
    require_at_least_admin(user.role)?;
    set_daily(&state.pg, user.id, input.hour_utc).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn set_daily(pg: &PgPool, id: Uuid, hour: i16) -> AppResult<()> {
    match hour {
        -1 => sqlx::query("DELETE FROM automation_daily WHERE owner_id=$1")
            .bind(id)
            .execute(pg)
            .await?,
        0..=23 => sqlx::query("INSERT INTO automation_daily(owner_id,hour_utc,next_at)
             SELECT $1,$2,CASE WHEN slot>now() THEN slot ELSE slot+interval '24 hours' END
             FROM (SELECT date_trunc('day',now(),'UTC')+$2::smallint*interval '1 hour' AS slot) t
             ON CONFLICT(owner_id) DO UPDATE SET hour_utc=excluded.hour_utc,next_at=excluded.next_at")
             .bind(id)
             .bind(hour)
             .execute(pg)
             .await?,
        _ => return Err(AppError::BadRequest("无效的巡检时间".into())),
    };
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Preview {
    intent: Intent,
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Intent {
    Triage,
    Capacity,
    Backup,
}
impl Intent {
    fn prompt(self, summary: &Summary) -> String {
        let task = match self {
            Self::Triage => "按影响程度排列最先应检查的三项问题。",
            Self::Capacity => "评估容量风险，区分短期峰值与需要继续观察的指标。",
            Self::Backup => "评估备份覆盖风险，给出下一次恢复演练的检查清单。",
        };
        format!("请以中文简短回答。仅根据以下监控汇总进行分析，不猜测根因、主机或服务名称，不提供命令。标明缺失数据。{task}\n{}",summary.text())
    }
}

async fn preview(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(input): Json<Preview>,
) -> AppResult<Json<Value>> {
    require_at_least_admin(user.role)?;
    let ai = assistant(&state, user.id).ok_or(AppError::Forbidden("assistant_disabled"))?;
    let binding = ai
        .binding()
        .ok_or(AppError::Unavailable("assistant_unconfigured"))?;
    let prompt = input.intent.prompt(&inspect(&state, user.id).await?);
    let nonce = Uuid::new_v4();
    sqlx::query("INSERT INTO automation_reviews(owner_id,nonce,binding,prompt,expires_at) VALUES($1,$2,$3,$4,now()+interval '5 minutes')
        ON CONFLICT(owner_id) DO UPDATE SET nonce=excluded.nonce,binding=excluded.binding,prompt=excluded.prompt,expires_at=excluded.expires_at")
        .bind(user.id).bind(nonce).bind(binding).bind(&prompt).execute(&state.pg).await?;
    Ok(Json(
        json!({"nonce":nonce,"prompt":prompt,"host":ai.url().and_then(|u|u.host_str().map(String::from)), "model":ai.model}),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Approval {
    nonce: Uuid,
    confirmed: bool,
}

async fn consume(pg: &PgPool, id: Uuid, approval: Approval, binding: &[u8]) -> AppResult<String> {
    if !approval.confirmed {
        return Err(AppError::BadRequest("请确认发送内容".into()));
    }
    sqlx::query_scalar(
        "UPDATE automation_reviews SET last_used=now(),expires_at=now()
        WHERE owner_id=$1 AND nonce=$2 AND binding=$3 AND expires_at>now()
        AND (last_used IS NULL OR last_used<now()-interval '30 seconds') RETURNING prompt",
    )
    .bind(id)
    .bind(approval.nonce)
    .bind(binding)
    .fetch_optional(pg)
    .await?
    .ok_or_else(|| AppError::Conflict("预览已过期、重复发送或操作过快，请稍后重新预览".into()))
}

async fn ask(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(input): Json<Approval>,
) -> AppResult<Json<Value>> {
    require_at_least_admin(user.role)?;
    let ai = assistant(&state, user.id).ok_or(AppError::Forbidden("assistant_disabled"))?;
    let binding = ai
        .binding()
        .ok_or(AppError::Unavailable("assistant_unconfigured"))?;
    let prompt = consume(&state.pg, user.id, input, &binding).await?;
    let answer = tokio::time::timeout(Duration::from_secs(12), ai.ask(&prompt, &binding))
        .await
        .ok()
        .flatten()
        .ok_or(AppError::Unavailable("assistant_unavailable"))?;
    Ok(Json(json!({"answer":answer})))
}
