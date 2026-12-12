use super::sources::delete_wallpaper_objects;
use super::types::{AdminWallpaperListResponse, ListWallpapersQuery, UpdateWallpaperReq};
use crate::{
    auth::require_at_least_admin,
    error::{AppError, AppResult},
    models::{wallpaper::RemoteWallpaper, SessionUser},
    state::AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Extension, Json,
};
use std::sync::Arc;
use uuid::Uuid;

pub async fn list_wallpapers(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Query(q): Query<ListWallpapersQuery>,
) -> AppResult<Json<AdminWallpaperListResponse>> {
    require_at_least_admin(user.role)?;
    // API-5: 收紧分页参数,避免 limit=0/超大或负 offset。
    let (limit, offset) =
        crate::handlers::util::clamp_page(q.limit.unwrap_or(50), q.offset.unwrap_or(0));

    let search = q.search.as_deref().map(str::trim).filter(|v| !v.is_empty());
    let media = q.media_type.as_deref().filter(|v| !v.is_empty());
    if !matches!(media, None | Some("image" | "video")) {
        return Err(AppError::BadRequest("invalid mediaType".into()));
    }
    // Both statements use the same predicate. Search treats % and _ as text.
    macro_rules! filtered {
        () => {
            "FROM remote_wallpapers
        WHERE ($1::uuid IS NULL OR source_id = $1)
          AND ($2::text IS NULL OR media_type = $2)
          AND ($3::text IS NULL OR strpos(lower(title), lower($3)) > 0
                                  OR strpos(lower(author), lower($3)) > 0)"
        };
    }
    let total = sqlx::query_scalar::<_, i64>(concat!("SELECT COUNT(*) ", filtered!()))
        .bind(q.source_id)
        .bind(media)
        .bind(search)
        .fetch_one(&state.pg)
        .await?;
    let items = sqlx::query_as::<_, RemoteWallpaper>(concat!(
        "SELECT * ",
        filtered!(),
        " ORDER BY fetched_at DESC, id DESC LIMIT $4 OFFSET $5"
    ))
    .bind(q.source_id)
    .bind(media)
    .bind(search)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.pg)
    .await?;
    Ok(Json(AdminWallpaperListResponse { items, total }))
}

pub async fn update_wallpaper(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateWallpaperReq>,
) -> AppResult<Json<RemoteWallpaper>> {
    require_at_least_admin(user.role)?;
    let title = req
        .title
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());
    let row = sqlx::query_as::<_, RemoteWallpaper>(
        "UPDATE remote_wallpapers SET title = COALESCE($2, title) WHERE id = $1 RETURNING *",
    )
    .bind(id)
    .bind(title)
    .fetch_optional(&state.pg)
    .await?
    .ok_or(AppError::NotFound)?;
    Ok(Json(row))
}

pub async fn delete_wallpaper(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    require_at_least_admin(user.role)?;
    // API-3: 删除壁纸后,被影响来源的 total_fetched 必须随之回算,否则计数只增不减。
    // 用 RETURNING source_id 拿到归属来源,再按 COUNT 重算(最稳妥,避免计数漂移)。
    // DATA-7: 同时 RETURNING storage_key / thumbnail_key,删行后清理对应 S3 blob,
    // 否则视频/缩略图对象会永远滞留在桶里。
    let deleted: Option<(Option<Uuid>, Option<String>, Option<String>)> = sqlx::query_as(
        "DELETE FROM remote_wallpapers WHERE id = $1 RETURNING source_id, storage_key, thumbnail_key",
    )
    .bind(id)
    .fetch_optional(&state.pg)
    .await?;
    let source_id = deleted.as_ref().and_then(|(sid, _, _)| *sid);
    if let Some((_, sk, tk)) = &deleted {
        delete_wallpaper_objects(&state.storage, sk.as_deref(), tk.as_deref()).await;
    }
    if let Some(sid) = source_id {
        sqlx::query(
            "UPDATE wallpaper_sources
                SET total_fetched = (SELECT COUNT(*)::int FROM remote_wallpapers WHERE source_id = $1),
                    updated_at = now()
              WHERE id = $1",
        )
        .bind(sid)
        .execute(&state.pg)
        .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
