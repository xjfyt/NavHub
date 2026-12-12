use super::{conflict, Board, LayoutResponse};
use crate::{
    error::{AppError, AppResult},
    handlers::util,
    models::{FolderItem, Group, Icon, SessionUser, Widget},
};
use serde::{Deserialize, Serialize};
use sqlx::{types::Json, PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

pub(super) async fn lock_groups(
    conn: &mut PgConnection,
    user: &SessionUser,
    groups: &[Uuid],
) -> AppResult<()> {
    // Same advisory lock as groups::reorder_items. Always acquire in UUID order.
    for id in groups {
        sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1::text))")
            .bind(id.to_string())
            .execute(&mut *conn)
            .await?;
    }
    let locked =
        sqlx::query_as::<_, Group>("SELECT * FROM groups WHERE id=ANY($1) ORDER BY id FOR UPDATE")
            .bind(groups)
            .fetch_all(&mut *conn)
            .await?;
    if locked.len() != groups.len() {
        return Err(AppError::NotFound);
    }
    if !locked.iter().all(|g| util::group_writable_by(g, user)) {
        return Err(AppError::Forbidden("group_not_writable"));
    }
    Ok(())
}

async fn load(conn: &mut PgConnection, groups: &[Uuid]) -> AppResult<Board> {
    let icons = sqlx::query_as::<_, Icon>(
        "SELECT * FROM icons WHERE group_id=ANY($1) ORDER BY id FOR UPDATE",
    )
    .bind(groups)
    .fetch_all(&mut *conn)
    .await?;
    let widgets = sqlx::query_as::<_, Widget>(
        "SELECT * FROM widgets WHERE group_id=ANY($1) ORDER BY id FOR UPDATE",
    )
    .bind(groups)
    .fetch_all(&mut *conn)
    .await?;
    let children = sqlx::query_as::<_, FolderItem>(
        "SELECT c.* FROM folder_items c JOIN icons i ON i.id=c.folder_icon_id
         WHERE i.group_id=ANY($1) ORDER BY c.id FOR UPDATE OF c",
    )
    .bind(groups)
    .fetch_all(&mut *conn)
    .await?;
    Ok(Board {
        icons: icons.into_iter().map(|i| (i.id, i)).collect(),
        widgets: widgets.into_iter().map(|w| (w.id, w)).collect(),
        children: children.into_iter().map(|c| (c.id, c)).collect(),
    })
}

// Only layout coordinates change on widgets. Do not write stale notes, to-dos
// or other personal widget data back into the database on undo.
#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
struct Position {
    id: Uuid,
    group_id: Uuid,
    sort_order: i32,
    grid_x: Option<i32>,
    grid_y: Option<i32>,
}

impl From<&Widget> for Position {
    fn from(w: &Widget) -> Self {
        Self {
            id: w.id,
            group_id: w.group_id,
            sort_order: w.sort_order,
            grid_x: w.grid_x,
            grid_y: w.grid_y,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct Patch {
    icons: Vec<Icon>,
    children: Vec<FolderItem>,
    positions: Vec<Position>,
    remove_icons: Vec<Uuid>,
    remove_children: Vec<Uuid>,
}

impl Patch {
    fn between(before: &Board, after: &Board) -> Self {
        Self {
            icons: after
                .icons
                .values()
                .filter(|i| before.icons.get(&i.id) != Some(*i))
                .cloned()
                .collect(),
            children: after
                .children
                .values()
                .filter(|c| before.children.get(&c.id) != Some(*c))
                .cloned()
                .collect(),
            positions: after
                .widgets
                .values()
                .map(Position::from)
                .filter(|p| before.widgets.get(&p.id).map(Position::from).as_ref() != Some(p))
                .collect(),
            remove_icons: before
                .icons
                .keys()
                .filter(|id| !after.icons.contains_key(id))
                .copied()
                .collect(),
            remove_children: before
                .children
                .keys()
                .filter(|id| !after.children.contains_key(id))
                .copied()
                .collect(),
        }
    }

    /// Write the destination before moving children, then remove empty shells.
    /// A conflicting id is updatable only if it was on the locked board.
    async fn write(&self, conn: &mut PgConnection, before: &Board) -> AppResult<()> {
        if !self.icons.is_empty() {
            let ids: Vec<_> = self
                .icons
                .iter()
                .map(|i| i.id)
                .filter(|id| before.icons.contains_key(id))
                .collect();
            let result = sqlx::query(
                "INSERT INTO icons SELECT * FROM jsonb_populate_recordset(NULL::icons, $1)
                 ON CONFLICT (id) DO UPDATE SET
                 group_id=EXCLUDED.group_id, name=EXCLUDED.name, url=EXCLUDED.url,
                 sub=EXCLUDED.sub, title=EXCLUDED.title, cta=EXCLUDED.cta, size=EXCLUDED.size,
                 letter=EXCLUDED.letter, color=EXCLUDED.color, image_url=EXCLUDED.image_url,
                 image_style=EXCLUDED.image_style, image_radius=EXCLUDED.image_radius,
                 is_folder=EXCLUDED.is_folder, iframe_preview=EXCLUDED.iframe_preview,
                 sort_order=EXCLUDED.sort_order, grid_x=EXCLUDED.grid_x, grid_y=EXCLUDED.grid_y,
                 font_size=EXCLUDED.font_size, text_align=EXCLUDED.text_align,
                 created_at=EXCLUDED.created_at, updated_at=EXCLUDED.updated_at
                 WHERE icons.id=ANY($2)",
            )
            .bind(Json(&self.icons))
            .bind(&ids)
            .execute(&mut *conn)
            .await?;
            if result.rows_affected() != self.icons.len() as u64 {
                return Err(conflict());
            }
        }
        if !self.children.is_empty() {
            let ids: Vec<_> = self
                .children
                .iter()
                .map(|i| i.id)
                .filter(|id| before.children.contains_key(id))
                .collect();
            let result = sqlx::query(
                "INSERT INTO folder_items SELECT * FROM jsonb_populate_recordset(NULL::folder_items, $1)
                 ON CONFLICT (id) DO UPDATE SET
                 folder_icon_id=EXCLUDED.folder_icon_id, name=EXCLUDED.name, url=EXCLUDED.url,
                 letter=EXCLUDED.letter, color=EXCLUDED.color, image_url=EXCLUDED.image_url,
                 image_style=EXCLUDED.image_style, image_radius=EXCLUDED.image_radius,
                 sort_order=EXCLUDED.sort_order, sub=EXCLUDED.sub, title=EXCLUDED.title,
                 cta=EXCLUDED.cta, size=EXCLUDED.size, font_size=EXCLUDED.font_size,
                 text_align=EXCLUDED.text_align, iframe_preview=EXCLUDED.iframe_preview,
                 created_at=EXCLUDED.created_at
                 WHERE folder_items.id=ANY($2)",
            ).bind(Json(&self.children)).bind(&ids).execute(&mut *conn).await?;
            if result.rows_affected() != self.children.len() as u64 {
                return Err(conflict());
            }
        }
        if !self.positions.is_empty() {
            let result = sqlx::query(
                "UPDATE widgets w SET group_id=p.group_id, sort_order=p.sort_order, grid_x=p.grid_x, grid_y=p.grid_y
                 FROM jsonb_populate_recordset(NULL::widgets, $1) p WHERE w.id=p.id",
            ).bind(Json(&self.positions)).execute(&mut *conn).await?;
            if result.rows_affected() != self.positions.len() as u64 {
                return Err(conflict());
            }
        }
        if !self.remove_children.is_empty() {
            let result = sqlx::query("DELETE FROM folder_items WHERE id=ANY($1)")
                .bind(&self.remove_children)
                .execute(&mut *conn)
                .await?;
            if result.rows_affected() != self.remove_children.len() as u64 {
                return Err(conflict());
            }
        }
        if !self.remove_icons.is_empty() {
            // Never let ON DELETE CASCADE silently consume a link.
            let result = sqlx::query(
                "DELETE FROM icons i WHERE id=ANY($1)
                 AND NOT EXISTS (SELECT FROM folder_items c WHERE c.folder_icon_id=i.id)",
            )
            .bind(&self.remove_icons)
            .execute(&mut *conn)
            .await?;
            if result.rows_affected() != self.remove_icons.len() as u64 {
                return Err(conflict());
            }
        }
        Ok(())
    }
}

fn fingerprint(board: &Board) -> AppResult<String> {
    // BTreeMaps give deterministic serialization independent of database ordering.
    Ok(util::sha256_hex(&serde_json::to_vec(board)?))
}

pub(super) async fn change(
    pool: &PgPool,
    user: &SessionUser,
    mut groups: Vec<Uuid>,
    operation: &str,
    apply: impl FnOnce(&mut Board) -> AppResult<()>,
) -> AppResult<LayoutResponse> {
    groups.sort_unstable();
    groups.dedup();
    let mut tx = pool.begin().await?;
    lock_groups(&mut tx, user, &groups).await?;
    let before = load(&mut tx, &groups).await?;
    let mut after = before.clone();
    apply(&mut after)?;
    // PostgreSQL timestamps have microsecond precision. Use the same value in
    // the stored row and the optimistic concurrency fingerprint.
    let now = OffsetDateTime::now_utc();
    let now = now
        .replace_microsecond(now.microsecond())
        .expect("valid microsecond");
    for icon in after.icons.values_mut() {
        if before.icons.get(&icon.id) != Some(icon) {
            icon.updated_at = now;
        }
    }
    Patch::between(&before, &after)
        .write(&mut tx, &before)
        .await?;

    let token = Uuid::new_v4();
    sqlx::query("SELECT pg_advisory_xact_lock(4712,hashtext($1::text))")
        .bind(user.id.to_string())
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM layout_undo WHERE actor_id=$1 AND (expires_at<=now() OR undo_id IN
        (SELECT undo_id FROM layout_undo WHERE actor_id=$1 ORDER BY created_at DESC, undo_id OFFSET 9))")
        .bind(user.id).execute(&mut *tx).await?;
    sqlx::query(
        "INSERT INTO layout_undo (actor_id, undo_id, group_ids, inverse, after_hash, expires_at,operation)
         VALUES ($1,$2,$3,$4,$5,clock_timestamp()+interval '30 minutes',$6)",
    )
    .bind(user.id)
    .bind(token)
    .bind(&groups)
    .bind(Json(Patch::between(&after, &before)))
    .bind(fingerprint(&after)?)
    .bind(operation)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(after.response(groups, Some(token)))
}

pub(super) async fn undo(
    pool: &PgPool,
    user: &SessionUser,
    token: Uuid,
) -> AppResult<LayoutResponse> {
    let mut tx = pool.begin().await?;
    let groups: Vec<Uuid> = sqlx::query_scalar(
        "SELECT group_ids FROM layout_undo WHERE actor_id=$1 AND undo_id=$2 AND expires_at>now()",
    )
    .bind(user.id)
    .bind(token)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(conflict)?;
    lock_groups(&mut tx, user, &groups).await?;
    let board = load(&mut tx, &groups).await?;
    // Consume only after taking the same locks as change(). Conflicting edits
    // abort the transaction, including this deletion.
    let (Json(inverse), expected): (Json<Patch>, String) = sqlx::query_as(
        "DELETE FROM layout_undo WHERE actor_id=$1 AND undo_id=$2 AND expires_at>clock_timestamp()
         RETURNING inverse, after_hash",
    )
    .bind(user.id)
    .bind(token)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(conflict)?;
    if fingerprint(&board)? != expected {
        return Err(conflict());
    }
    inverse.write(&mut tx, &board).await?;
    let restored = load(&mut tx, &groups).await?;
    tx.commit().await?;
    Ok(restored.response(groups, None))
}
