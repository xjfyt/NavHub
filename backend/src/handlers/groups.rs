use crate::{
    error::{AppError, AppResult},
    handlers::util,
    models::{Group, GroupCreate, GroupUpdate, GroupView, ReorderRequest, SessionUser},
    state::AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Extension, Json,
};

use std::sync::Arc;
use uuid::Uuid;

pub async fn create(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<GroupCreate>,
) -> AppResult<(StatusCode, Json<GroupView>)> {
    if matches!(user.role, crate::models::Role::Guest) {
        return Err(AppError::Forbidden("read_only"));
    }
    // Owner defaults to current user; admin can create public by passing owner=null (future extension)
    let g: Group = sqlx::query_as(
        "INSERT INTO groups (name, icon, owner_id, pushed, sort_order) \
         VALUES ($1, $2, $3, FALSE, \
           COALESCE((SELECT MAX(sort_order)+1 FROM groups WHERE owner_id = $3), 100)) \
         RETURNING *",
    )
    .bind(&body.name)
    .bind(&body.icon)
    .bind(user.id)
    .fetch_one(&state.pg)
    .await?;
    util::audit(
        &state,
        Some(&user),
        "create_group",
        Some(g.name.clone()),
        "group",
        None,
    )
    .await;
    let gv = GroupView {
        read_only: false,
        id: g.id,
        name: g.name,
        icon: g.icon,
        owner_id: g.owner_id,
        owner_name: Some(user.username.clone()),
        pushed: g.pushed,
        push_target_type: g.push_target_type,
        push_target_role: g.push_target_role,
        push_target_user_id: g.push_target_user_id,
        push_allow_edit: g.push_allow_edit,
        sort_order: g.sort_order,
    };
    Ok((StatusCode::CREATED, Json(gv)))
}

pub async fn update(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Json(body): Json<GroupUpdate>,
) -> AppResult<Json<GroupView>> {
    let existing: Group = sqlx::query_as("SELECT * FROM groups WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pg)
        .await?
        .ok_or(AppError::NotFound)?;
    if !util::group_writable_by(&existing, &user) {
        return Err(AppError::Forbidden("not_owner"));
    }
    let g: Group = sqlx::query_as(
        "UPDATE groups SET name = COALESCE($1, name), icon = COALESCE($2, icon), updated_at = now() \
         WHERE id = $3 RETURNING *",
    )
    .bind(body.name.as_deref())
    .bind(body.icon.as_deref())
    .bind(id)
    .fetch_one(&state.pg)
    .await?;
    util::audit(
        &state,
        Some(&user),
        "update_group",
        Some(g.name.clone()),
        "group",
        None,
    )
    .await;
    let owner_name: Option<String> = if let Some(oid) = g.owner_id {
        sqlx::query_scalar("SELECT COALESCE(display_name, username) FROM users WHERE id = $1")
            .bind(oid)
            .fetch_optional(&state.pg)
            .await
            .unwrap_or(None)
    } else {
        None
    };
    let gv = GroupView {
        read_only: false,
        id: g.id,
        name: g.name,
        icon: g.icon,
        owner_id: g.owner_id,
        owner_name,
        pushed: g.pushed,
        push_target_type: g.push_target_type,
        push_target_role: g.push_target_role,
        push_target_user_id: g.push_target_user_id,
        push_allow_edit: g.push_allow_edit,
        sort_order: g.sort_order,
    };
    Ok(Json(gv))
}

pub async fn delete(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    let existing: Group = sqlx::query_as("SELECT * FROM groups WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pg)
        .await?
        .ok_or(AppError::NotFound)?;
    if !util::group_writable_by(&existing, &user) {
        return Err(AppError::Forbidden("not_owner"));
    }
    sqlx::query("DELETE FROM groups WHERE id = $1")
        .bind(id)
        .execute(&state.pg)
        .await?;

    // DATA-6: 删除分组后,user_preferences 里残留对该分组 UUID 的引用会变成幽灵引用
    // (sidebar_order 数组里的死 UUID、pushed_group_wallpapers JSONB 对象里的死键)。
    // 这些不随 groups 行 CASCADE 清理(它们是 JSONB/数组里的值,不是外键)。这里用单条
    // 原子 SQL 跨所有受影响行剔除:数组用 array_remove,JSONB 对象用 `- text` 删键。
    // 纯 SQL 完成、无读改写竞态,故无 Rust 单测;仅更新确有该引用的行(WHERE 收窄)。
    let gid_text = id.to_string();
    if let Err(e) = sqlx::query(
        "UPDATE user_preferences \
            SET sidebar_order = array_remove(sidebar_order, $1), \
                pushed_group_wallpapers = pushed_group_wallpapers - $2, \
                updated_at = now() \
          WHERE $1 = ANY(sidebar_order) \
             OR jsonb_exists(pushed_group_wallpapers, $2)",
    )
    .bind(id)
    .bind(&gid_text)
    .execute(&state.pg)
    .await
    {
        // 偏好清理失败不应回滚分组删除(分组已删是更重要的结果);仅告警,残留的死
        // UUID 在前端渲染时本就会被忽略(找不到对应分组),不影响功能正确性。
        tracing::warn!("failed to scrub deleted group {id} from user_preferences: {e}");
    }

    util::audit(
        &state,
        Some(&user),
        "delete_group",
        Some(existing.name),
        "group",
        None,
    )
    .await;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn reorder(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<ReorderRequest>,
) -> AppResult<StatusCode> {
    if user.role.at_least_admin() {
        // Admin reorders the global sort_order
        let mut tx = state.pg.begin().await?;
        for (i, gid) in body.order.iter().enumerate() {
            sqlx::query("UPDATE groups SET sort_order = $1 WHERE id = $2")
                .bind(i as i32)
                .bind(gid)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
    } else {
        // Normal user: persist per-user sidebar order
        sqlx::query(
            "INSERT INTO user_preferences (user_id, sidebar_order, updated_at) \
             VALUES ($1, $2, now()) \
             ON CONFLICT (user_id) DO UPDATE SET sidebar_order = $2, updated_at = now()",
        )
        .bind(user.id)
        .bind(&body.order)
        .execute(&state.pg)
        .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn reorder_items(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Json(body): Json<crate::models::GroupItemsReorderRequest>,
) -> AppResult<StatusCode> {
    super::layout::reorder_grid(&state, &user, id, body).await?;
    Ok(StatusCode::NO_CONTENT)
}
