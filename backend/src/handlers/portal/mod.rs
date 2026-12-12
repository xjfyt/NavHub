//! Private dependency views, explicit publishing and opt-in delivery.
//! No service URL, private target, raw metric or topology enters a public DTO.
mod graph;
mod hook;
mod page;
#[cfg(test)]
mod tests;
pub use graph::{edges, link, unlink};
pub(crate) use hook::watch;
pub use page::public;

use crate::{
    auth::require_at_least_admin,
    error::{AppError, AppResult},
    models::{Role, SessionUser},
    service_probe,
    state::AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use std::{collections::HashSet, sync::Arc};
use uuid::Uuid;

#[derive(Serialize, Deserialize, sqlx::FromRow, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Item {
    entry_id: Uuid,
    alias: String,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    id: Uuid,
    revision: Uuid,
    title: String,
    webhook: bool,
    failures: i32,
    sent_at: Option<i64>,
    #[sqlx(skip)]
    items: Vec<Item>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    page: Option<Settings>,
    hook_available: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Draft {
    revision: Option<Uuid>,
    title: String,
    webhook: bool,
    items: Vec<Item>,
}

async fn read(db: &mut PgConnection, user: &SessionUser) -> AppResult<View> {
    let mut page = sqlx::query_as::<_,Settings>("SELECT id,revision,title,webhook,failures,extract(epoch from sent_at)::bigint AS sent_at FROM service_portals WHERE owner_id=$1")
        .bind(user.id).fetch_optional(&mut *db).await?;
    if let Some(ref mut p) = page {
        p.items = sqlx::query_as(
            "SELECT entry_id,alias FROM service_portal_items WHERE page_id=$1 ORDER BY position",
        )
        .bind(p.id)
        .fetch_all(db)
        .await?;
    }
    Ok(View {
        page,
        hook_available: user.role == Role::Superadmin && hook::config().is_some(),
    })
}

pub async fn settings(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<View>> {
    require_at_least_admin(user.role)?;
    if !state.cfg.services.publishing_enabled() {
        return Ok(Json(View {
            page: None,
            hook_available: false,
        }));
    }
    let mut tx = state.pg.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let view = read(&mut tx, &user).await?;
    tx.commit().await?;
    Ok(Json(view))
}

fn clean(text: &str) -> AppResult<String> {
    let text = text.trim();
    if text.is_empty()
        || text.chars().count() > 50
        || text.chars().any(char::is_control)
        || text.contains("://")
    {
        return Err(AppError::BadRequest(
            "公开名称须为 1 至 50 个字符，请勿填写网址".into(),
        ));
    }
    Ok(text.to_string())
}
async fn audit(db: &mut PgConnection, user: &SessionUser, action: &str) -> AppResult<()> {
    sqlx::query("INSERT INTO audit_log(actor_id,actor_name,action,target,kind) VALUES($1,$2,$3,'status','service')")
      .bind(user.id).bind(&user.username).bind(action).execute(db).await?;
    Ok(())
}
async fn lock(db: &mut PgConnection, user: &SessionUser) -> AppResult<()> {
    let role =
        sqlx::query_scalar::<_, String>("SELECT role FROM users WHERE id=$1 FOR NO KEY UPDATE")
            .bind(user.id)
            .fetch_optional(db)
            .await?;
    if user.role == Role::Guest || role.as_deref() != Some(user.role.as_str()) {
        return Err(AppError::Forbidden("member_required"));
    }
    Ok(())
}

pub async fn publish(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(draft): Json<Draft>,
) -> AppResult<Json<View>> {
    if !state.cfg.services.publishing_enabled() {
        return Err(AppError::Forbidden("public_status_disabled"));
    }
    save(&state.pg, &user, draft, &service_probe::targets(&state.cfg))
        .await
        .map(Json)
}
async fn save(
    pg: &PgPool,
    user: &SessionUser,
    draft: Draft,
    targets: &[service_probe::Target],
) -> AppResult<View> {
    require_at_least_admin(user.role)?;
    if draft.webhook && (user.role != Role::Superadmin || hook::config().is_none()) {
        return Err(AppError::Forbidden("hook_unavailable"));
    }
    let title = clean(&draft.title)?;
    let mut ids = Vec::new();
    let mut aliases = HashSet::new();
    let mut names = Vec::new();
    if !(1..=32).contains(&draft.items.len()) {
        return Err(AppError::BadRequest("请选择 1 至 32 个共享服务".into()));
    }
    for item in draft.items {
        let alias = clean(&item.alias)?;
        if ids.contains(&item.entry_id) || !aliases.insert(alias.to_lowercase()) {
            return Err(AppError::BadRequest("服务和公开名称不能重复".into()));
        }
        ids.push(item.entry_id);
        names.push(alias);
    }
    let mut tx = pg.begin().await?;
    lock(&mut tx, user).await?;
    let allowed: Vec<_> = targets.iter().map(|t| t.id.as_str()).collect();
    let rows=sqlx::query("SELECT id FROM service_entries WHERE id=ANY($1) AND (owner_id=$2 OR $3) AND shared AND public_url<>'' AND public_target=ANY($4) ORDER BY id FOR SHARE")
        .bind(&ids).bind(user.id).bind(user.role==Role::Superadmin).bind(&allowed).fetch_all(&mut *tx).await?;
    if rows.len() != ids.len() {
        return Err(AppError::Forbidden("shared_monitored_services_only"));
    }
    let prev = sqlx::query_scalar::<_, Uuid>(
        "SELECT revision FROM service_portals WHERE owner_id=$1 FOR UPDATE",
    )
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?;
    if prev != draft.revision {
        return Err(AppError::Conflict("状态页已变化，请刷新后重试".into()));
    }
    let page=sqlx::query_scalar::<_,Uuid>(
      "INSERT INTO service_portals(owner_id,title,webhook) VALUES($1,$2,$3)
       ON CONFLICT(owner_id) DO UPDATE SET title=$2,webhook=$3,revision=gen_random_uuid(),due_at=now(),
         failures=0,delivered=NULL,pending=NULL,delivery_id=NULL,sent_at=NULL RETURNING id")
      .bind(user.id).bind(title).bind(draft.webhook).fetch_one(&mut *tx).await?;
    sqlx::query("DELETE FROM service_portal_items WHERE page_id=$1")
        .bind(page)
        .execute(&mut *tx)
        .await?;
    let keys: Vec<_> = targets
        .iter()
        .map(|t| format!("{}:{}", t.id, t.identity))
        .collect();
    sqlx::query("INSERT INTO service_portal_items(page_id,entry_id,alias,position,sample_key)
                 SELECT $1,v.id,v.alias,v.pos::smallint,t.key FROM unnest($2::uuid[],$3::text[]) WITH ORDINALITY AS v(id,alias,pos)
                 JOIN service_entries e ON e.id=v.id JOIN unnest($4::text[],$5::text[]) AS t(id,key) ON t.id=e.public_target")
        .bind(page).bind(ids).bind(names).bind(allowed).bind(keys).execute(&mut *tx).await?;
    audit(&mut tx, user, "portal.publish").await?;
    let view = read(&mut tx, user).await?;
    tx.commit().await?;
    Ok(view)
}
pub async fn revoke(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<StatusCode> {
    remove(&state.pg, &user).await?;
    Ok(StatusCode::NO_CONTENT)
}
async fn remove(pg: &PgPool, user: &SessionUser) -> AppResult<()> {
    require_at_least_admin(user.role)?;
    let mut tx = pg.begin().await?;
    lock(&mut tx, user).await?;
    sqlx::query("DELETE FROM service_portals WHERE owner_id=$1")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    audit(&mut tx, user, "portal.revoke").await?;
    tx.commit().await?;
    Ok(())
}
