//! Session-only key management. The owner always comes from the authenticated
//! session. Clients may also send ownerId to detect account switches across tabs.
use crate::{
    auth::api_key::{issue, Scope},
    error::{AppError, AppResult},
    models::{Role, SessionUser},
    state::AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Extension, Json,
};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgPool};
use std::sync::Arc;
use time::OffsetDateTime;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Owner {
    owner_id: Option<Uuid>,
}

fn check_owner(owner_id: Option<Uuid>, user: &SessionUser) -> AppResult<()> {
    if owner_id.is_some_and(|id| id != user.id) {
        return Err(AppError::Forbidden("api_key_owner_changed"));
    }
    Ok(())
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    id: Uuid,
    name: String,
    prefix: String,
    scope: Scope,
    #[serde(with = "time::serde::rfc3339")]
    created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    expires_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    last_used_at: Option<OffsetDateTime>,
}

#[derive(Serialize)]
pub struct Created {
    key: String,
    #[serde(flatten)]
    metadata: Metadata,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Create {
    owner_id: Option<Uuid>,
    name: String,
    #[serde(default)]
    scope: Scope,
    #[serde(default = "default_days")]
    expires_in_days: i32,
}

fn default_days() -> i32 {
    90
}

impl Create {
    fn validate(&self, user: &SessionUser) -> AppResult<()> {
        check_owner(self.owner_id, user)?;
        let name = self.name.trim();
        if name.is_empty()
            || name.chars().count() > 64
            || self.name.chars().any(char::is_control)
            || !(1..=365).contains(&self.expires_in_days)
        {
            return Err(AppError::BadRequest(
                "请输入 1–64 字符的名称和 1–365 天的有效期".into(),
            ));
        }
        if user.role == Role::Guest && self.scope == Scope::Write {
            return Err(AppError::Forbidden("api_key_read_only"));
        }
        Ok(())
    }
}

pub async fn list(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Query(owner): Query<Owner>,
) -> AppResult<Json<Vec<Metadata>>> {
    check_owner(owner.owner_id, &user)?;
    metadata_for(&state.pg, user.id).await.map(Json)
}

async fn metadata_for(pg: &PgPool, owner: Uuid) -> AppResult<Vec<Metadata>> {
    Ok(sqlx::query_as(
        "SELECT id,name,prefix,scope,created_at,expires_at,last_used_at
         FROM personal_api_keys WHERE owner_id=$1 ORDER BY created_at DESC",
    )
    .bind(owner)
    .fetch_all(pg)
    .await?)
}

pub async fn create(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<Create>,
) -> AppResult<(StatusCode, Json<Created>)> {
    let created = register(&state.pg, &user, body).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn register(pg: &PgPool, user: &SessionUser, body: Create) -> AppResult<Created> {
    body.validate(user)?;
    let mut tx = pg.begin().await?;
    // Serialize issuance with this user's other issuances and role changes.
    let current = sqlx::query_scalar::<_, Role>(
        "SELECT role FROM users WHERE id=$1 AND NOT must_change_password FOR UPDATE",
    )
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?;
    if current != Some(user.role) {
        return Err(AppError::Forbidden("api_key_owner_changed"));
    }
    if sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM personal_api_keys WHERE owner_id=$1 AND expires_at>now()",
    )
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await?
        >= 20
    {
        return Err(AppError::Conflict(
            "每个账号最多可有 20 个有效 API Key".into(),
        ));
    }
    let (key, hash) = issue();
    let metadata: Metadata = sqlx::query_as(
        "INSERT INTO personal_api_keys(owner_id,name,prefix,key_hash,scope,expires_at)
         VALUES($1,$2,$3,$4,$5,now()+make_interval(days => $6))
         RETURNING id,name,prefix,scope,created_at,expires_at,last_used_at",
    )
    .bind(user.id)
    .bind(body.name.trim())
    .bind(&key[..12])
    .bind(hash)
    .bind(body.scope)
    .bind(body.expires_in_days)
    .fetch_one(&mut *tx)
    .await?;
    audit(&mut tx, user, metadata.id, "api_key.create").await?;
    tx.commit().await?;
    Ok(Created { key, metadata })
}

pub async fn revoke(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Query(owner): Query<Owner>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    check_owner(owner.owner_id, &user)?;
    remove(&state.pg, &user, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn remove(pg: &PgPool, user: &SessionUser, id: Uuid) -> AppResult<()> {
    let mut tx = pg.begin().await?;
    let affected = sqlx::query("DELETE FROM personal_api_keys WHERE owner_id=$1 AND id=$2")
        .bind(user.id)
        .bind(id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if affected == 0 {
        return Err(AppError::NotFound);
    }
    audit(&mut tx, user, id, "api_key.revoke").await?;
    tx.commit().await?;
    Ok(())
}

async fn audit(db: &mut PgConnection, user: &SessionUser, id: Uuid, action: &str) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO audit_log(actor_id,actor_name,action,target,kind)
         VALUES($1,$2,$3,$4,'api_key')",
    )
    .bind(user.id)
    .bind(&user.username)
    .bind(action)
    .bind(id.to_string())
    .execute(db)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::api_key;
    use axum::http::{header, HeaderMap};
    use serde_json::json;
    use sqlx::Executor;

    fn user(role: Role) -> SessionUser {
        SessionUser {
            id: Uuid::new_v4(),
            role,
            username: role.as_str().to_owned(),
            email: format!("{}@example.test", role.as_str()),
        }
    }

    fn draft() -> Create {
        serde_json::from_value(json!({"name":" Codex "})).unwrap()
    }

    #[test]
    fn defaults_limits_and_ownership() {
        let member = user(Role::User);
        let guest = user(Role::Guest);
        let mut input = draft();
        assert_eq!(input.expires_in_days, 90);
        assert_eq!(input.scope, Scope::Read);
        input.validate(&guest).unwrap();
        input.scope = Scope::Write;
        assert!(input.validate(&guest).is_err());
        input.owner_id = Some(guest.id);
        assert!(input.validate(&member).is_err());
        input.owner_id = Some(member.id);
        input.validate(&member).unwrap();
        for days in [0, 366, -1] {
            input.expires_in_days = days;
            assert!(input.validate(&member).is_err());
        }
        input.expires_in_days = 1;
        for name in [" ".into(), "x\ny".into(), "字".repeat(65)] {
            input.name = name;
            assert!(input.validate(&member).is_err());
        }
        assert!(serde_json::from_value::<Create>(json!({"name":"Test", "scope":"admin"})).is_err());
    }

    #[tokio::test]
    #[ignore = "requires NAVHUB_SERVICES_TEST_URL pointing to local navhub_services_test"]
    async fn postgres_key_lifecycle() -> anyhow::Result<()> {
        crate::handlers::service_test::isolated(run).await
    }

    fn hash(created: &Created) -> Vec<u8> {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {}", created.key).parse().unwrap(),
        );
        api_key::digest(&headers).unwrap().unwrap()
    }

    async fn run(pg: &PgPool) -> anyhow::Result<()> {
        for migration in sqlx::migrate!().iter() {
            pg.execute(migration.sql.clone()).await?;
        }
        let member = user(Role::User);
        let other = user(Role::Admin);
        for u in [&member, &other] {
            sqlx::query(
                "INSERT INTO users(id,username,email,role,casdoor_id) VALUES($1,$2,$3,$4,$2)",
            )
            .bind(u.id)
            .bind(&u.username)
            .bind(&u.email)
            .bind(u.role)
            .execute(pg)
            .await?;
        }
        let created = register(pg, &member, draft()).await?;
        let id = created.metadata.id;
        let digest = hash(&created);
        let (owner, sso, scope) = api_key::authenticate(pg, &digest).await?;
        assert!(sso && owner.id == member.id && scope == Scope::Read);
        assert!(metadata_for(pg, other.id).await?.is_empty());
        let mine = metadata_for(pg, member.id).await?;
        assert_eq!(mine.len(), 1);
        assert!(mine[0].last_used_at.is_some());
        assert_eq!(mine[0].name, "Codex");
        let listing = serde_json::to_string(&mine)?;
        assert!(listing.contains(&created.metadata.prefix) && !listing.contains(&created.key));
        let audit = sqlx::query_scalar::<_, String>(
            "SELECT row_to_json(a)::text FROM audit_log a WHERE target=$1",
        )
        .bind(id.to_string())
        .fetch_one(pg)
        .await?;
        assert!(!audit.contains(&created.key));
        assert!(matches!(
            remove(pg, &other, id).await,
            Err(AppError::NotFound)
        ));
        remove(pg, &member, id).await?;
        assert!(matches!(
            api_key::authenticate(pg, &digest).await,
            Err(AppError::Unauthorized)
        ));

        let expired = register(pg, &member, draft()).await?;
        sqlx::query("UPDATE personal_api_keys SET created_at=now()-interval '2 days', expires_at=now()-interval '1 day' WHERE id=$1")
            .bind(expired.metadata.id).execute(pg).await?;
        assert!(matches!(
            api_key::authenticate(pg, &hash(&expired)).await,
            Err(AppError::Unauthorized)
        ));
        for _ in 0..20 {
            register(pg, &member, draft()).await?;
        }
        assert!(matches!(
            register(pg, &member, draft()).await,
            Err(AppError::Conflict(_))
        ));
        for change in [
            "UPDATE users SET password_hash='rotated' WHERE id=$1",
            "UPDATE users SET casdoor_id='updated' WHERE id=$1",
            "UPDATE users SET must_change_password=true WHERE id=$1",
            "UPDATE users SET role='admin' WHERE id=$1",
        ] {
            sqlx::query(change).bind(member.id).execute(pg).await?;
            assert!(metadata_for(pg, member.id).await?.is_empty());
            if change.contains("must_change_password") {
                assert!(register(pg, &member, draft()).await.is_err());
                sqlx::query("UPDATE users SET must_change_password=false WHERE id=$1")
                    .bind(member.id)
                    .execute(pg)
                    .await?;
            }
            if !change.contains("role=") {
                register(pg, &member, draft()).await?;
            }
        }
        assert!(register(pg, &member, draft()).await.is_err());
        Ok(())
    }
}
