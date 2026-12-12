//! Space membership is an extra filter, never a source of service permissions.
use super::*;
use axum::extract::Query;
use std::collections::HashSet;

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Space {
    id: Uuid,
    name: String,
    revision: i32,
    can_edit: bool,
    owner: String,
    readers: Vec<String>,
    service_ids: Vec<Uuid>,
}

pub(super) async fn visible(db: &mut PgConnection, uid: Uuid) -> AppResult<Vec<Space>> {
    Ok(sqlx::query_as::<_,Space>(
        "SELECT s.id,s.name,s.revision,s.owner_id=$1 AS can_edit,u.username AS owner,
         ARRAY(SELECT x.username FROM service_space_readers r JOIN users x ON x.id=r.user_id
                WHERE r.space_id=s.id AND s.owner_id=$1 ORDER BY x.username) AS readers,
         ARRAY(SELECT e.id FROM service_space_items i JOIN service_entries e ON e.id=i.service_id
                WHERE i.space_id=s.id AND (e.owner_id=$1 OR e.shared) ORDER BY i.position) AS service_ids
         FROM service_spaces s JOIN users u ON u.id=s.owner_id
         WHERE s.owner_id=$1 OR (u.role IN ('admin','superadmin') AND EXISTS (
           SELECT FROM service_space_readers r WHERE r.space_id=s.id AND r.user_id=$1))
         ORDER BY (s.owner_id=$1) DESC,s.created_at,s.id")
         .bind(uid).fetch_all(db).await?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpaceDraft {
    name: String,
    service_ids: Vec<Uuid>,
    readers: Vec<String>,
    revision: i32,
    #[serde(default)]
    restore: Vec<Portable>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Portable {
    name: String,
    category: String,
    description: String,
    public_url: String,
    local_url: String,
}

impl Portable {
    fn private(self, user: &SessionUser) -> AppResult<Draft> {
        let mut d = Draft {
            name: self.name,
            description: self.description,
            category: self.category,
            public_url: self.public_url,
            local_url: self.local_url,
            shared: false,
            share_local: false,
            maintenance: false,
            public_target: String::new(),
            local_target: String::new(),
        };
        d.validate(user, &[])?;
        Ok(d)
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    id: Uuid,
}

pub async fn create(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(draft): Json<SpaceDraft>,
) -> AppResult<Json<Saved>> {
    save(&state.pg, &user, None, draft).await.map(Json)
}
pub async fn update(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Json(draft): Json<SpaceDraft>,
) -> AppResult<Json<Saved>> {
    save(&state.pg, &user, Some(id), draft).await.map(Json)
}
async fn save(
    pg: &PgPool,
    user: &SessionUser,
    id: Option<Uuid>,
    mut d: SpaceDraft,
) -> AppResult<Saved> {
    member(user)?;
    let invalid = |msg: &str| AppError::BadRequest(msg.into());
    let name = d.name.trim();
    if name.is_empty() || name.chars().count() > 48 || name.contains(char::is_control) {
        return Err(invalid("空间名称应为 1 至 48 个字符"));
    }
    if !d.readers.is_empty() && !user.role.at_least_admin() {
        return Err(AppError::Forbidden("admin_required"));
    }
    if d.service_ids.len() > 256
        || d.readers.len() > 50
        || d.restore.len() > 256
        || d.service_ids.iter().collect::<HashSet<_>>().len() != d.service_ids.len()
    {
        return Err(invalid("每个空间最多 256 个不同服务和 50 位成员"));
    }
    if !d.restore.is_empty() && (id.is_some() || !d.service_ids.is_empty() || !d.readers.is_empty())
    {
        return Err(invalid("请将模板恢复到新的私人空间"));
    }
    let restore = d
        .restore
        .into_iter()
        .map(|p| p.private(user))
        .collect::<AppResult<Vec<_>>>()?;
    let mut tx = pg.begin().await?;
    // Serialize quota, name and revision checks for one owner.
    sqlx::query("SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE")
        .bind(user.id)
        .execute(&mut *tx)
        .await?;
    let (count,exists)=sqlx::query_as::<_,(i64,bool)>("SELECT count(*),count(*) FILTER(WHERE lower(name)=lower($2) AND id IS DISTINCT FROM $3)>0 FROM service_spaces WHERE owner_id=$1")
 .bind(user.id).bind(name).bind(id).fetch_one(&mut *tx).await?;
    if exists {
        return Err(AppError::Conflict("已有同名空间".into()));
    }
    if id.is_none() && count >= 32 {
        return Err(invalid("个人空间数量已达 32 个"));
    }
    let ids = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM users WHERE username=ANY($1) AND id<>$2 AND role<>'guest'",
    )
    .bind(&d.readers)
    .bind(user.id)
    .fetch_all(&mut *tx)
    .await?;
    if ids.len() != d.readers.len() {
        return Err(invalid("请核对成员用户名，不可重复或包含自己"));
    }
    let allowed=sqlx::query_scalar::<_,Uuid>("SELECT id FROM service_entries WHERE id=ANY($1) AND (shared OR (owner_id=$2 AND $3)) ORDER BY id FOR SHARE")
 .bind(&d.service_ids).bind(user.id).bind(ids.is_empty()).fetch_all(&mut *tx).await?;
    if allowed.len() != d.service_ids.len() {
        return Err(invalid("服务已失效或未共享，请刷新后核对"));
    }
    let (sid, action) = if let Some(sid) = id {
        let row=sqlx::query("UPDATE service_spaces SET name=$4,revision=revision+1 WHERE id=$1 AND owner_id=$2 AND revision=$3")
 .bind(sid).bind(user.id).bind(d.revision).bind(name).execute(&mut *tx).await?;
        if row.rows_affected() == 0 {
            return Err(AppError::Conflict(
                "空间已更改或不可编辑，请刷新后重试".into(),
            ));
        }
        sqlx::query("DELETE FROM service_space_items WHERE space_id=$1")
            .bind(sid)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM service_space_readers WHERE space_id=$1")
            .bind(sid)
            .execute(&mut *tx)
            .await?;
        (sid, "space.update")
    } else {
        let sid = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO service_spaces(owner_id,name) VALUES($1,$2) RETURNING id",
        )
        .bind(user.id)
        .bind(name)
        .fetch_one(&mut *tx)
        .await?;
        (
            sid,
            if restore.is_empty() {
                "space.create"
            } else {
                "space.restore"
            },
        )
    };
    for entry in restore {
        let service=sqlx::query_scalar::<_,Uuid>("INSERT INTO service_entries(owner_id,name,category,description,public_url,local_url,shared,share_local,maintenance,public_target,local_target)
 VALUES($1,$2,$3,$4,$5,$6,false,false,false,'','') RETURNING id").bind(user.id).bind(entry.name).bind(entry.category).bind(entry.description).bind(entry.public_url).bind(entry.local_url).fetch_one(&mut *tx).await?;
        d.service_ids.push(service);
    }
    sqlx::query("INSERT INTO service_space_items(space_id,service_id,position) SELECT $1,id,ord FROM unnest($2::uuid[]) WITH ORDINALITY AS i(id,ord)")
 .bind(sid).bind(&d.service_ids).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO service_space_readers(space_id,user_id) SELECT $1,unnest($2::uuid[])")
        .bind(sid)
        .bind(ids)
        .execute(&mut *tx)
        .await?;
    audit(&mut tx, user, sid, action).await?;
    tx.commit().await?;
    Ok(Saved { id: sid })
}

#[derive(Deserialize)]
pub struct Version {
    revision: i32,
}
pub async fn delete(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path(id): Path<Uuid>,
    Query(version): Query<Version>,
) -> AppResult<StatusCode> {
    remove(&state.pg, &user, id, version.revision).await
}
async fn remove(pg: &PgPool, user: &SessionUser, id: Uuid, version: i32) -> AppResult<StatusCode> {
    member(user)?;
    let mut tx = pg.begin().await?;
    if sqlx::query("DELETE FROM service_spaces WHERE id=$1 AND owner_id=$2 AND revision=$3")
        .bind(id)
        .bind(user.id)
        .bind(version)
        .execute(&mut *tx)
        .await?
        .rows_affected()
        == 0
    {
        return Err(AppError::Conflict(
            "空间已更改或不可编辑，请刷新后重试".into(),
        ));
    }
    audit(&mut tx, user, id, "space.delete").await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
pub(super) async fn exercise(
    pg: &PgPool,
    admin: &SessionUser,
    user: &SessionUser,
    other: &SessionUser,
    shared: Uuid,
    private: Uuid,
) -> anyhow::Result<()> {
    use serde_json::json;
    let board = |id, rev| SpaceDraft {
        name: "Lab".into(),
        readers: vec![user.username.clone()],
        service_ids: vec![id],
        revision: rev,
        restore: vec![],
    };
    assert!(save(pg, user, None, board(shared, 0)).await.is_err());
    assert!(save(pg, admin, None, board(private, 0)).await.is_err());
    let saved = save(pg, admin, None, board(shared, 0)).await?;
    let mut conn = pg.acquire().await?;
    let view = visible(&mut conn, user.id).await?;
    assert_eq!(view.len(), 1);
    assert_eq!(view[0].service_ids, vec![shared]);
    assert!(!view[0].can_edit && view[0].readers.is_empty());
    assert!(visible(&mut conn, other.id).await?.is_empty());
    assert!(remove(pg, user, saved.id, 1).await.is_err());
    save(pg, admin, Some(saved.id), board(shared, 1)).await?;
    assert!(save(pg, admin, Some(saved.id), board(shared, 1))
        .await
        .is_err());
    sqlx::query("UPDATE service_entries SET shared=false WHERE id=$1")
        .bind(shared)
        .execute(pg)
        .await?;
    assert!(visible(&mut conn, user.id).await?[0].service_ids.is_empty());
    sqlx::query("UPDATE service_entries SET shared=true WHERE id=$1")
        .bind(shared)
        .execute(pg)
        .await?;
    remove(pg, admin, saved.id, 2).await?;
    assert!(visible(&mut conn, user.id).await?.is_empty());
    let template = |link: &str| {
        serde_json::from_value::<SpaceDraft>(json!({"name":"Restore","revision":0,"serviceIds":[],"readers":[],"restore":[
 {"name":"A","description":"","category":"","publicUrl":"https://example.test","localUrl":""},
 {"name":"B","description":"","category":"","publicUrl":link,"localUrl":""}
 ]})).unwrap()
    };
    assert!(save(pg, user, None, template("file:///tmp/"))
        .await
        .is_err());
    assert!(visible(&mut conn, user.id).await?.is_empty());
    let imported = save(pg, user, None, template("https://test.example.org")).await?;
    let services = visible(&mut conn, user.id).await?.remove(0).service_ids;
    assert_eq!(services.len(), 2);
    remove(pg, user, imported.id, 1).await?;
    let count=sqlx::query("DELETE FROM service_entries WHERE id=ANY($1) AND owner_id=$2 AND NOT shared AND public_target='' AND local_target=''")
 .bind(services).bind(user.id).execute(pg).await?.rows_affected();
    assert_eq!(count, 2);
    Ok(())
}
