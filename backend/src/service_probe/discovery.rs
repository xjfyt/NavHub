//! Local, operator-provided Docker label manifest. Do not mount the Docker socket.
use crate::{
    auth::require_at_least_admin,
    error::{AppError, AppResult},
    models::SessionUser,
    state::AppState,
};
use axum::{extract::State, Extension, Json};
use serde::{Deserialize, Serialize};
use std::{path::Path, sync::Arc};
use tokio::{fs, io::AsyncReadExt};

const LIMIT: u64 = 512 * 1024;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Manifest {
    version: u8,
    items: Vec<Item>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Item {
    name: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    public_url: String,
    #[serde(default)]
    local_url: String,
}

fn valid_link(raw: &str) -> bool {
    if raw.is_empty() {
        return true;
    }
    raw.len() <= 2048
        && (raw.starts_with("http://") || raw.starts_with("https://"))
        && !raw.contains(['?', '#', '\\'])
        && !raw.chars().any(|c| c.is_control() || c.is_whitespace())
        && raw
            .split_once("://")
            .and_then(|(_, rest)| rest.split('/').next())
            .is_some_and(|s| !s.is_empty() && !s.contains('@'))
        && url::Url::parse(raw)
            .is_ok_and(|u| u.has_host() && u.username().is_empty() && u.password().is_none())
}

fn manifest(raw: &[u8]) -> Option<Manifest> {
    let m: Manifest = serde_json::from_slice(raw).ok()?;
    if m.version != 1 || m.items.len() > 128 {
        return None;
    }
    for item in &m.items {
        for (v, n) in [
            (&item.name, 80),
            (&item.category, 40),
            (&item.description, 300),
        ] {
            if v.chars().count() > n || v.contains(char::is_control) {
                return None;
            }
        }
        if item.name.trim().is_empty()
            || (item.public_url.is_empty() && item.local_url.is_empty())
            || !valid_link(&item.public_url)
            || !valid_link(&item.local_url)
        {
            return None;
        }
    }
    Some(m)
}

async fn read(path: &Path) -> AppResult<Manifest> {
    let unavailable = |_| AppError::Unavailable("discovery_file_unavailable");
    let meta = fs::symlink_metadata(path).await.map_err(unavailable)?;
    if !meta.is_file() || meta.len() > LIMIT {
        return Err(AppError::BadRequest(
            "发现清单须为不超过 512 KiB 的普通文件".into(),
        ));
    }
    let mut payload = Vec::new();
    fs::File::open(path)
        .await
        .map_err(unavailable)?
        .take(LIMIT + 1)
        .read_to_end(&mut payload)
        .await
        .map_err(unavailable)?;
    if payload.len() as u64 > LIMIT {
        return Err(AppError::BadRequest("发现清单过大".into()));
    }
    manifest(&payload)
        .ok_or_else(|| AppError::BadRequest("清单格式无效，请检查版本、字段或地址".into()))
}

pub(crate) async fn discover(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Option<Manifest>>> {
    require_at_least_admin(user.role)?;
    let Some(path) = state.cfg.services.discovery_file.as_deref() else {
        return Ok(Json(None));
    };
    read(path).await.map(|x| Json(Some(x)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn strict_manifest_schema_and_browser_only_address() {
        let entry = json!({"name":"Demo","localUrl":"http://demo.lan:8080"});
        let parse = |entry: serde_json::Value| {
            manifest(&serde_json::to_vec(&json!({"version":1,"items":[entry]})).unwrap()).is_some()
        };
        assert!(parse(entry.clone()));
        for link in [
            "http:///path",
            "data:image",
            "http://user:pw@example.org",
            "http://app/?token=abc",
            "http://app/#auth",
            "https://app\\oops",
            "",
        ] {
            let mut item = entry.clone();
            item["localUrl"] = json!(link);
            assert!(!parse(item));
        }
        for key in ["localTarget", "shared", "password", "token_env"] {
            let mut item = entry.clone();
            item[key] = json!("private");
            assert!(!parse(item));
        }
    }
    #[tokio::test]
    async fn read_local_regular_file_only() {
        let path = std::env::temp_dir().join(format!("navhub-{}.json", uuid::Uuid::new_v4()));
        assert!(read(&path).await.is_err());
        fs::write(&path, br#"{"version":1,"items":[]}"#)
            .await
            .unwrap();
        assert!(read(&path).await.unwrap().items.is_empty());
        fs::write(&path, vec![b' '; LIMIT as usize + 1])
            .await
            .unwrap();
        assert!(read(&path).await.is_err());
        fs::remove_file(path).await.unwrap();
    }
}
