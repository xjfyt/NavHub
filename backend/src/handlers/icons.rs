use crate::{
    error::{AppError, AppResult},
    handlers::{layout, util},
    models::{
        FolderItemView, Group, Icon, IconCreate, IconReorderRequest, IconUpdate, IconView,
        SessionUser,
    },
    state::AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};
use std::sync::Arc;
use uuid::Uuid;

async fn load_group(state: &Arc<AppState>, id: Uuid) -> AppResult<Group> {
    sqlx::query_as("SELECT * FROM groups WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pg)
        .await?
        .ok_or(AppError::NotFound)
}

pub async fn create(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<IconCreate>,
) -> AppResult<(StatusCode, Json<IconView>)> {
    super::starter::validate_image(body.image_url.as_deref())?;
    let mut tx = state.pg.begin().await?;
    let order = layout::next_order(&mut tx, &user, body.group_id).await?;
    let icon: Icon = sqlx::query_as(
        "INSERT INTO icons (group_id, name, url, sub, title, cta, size, letter, color, image_url, image_style, image_radius, is_folder, iframe_preview, font_size, text_align, sort_order) \
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, \
           $17) RETURNING *"
    )
    .bind(body.group_id)
    .bind(&body.name)
    .bind(body.url.as_deref())
    .bind(body.sub.as_deref())
    .bind(body.title.as_deref())
    .bind(body.cta.as_deref())
    .bind(&body.size)
    .bind(body.letter.as_deref())
    .bind(body.color)
    .bind(body.image_url.as_deref())
    .bind(&body.image_style)
    .bind(&body.image_radius)
    .bind(body.is_folder)
    .bind(body.iframe_preview)
    .bind(&body.font_size)
    .bind(&body.text_align)
    .bind(order)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    util::audit(
        &state,
        Some(&user),
        "create_icon",
        Some(icon.name.clone()),
        "icon",
        None,
    )
    .await;
    Ok((StatusCode::CREATED, Json(icon_view(icon, vec![], false))))
}

pub(super) fn icon_view(icon: Icon, items: Vec<FolderItemView>, read_only: bool) -> IconView {
    IconView {
        id: icon.id,
        group_id: icon.group_id,
        name: icon.name,
        url: icon.url,
        sub: icon.sub,
        title: icon.title,
        cta: icon.cta,
        size: icon.size,
        letter: icon.letter,
        color: icon.color,
        image_url: icon.image_url,
        image_style: icon.image_style,
        image_radius: icon.image_radius,
        is_folder: icon.is_folder,
        iframe_preview: icon.iframe_preview,
        sort_order: icon.sort_order,
        grid_x: icon.grid_x,
        grid_y: icon.grid_y,
        font_size: icon.font_size,
        text_align: icon.text_align,
        folder_items: items,
        read_only,
    }
}

pub async fn update(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Json(body): Json<IconUpdate>,
) -> AppResult<Json<IconView>> {
    super::starter::validate_image(body.image_url.as_ref().and_then(|v| v.as_deref()))?;
    let existing: Icon = sqlx::query_as("SELECT * FROM icons WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pg)
        .await?
        .ok_or(AppError::NotFound)?;
    let g = load_group(&state, existing.group_id).await?;
    if !util::group_writable_by(&g, &user) {
        return Err(AppError::Forbidden("not_owner"));
    }
    // If changing group, also verify destination writable
    if let Some(new_gid) = body.group_id {
        if new_gid != existing.group_id {
            let g2 = load_group(&state, new_gid).await?;
            if !util::group_writable_by(&g2, &user) {
                return Err(AppError::Forbidden("target_not_writable"));
            }
        }
    }
    let updated: Icon = sqlx::query_as(
        "UPDATE icons SET \
           name = COALESCE($1, name), \
           url = CASE WHEN $18 THEN $2 ELSE url END, \
           sub = CASE WHEN $19 THEN $3 ELSE sub END, \
           title = CASE WHEN $20 THEN $4 ELSE title END, \
           cta = CASE WHEN $21 THEN $5 ELSE cta END, \
           size = COALESCE($6, size), \
           letter = CASE WHEN $22 THEN $7 ELSE letter END, \
           color = COALESCE($8, color), \
           image_url = CASE WHEN $23 THEN $9 ELSE image_url END, \
           image_style = COALESCE($10, image_style), \
           image_radius = COALESCE($11, image_radius), \
           iframe_preview = COALESCE($12, iframe_preview), \
           group_id = COALESCE($13, group_id), \
           font_size = COALESCE($14, font_size), \
           text_align = COALESCE($15, text_align), \
           updated_at = now() \
         WHERE id = $16 AND group_id = $17 RETURNING *",
    )
    .bind(body.name.as_deref())
    .bind(body.url.as_ref().and_then(|v| v.as_deref()))
    .bind(body.sub.as_ref().and_then(|v| v.as_deref()))
    .bind(body.title.as_ref().and_then(|v| v.as_deref()))
    .bind(body.cta.as_ref().and_then(|v| v.as_deref()))
    .bind(body.size.as_deref())
    .bind(body.letter.as_ref().and_then(|v| v.as_deref()))
    .bind(body.color)
    .bind(body.image_url.as_ref().and_then(|v| v.as_deref()))
    .bind(body.image_style.as_deref())
    .bind(body.image_radius.as_deref())
    .bind(body.iframe_preview)
    .bind(body.group_id)
    .bind(body.font_size.as_deref())
    .bind(body.text_align.as_deref())
    .bind(id)
    .bind(existing.group_id)
    .bind(body.url.is_some())
    .bind(body.sub.is_some())
    .bind(body.title.is_some())
    .bind(body.cta.is_some())
    .bind(body.letter.is_some())
    .bind(body.image_url.is_some())
    .fetch_optional(&state.pg)
    .await?
    .ok_or(AppError::NotFound)?;
    util::audit(
        &state,
        Some(&user),
        "update_icon",
        Some(updated.name.clone()),
        "icon",
        None,
    )
    .await;

    let view = load_icon_view(state.clone(), &updated).await?;
    Ok(Json(view))
}

pub async fn load_icon_view(state: Arc<AppState>, icon: &Icon) -> AppResult<IconView> {
    let items = if icon.is_folder {
        sqlx::query_as::<_, crate::models::FolderItem>(
            "SELECT * FROM folder_items WHERE folder_icon_id = $1 ORDER BY sort_order ASC, id ASC",
        )
        .bind(icon.id)
        .fetch_all(&state.pg)
        .await?
        .into_iter()
        .map(|i| i.into())
        .collect()
    } else {
        vec![]
    };

    Ok(icon_view(icon.clone(), items, false))
}

pub async fn delete(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    let existing: Icon = sqlx::query_as("SELECT * FROM icons WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pg)
        .await?
        .ok_or(AppError::NotFound)?;
    let g = load_group(&state, existing.group_id).await?;
    if !util::group_writable_by(&g, &user) {
        return Err(AppError::Forbidden("not_owner"));
    }
    let deleted = sqlx::query("DELETE FROM icons WHERE id = $1 AND group_id = $2")
        .bind(id)
        .bind(existing.group_id)
        .execute(&state.pg)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    util::audit(
        &state,
        Some(&user),
        "delete_icon",
        Some(existing.name),
        "icon",
        None,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn reorder(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<IconReorderRequest>,
) -> AppResult<StatusCode> {
    layout::reorder_icons(&state, &user, body.group_id, &body.order).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, serde::Deserialize)]
pub struct FolderItemReorderRequest {
    pub order: Vec<Uuid>,
}

pub async fn reorder_folder_items(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(folder_id): Path<Uuid>,
    Json(body): Json<FolderItemReorderRequest>,
) -> AppResult<StatusCode> {
    layout::reorder_children(&state, &user, folder_id, &body.order).await?;
    Ok(StatusCode::NO_CONTENT)
}
