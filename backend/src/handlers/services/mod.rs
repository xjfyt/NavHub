//! Authenticated, independent of desktop layout. Browser URLs and administrator-
//! selected probe IDs deliberately have separate validation and storage paths.
pub mod alerts;
mod samples;
mod scheduler;
pub mod spaces;
#[cfg(test)]
mod tests;

pub use samples::history;
use samples::{render, Sample};
pub(crate) use scheduler::{poll, prune};

use crate::{
    error::{AppError, AppResult},
    models::{Role, SessionUser},
    service_probe::{self, Target},
    state::AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use std::sync::Arc;
use time::OffsetDateTime;
use uuid::Uuid;

#[derive(Deserialize, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Draft {
    name: String,
    description: String,
    category: String,
    public_url: String,
    local_url: String,
    shared: bool,
    share_local: bool,
    maintenance: bool,
    public_target: String,
    local_target: String,
}

#[derive(sqlx::FromRow)]
struct Entry {
    id: Uuid,
    owner_id: Uuid,
    #[sqlx(flatten)]
    draft: Draft,
    public_since: OffsetDateTime,
    local_since: OffsetDateTime,
    resumed_at: OffsetDateTime,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Service {
    id: Uuid,
    can_edit: bool,
    #[serde(flatten)]
    draft: Draft,
    external: Option<Sample>,
    internal: Option<Sample>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Directory {
    items: Vec<Service>,
    spaces: Vec<spaces::Space>,
    targets: Vec<Target>,
    local_hosts: Vec<String>,
}

// Include the probe URL/kind fingerprint so an operator reusing a target ID
// cannot accidentally attribute previous observations to a new endpoint.
fn sample_key(target: &Target) -> String {
    format!("{}:{}", target.id, target.identity)
}

fn member(user: &SessionUser) -> AppResult<()> {
    if user.role == Role::Guest {
        return Err(AppError::Forbidden("member_required"));
    }
    Ok(())
}

fn browser_url(value: &mut String) -> AppResult<()> {
    if value.is_empty() {
        return Ok(());
    }
    let invalid = || AppError::BadRequest("请输入有效的 HTTP(S) 地址，不能包含账号密码".into());
    if value.chars().count() > 2048 || value.contains(char::is_control) || value.contains('\\') {
        return Err(invalid());
    }
    let input = value.trim();
    if input.contains(char::is_whitespace) {
        return Err(invalid());
    }
    let url = url::Url::parse(input).map_err(|_| invalid())?;
    if !matches!(url.scheme(), "http" | "https")
        || !input
            .to_ascii_lowercase()
            .starts_with(&format!("{}://", url.scheme()))
        || !url.has_host()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid());
    }
    *value = input.to_owned();
    Ok(())
}

impl Draft {
    fn bindings(&self) -> [&str; 2] {
        [&self.public_target, &self.local_target]
    }

    fn privileged(&self) -> bool {
        self.shared || self.share_local || self.bindings().iter().any(|s| !s.is_empty())
    }

    fn validate(&mut self, user: &SessionUser, targets: &[Target]) -> AppResult<()> {
        member(user)?;
        if self.privileged() && !user.role.at_least_admin() {
            return Err(AppError::Forbidden("admin_required"));
        }
        for (field, limit) in [
            (&mut self.name, 80),
            (&mut self.category, 40),
            (&mut self.description, 300),
        ] {
            *field = field.trim().to_owned();
            if field.chars().count() > limit || field.contains('\0') {
                return Err(AppError::BadRequest("服务信息过长或格式错误".into()));
            }
        }
        if self.name.is_empty() {
            return Err(AppError::BadRequest("请填写服务名称".into()));
        }
        browser_url(&mut self.public_url)?;
        browser_url(&mut self.local_url)?;
        if self.public_url.is_empty() && self.local_url.is_empty() {
            return Err(AppError::BadRequest("请填写至少一个入口".into()));
        }
        if (self.share_local && (!self.shared || self.local_url.is_empty()))
            || (self.shared && self.public_url.is_empty() && !self.share_local)
        {
            return Err(AppError::BadRequest("请确认共享入口".into()));
        }
        for (url, id) in [
            (&self.public_url, &self.public_target),
            (&self.local_url, &self.local_target),
        ] {
            if !id.is_empty() && (url.is_empty() || !targets.iter().any(|t| t.id == *id)) {
                return Err(AppError::BadRequest("监控目标或对应入口无效".into()));
            }
        }
        Ok(())
    }
}

impl Entry {
    fn can_edit(&self, user: &SessionUser) -> bool {
        // Check *stored* privileges as well as the proposed draft. A demoted
        // owner must not modify a published service by submitting a private one.
        user.role != Role::Guest
            && ((self.owner_id == user.id
                && (!self.draft.privileged() || user.role.at_least_admin()))
                || (self.draft.shared && user.role == Role::Superadmin))
    }

    async fn managed(db: &mut PgConnection, user: &SessionUser, id: Uuid) -> AppResult<Self> {
        member(user)?;
        let entry = sqlx::query_as::<_, Self>(
            "SELECT * FROM service_entries WHERE id=$1 AND (owner_id=$2 OR shared) FOR UPDATE",
        )
        .bind(id)
        .bind(user.id)
        .fetch_optional(db)
        .await?
        .ok_or(AppError::NotFound)?;
        if !entry.can_edit(user) {
            return Err(AppError::Forbidden("service_read_only"));
        }
        Ok(entry)
    }
}

pub async fn list(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Directory>> {
    member(&user)?;
    // Sharing may be withdrawn while the directory is open. Read the
    // permission flags and the latest samples from the same snapshot.
    let mut tx = state.pg.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let entries = sqlx::query_as::<_, Entry>(
        "SELECT * FROM service_entries WHERE owner_id=$1 OR shared ORDER BY created_at,id",
    )
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;
    let targets = service_probe::targets(&state.cfg);
    let items = render(&mut tx, entries, &user, &targets).await?;
    let spaces = spaces::visible(&mut tx, user.id).await?;
    tx.commit().await?;
    Ok(Json(Directory {
        spaces,
        items,
        targets: if user.role.at_least_admin() {
            targets
        } else {
            vec![]
        },
        local_hosts: service_probe::local_hosts(&state.cfg),
    }))
}

pub async fn create(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(draft): Json<Draft>,
) -> AppResult<Json<Service>> {
    save(
        &state.pg,
        &user,
        None,
        draft,
        &service_probe::targets(&state.cfg),
    )
    .await
}

pub async fn update(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Json(draft): Json<Draft>,
) -> AppResult<Json<Service>> {
    save(
        &state.pg,
        &user,
        Some(id),
        draft,
        &service_probe::targets(&state.cfg),
    )
    .await
}

// Audit and the corresponding change commit atomically. URLs, names, target
// IDs and probe payloads never enter the administrator-wide log.
async fn audit(db: &mut PgConnection, user: &SessionUser, id: Uuid, action: &str) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO audit_log(actor_id,actor_name,action,target,kind) VALUES($1,$2,$3,$4,'service')",
    ).bind(user.id).bind(&user.username).bind(action).bind(id.to_string()).execute(db).await?;
    Ok(())
}

async fn save(
    pool: &PgPool,
    user: &SessionUser,
    id: Option<Uuid>,
    mut draft: Draft,
    targets: &[Target],
) -> AppResult<Json<Service>> {
    draft.validate(user, targets)?;
    let mut tx = pool.begin().await?;
    let old = match id {
        Some(id) => Some(Entry::managed(&mut tx, user, id).await?),
        None => None,
    };
    let paused = old.as_ref().is_some_and(|e| e.draft.maintenance);
    let query = if let Some(id) = id {
        sqlx::query_as::<_, Entry>(
            "UPDATE service_entries SET name=$2,description=$3,category=$4,public_url=$5,local_url=$6,
               shared=$7,share_local=$8,maintenance=$9,public_target=$10,local_target=$11,
               public_since=CASE WHEN public_target<>$10 THEN clock_timestamp() ELSE public_since END,
               local_since=CASE WHEN local_target<>$11 THEN clock_timestamp() ELSE local_since END,
               resumed_at=CASE WHEN maintenance AND NOT $9 THEN clock_timestamp() ELSE resumed_at END
             WHERE id=$1 RETURNING *",
        ).bind(id)
    } else {
        sqlx::query_as::<_, Entry>(
            "INSERT INTO service_entries(owner_id,name,description,category,public_url,local_url,
                shared,share_local,maintenance,public_target,local_target)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",
        )
        .bind(user.id)
    };
    let entry = query
        .bind(&draft.name)
        .bind(&draft.description)
        .bind(&draft.category)
        .bind(&draft.public_url)
        .bind(&draft.local_url)
        .bind(draft.shared)
        .bind(draft.share_local)
        .bind(draft.maintenance)
        .bind(&draft.public_target)
        .bind(&draft.local_target)
        .fetch_one(&mut *tx)
        .await?;
    if paused != draft.maintenance {
        if draft.maintenance && draft.bindings().iter().any(|id| !id.is_empty()) {
            sqlx::query("INSERT INTO service_pauses(service_id) VALUES($1)")
                .bind(entry.id)
                .execute(&mut *tx)
                .await?;
        } else if !draft.maintenance {
            sqlx::query("UPDATE service_pauses SET resumed_at=$2 WHERE service_id=$1 AND resumed_at IS NULL")
                .bind(entry.id).bind(entry.resumed_at).execute(&mut *tx).await?;
        }
    }
    if !draft.maintenance
        && (paused
            || old
                .as_ref()
                .is_none_or(|o| o.draft.bindings() != draft.bindings()))
    {
        scheduler::enqueue(&mut tx, &draft, targets, false).await?;
    }
    audit(
        &mut tx,
        user,
        entry.id,
        if id.is_some() {
            "service.update"
        } else {
            "service.create"
        },
    )
    .await?;
    let mut result = render(&mut tx, vec![entry], user, targets).await?;
    tx.commit().await?;
    Ok(Json(result.remove(0)))
}

pub async fn delete(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    let mut tx = state.pg.begin().await?;
    Entry::managed(&mut tx, &user, id).await?;
    sqlx::query("DELETE FROM service_entries WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    audit(&mut tx, &user, id, "service.delete").await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn check(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    let mut tx = state.pg.begin().await?;
    let entry = Entry::managed(&mut tx, &user, id).await?;
    scheduler::enqueue(
        &mut tx,
        &entry.draft,
        &service_probe::targets(&state.cfg),
        true,
    )
    .await?;
    audit(&mut tx, &user, id, "service.check").await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
