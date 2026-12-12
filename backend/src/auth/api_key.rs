//! Personal API keys delegate the owner's current application permissions.
//! They never mint, refresh or borrow a browser session.
use crate::{
    error::{AppError, AppResult},
    models::{Role, SessionUser},
};
use axum::http::{header, HeaderMap, Method};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "TEXT", rename_all = "lowercase")]
pub enum Scope {
    #[default]
    Read,
    Write,
}

impl Scope {
    pub fn authorize(self, role: Role, method: &Method) -> AppResult<()> {
        if !matches!(*method, Method::GET | Method::HEAD)
            && (self == Self::Read || role == Role::Guest)
        {
            return Err(AppError::Forbidden("api_key_read_only"));
        }
        Ok(())
    }
}

pub fn issue() -> (String, Vec<u8>) {
    let key = format!("nhk_{}", hex::encode(rand::random::<[u8; 32]>()));
    let hash = Sha256::digest(key.as_bytes()).to_vec();
    (key, hash)
}

/// Only absence of Authorization permits cookie or anonymous fallback.
pub fn digest(headers: &HeaderMap) -> AppResult<Option<Vec<u8>>> {
    let mut values = headers.get_all(header::AUTHORIZATION).iter();
    let Some(value) = values.next() else {
        return Ok(None);
    };
    if values.next().is_some() {
        return Err(AppError::Unauthorized);
    }
    let (scheme, key) = value
        .to_str()
        .ok()
        .and_then(|raw| raw.split_once(' '))
        .ok_or(AppError::Unauthorized)?;
    let key = key.trim_start_matches(' ');
    let valid = key.strip_prefix("nhk_").is_some_and(|s| {
        s.len() == 64
            && s.bytes()
                .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
    });
    if !scheme.eq_ignore_ascii_case("bearer") || !valid {
        return Err(AppError::Unauthorized);
    }
    Ok(Some(Sha256::digest(key.as_bytes()).to_vec()))
}

#[derive(sqlx::FromRow)]
struct Owner {
    id: Uuid,
    username: String,
    email: String,
    role: Role,
    has_sso: bool,
    must_change_password: bool,
    scope: Scope,
}

pub async fn authenticate(pg: &PgPool, hash: &[u8]) -> AppResult<(SessionUser, bool, Scope)> {
    // No cached authorization. Record activity at most once per minute per key.
    let owner: Owner = sqlx::query_as(
        "WITH actor AS (
             SELECT u.id, u.username, u.email, u.role, u.must_change_password,
                    NULLIF(btrim(u.casdoor_id), '') IS NOT NULL AS has_sso,
                    k.scope, k.id AS key_id
             FROM personal_api_keys k JOIN users u ON u.id=k.owner_id
             WHERE k.key_hash=$1 AND k.expires_at>now()
         ), touch AS (
             UPDATE personal_api_keys k SET last_used_at=now() FROM actor
             WHERE k.id=actor.key_id
               AND (k.last_used_at IS NULL OR k.last_used_at < now()-interval '1 minute')
         )
         SELECT * FROM actor",
    )
    .bind(hash)
    .fetch_optional(pg)
    .await?
    .ok_or(AppError::Unauthorized)?;
    if owner.must_change_password {
        return Err(AppError::Forbidden("must_change_password"));
    }
    Ok((
        SessionUser {
            id: owner.id,
            role: owner.role,
            username: owner.username,
            email: owner.email,
        },
        owner.has_sso,
        owner.scope,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn issued_key_round_trips_without_accepting_ambiguous_credentials() {
        let (key, hash) = issue();
        assert_eq!(hash.len(), 32);
        assert_ne!(hash, issue().1);
        let mut headers = HeaderMap::new();
        assert!(digest(&headers).unwrap().is_none());
        for raw in ["", "Basic xyz", "Bearer nhk_abc", "Bearer "] {
            headers.insert(header::AUTHORIZATION, raw.parse().unwrap());
            assert!(matches!(digest(&headers), Err(AppError::Unauthorized)));
        }
        let raw = format!("bEaReR {key}");
        headers.insert(header::AUTHORIZATION, raw.parse().unwrap());
        assert_eq!(digest(&headers).unwrap(), Some(hash));
        headers.append(header::AUTHORIZATION, raw.parse().unwrap());
        assert!(matches!(digest(&headers), Err(AppError::Unauthorized)));
    }

    #[test]
    fn read_only_never_writes_even_for_an_administrator() {
        for method in [Method::POST, Method::PUT, Method::DELETE, Method::PATCH] {
            assert!(Scope::Read.authorize(Role::Superadmin, &method).is_err());
            assert!(Scope::Write.authorize(Role::Guest, &method).is_err());
            assert!(Scope::Write.authorize(Role::User, &method).is_ok());
        }
        assert!(Scope::Read.authorize(Role::Guest, &Method::GET).is_ok());
        assert!(Scope::Read.authorize(Role::User, &Method::HEAD).is_ok());
    }
}
