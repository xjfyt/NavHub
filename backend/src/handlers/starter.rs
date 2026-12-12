//! Curated desktops. Only the category name crosses the trust boundary.
//! Keep the manifest shared with the browser's built-in brand lookup.
use crate::{
    error::{AppError, AppResult},
    handlers::util,
    models::{Role, SessionUser},
    state::AppState,
};
use axum::{extract::State, http::StatusCode, Extension, Json};
use serde::{Deserialize, Serialize};
use sqlx::{Postgres, Transaction};
use std::{
    collections::HashSet,
    sync::{Arc, LazyLock},
};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
struct Category {
    name: String,
    icon: String,
    search: bool,
    sites: Vec<Site>,
}

#[derive(Deserialize, Serialize)]
struct Site {
    id: String,
    name: String,
    url: String,
}

static CATALOG: LazyLock<Vec<Category>> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../frontend/src/constants/starterGroups.json"
    ))
    .expect("invalid bundled starter groups")
});

/// The brand directory only contains bundled assets. Keep existing upload,
/// favicon, builtin and external image references independent of this list.
pub(super) fn validate_image(value: Option<&str>) -> AppResult<()> {
    let Some(value) = value else { return Ok(()) };
    if !value.trim().starts_with("/brands/") {
        return Ok(());
    }
    let id = value
        .strip_prefix("/brands/")
        .and_then(|v| v.strip_suffix(".svg"));
    if !CATALOG
        .iter()
        .flat_map(|g| &g.sites)
        .any(|s| Some(s.id.as_str()) == id)
    {
        return Err(AppError::BadRequest("unknown bundled icon".into()));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Import {
    name: String,
}

#[derive(Serialize)]
pub struct Imported {
    id: Uuid,
}

pub async fn import(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<Import>,
) -> AppResult<(StatusCode, Json<Imported>)> {
    let template = select(user.role, &body.name)?;
    let mut tx = state.pg.begin().await?;
    let (id, name) = insert(&mut tx, user.id, template).await?;
    tx.commit().await?;
    util::audit(
        &state,
        Some(&user),
        "import_starter",
        Some(name),
        "group",
        None,
    )
    .await;
    Ok((StatusCode::CREATED, Json(Imported { id })))
}

fn select(role: Role, name: &str) -> AppResult<&'static Category> {
    if matches!(role, Role::Guest) {
        return Err(AppError::Forbidden("read_only"));
    }
    CATALOG
        .iter()
        .find(|g| g.name == name)
        .ok_or_else(|| AppError::BadRequest("unknown starter group".into()))
}

fn available_name(template: &str, names: &HashSet<String>) -> String {
    let mut name = template.to_owned();
    let mut n = 2;
    while names.contains(&name) {
        name = format!("{template} ({n})");
        n += 1;
    }
    name
}

async fn insert(
    tx: &mut Transaction<'_, Postgres>,
    user: Uuid,
    template: &Category,
) -> AppResult<(Uuid, String)> {
    // Serialize concurrent imports for this user, including the name and position choice.
    sqlx::query("SELECT id FROM users WHERE id = $1 FOR UPDATE")
        .bind(user)
        .fetch_one(&mut **tx)
        .await?;
    let names: HashSet<String> = sqlx::query_scalar::<_, String>(
        "SELECT name FROM groups WHERE (owner_id = $1 OR owner_id IS NULL) AND starts_with(name, $2)",
    )
    .bind(user)
    .bind(&template.name)
    .fetch_all(&mut **tx)
    .await?
    .into_iter()
    .collect();
    let name = available_name(&template.name, &names);
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO groups (name, icon, owner_id, pushed, sort_order)
         VALUES ($1, $2, $3, FALSE,
             COALESCE((SELECT MAX(sort_order)+1 FROM groups WHERE owner_id = $3), 100))
         RETURNING id",
    )
    .bind(&name)
    .bind(&template.icon)
    .bind(user)
    .fetch_one(&mut **tx)
    .await?;
    sqlx::query(
        "INSERT INTO icons (group_id, name, url, image_url, sort_order)
         SELECT $1, s.value->>'name', s.value->>'url', '/brands/' || (s.value->>'id') || '.svg', s.n - 1
         FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS s(value, n)",
    )
    .bind(id)
    .bind(sqlx::types::Json(&template.sites))
    .execute(&mut **tx)
    .await?;
    if template.search {
        sqlx::query(
            "INSERT INTO widgets (group_id, widget_type, w_span, w_row, sort_order)
            VALUES ($1, 'search', 1, 1, -1)",
        )
        .bind(id)
        .execute(&mut **tx)
        .await?;
    }
    Ok((id, name))
}

#[cfg(test)]
mod tests;
