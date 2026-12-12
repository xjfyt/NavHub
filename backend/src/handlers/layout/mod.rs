//! An entire drag, including folder collapse and both groups' mixed ordering,
//! is committed in one transaction. The client describes intent, never rows to write.
mod board;
mod store;
#[cfg(test)]
mod tests;

use crate::{
    error::{AppError, AppResult},
    handlers::util,
    models::{IconUpdate, IconView, SessionUser, WidgetView},
    state::AppState,
};
use axum::{
    extract::{Path, State},
    Extension, Json,
};
use board::Board;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum Kind {
    Icon,
    Widget,
    FolderItem,
    Dissolve,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DropRequest {
    kind: Kind,
    id: Uuid,
    source_group_id: Uuid,
    source_folder_id: Option<Uuid>,
    target_group_id: Uuid,
    target_id: Option<Uuid>,
    // Zero-based, after removing the source. None appends.
    index: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoRequest {
    undo_id: Uuid,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutResponse {
    group_ids: Vec<Uuid>,
    icons: Vec<IconView>,
    widgets: Vec<WidgetView>,
    undo_id: Option<Uuid>,
}

fn conflict() -> AppError {
    AppError::Conflict("layout_changed".into())
}

pub async fn drop_item(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(req): Json<DropRequest>,
) -> AppResult<Json<LayoutResponse>> {
    save_drop(&state, &user, req, true).await.map(Json)
}

async fn save_drop(
    state: &Arc<AppState>,
    user: &SessionUser,
    req: DropRequest,
    collapse: bool,
) -> AppResult<LayoutResponse> {
    let groups = vec![req.source_group_id, req.target_group_id];
    let result = store::change(&state.pg, user, groups, "drop", |board| {
        board.apply(req, collapse)
    })
    .await?;
    util::audit(
        state,
        Some(user),
        "layout_drop",
        Some(req.id.to_string()),
        "layout",
        None,
    )
    .await;
    Ok(result)
}

pub async fn undo(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(req): Json<UndoRequest>,
) -> AppResult<Json<LayoutResponse>> {
    let result = store::undo(&state.pg, &user, req.undo_id).await?;
    util::audit(&state, Some(&user), "layout_undo", None, "layout", None).await;
    Ok(Json(result))
}

pub async fn update_item(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path((folder, id)): Path<(Uuid, Uuid)>,
    Json(body): Json<IconUpdate>,
) -> AppResult<Json<LayoutResponse>> {
    let group = group_of(&state, folder).await?;
    let result = store::change(&state.pg, &user, vec![group], "edit", |board| {
        board.edit_child(group, folder, id, body)
    })
    .await?;
    util::audit(
        &state,
        Some(&user),
        "update_folder_item",
        Some(id.to_string()),
        "icon",
        None,
    )
    .await;
    Ok(Json(result))
}

pub async fn delete_item(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path((folder, id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<LayoutResponse>> {
    let group = group_of(&state, folder).await?;
    let result = store::change(&state.pg, &user, vec![group], "delete", |board| {
        board.take_child(group, folder, id, true)?;
        Ok(())
    })
    .await?;
    util::audit(
        &state,
        Some(&user),
        "delete_folder_item",
        Some(id.to_string()),
        "icon",
        None,
    )
    .await;
    Ok(Json(result))
}

// Legacy clients only supply an icon id. Group membership is revalidated on the
// locked board before applying the action, even if it changed since this lookup.
async fn group_of(state: &AppState, id: Uuid) -> AppResult<Uuid> {
    sqlx::query_scalar("SELECT group_id FROM icons WHERE id=$1")
        .bind(id)
        .fetch_optional(&state.pg)
        .await?
        .ok_or(AppError::NotFound)
}

pub async fn merge_into(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path((source, target)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<IconView>> {
    let req = DropRequest {
        kind: Kind::Icon,
        id: source,
        source_group_id: group_of(&state, source).await?,
        source_folder_id: None,
        target_group_id: group_of(&state, target).await?,
        target_id: Some(target),
        index: None,
    };
    let result = save_drop(&state, &user, req, true).await?;
    result
        .icons
        .into_iter()
        .find(|i| i.id == target)
        .map(Json)
        .ok_or_else(conflict)
}

pub async fn extract_item(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path((folder, id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<Vec<IconView>>> {
    let group = group_of(&state, folder).await?;
    let req = DropRequest {
        kind: Kind::FolderItem,
        id,
        source_group_id: group,
        source_folder_id: Some(folder),
        target_group_id: group,
        target_id: None,
        index: None,
    };
    // The old response requires the original folder, even if now empty.
    let mut result = save_drop(&state, &user, req, false).await?;
    result
        .icons
        .retain(|icon| icon.id == id || icon.id == folder);
    result.icons.sort_by_key(|icon| icon.id != folder);
    Ok(Json(result.icons))
}

pub(super) async fn reorder_children(
    state: &AppState,
    user: &SessionUser,
    folder: Uuid,
    order: &[Uuid],
) -> AppResult<()> {
    let group = group_of(state, folder).await?;
    store::change(&state.pg, user, vec![group], "folder-order", |board| {
        board.reorder_children(group, folder, order)
    })
    .await?;
    Ok(())
}

// New icons and widgets share the same sequence. Hold the group lock until
// INSERT commits, including when two tabs add an item at the same time.
pub(super) async fn next_order(
    conn: &mut sqlx::PgConnection,
    user: &SessionUser,
    group: Uuid,
) -> AppResult<i32> {
    store::lock_groups(conn, user, &[group]).await?;
    let next = sqlx::query_scalar(
        "SELECT COALESCE(GREATEST(
             (SELECT MAX(sort_order) FROM icons WHERE group_id=$1),
             (SELECT MAX(sort_order) FROM widgets WHERE group_id=$1 AND widget_type <> 'search')
         )+1, 0)",
    )
    .bind(group)
    .fetch_one(conn)
    .await?;
    Ok(next)
}

pub(super) async fn reorder_icons(
    state: &AppState,
    user: &SessionUser,
    group: Uuid,
    order: &[Uuid],
) -> AppResult<()> {
    store::change(&state.pg, user, vec![group], "order", |board| {
        board.reorder_icons(group, order)
    })
    .await?;
    Ok(())
}

pub(super) async fn reorder_grid(
    state: &AppState,
    user: &SessionUser,
    group: Uuid,
    body: crate::models::GroupItemsReorderRequest,
) -> AppResult<()> {
    store::change(&state.pg, user, vec![group], "order", |board| {
        board.reorder_grid(group, body)
    })
    .await?;
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchRequest {
    ids: Vec<Uuid>,
    source_group_id: Uuid,
    target_group_id: Uuid,
    merge: bool,
}

pub async fn batch(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(req): Json<BatchRequest>,
) -> AppResult<Json<LayoutResponse>> {
    let groups = vec![req.source_group_id, req.target_group_id];
    let op = if req.merge { "merge" } else { "move" };
    let result = store::change(&state.pg, &user, groups, op, |board| board.batch(req)).await?;
    util::audit(&state, Some(&user), "layout_batch", None, "layout", None).await;
    Ok(Json(result))
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    undo_id: Uuid,
    group_ids: Vec<Uuid>,
    operation: String,
    #[serde(with = "time::serde::rfc3339")]
    created_at: time::OffsetDateTime,
}

pub async fn history(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Vec<HistoryEntry>>> {
    Ok(Json(sqlx::query_as("SELECT undo_id, group_ids, operation, created_at FROM layout_undo WHERE actor_id=$1 AND expires_at>now() ORDER BY created_at DESC, undo_id LIMIT 10")
        .bind(user.id).fetch_all(&state.pg).await?))
}
