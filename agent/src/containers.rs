//! Optional read-only snapshot. Never pass arbitrary JSON fields to the server.
use serde_json::Value;
use std::{collections::HashSet, env, path::Path, time::Duration};

const LIMIT: u64 = 128 * 1024;
const MAX_AGE: Duration = Duration::from_secs(180);

pub fn collect(stats: &mut Value) {
    if let Some(path) = env::var_os("NAVHUB_DOCKER_FILE") {
        if let Some(docker) = read(Path::new(&path)) {
            stats["docker"] = docker;
        } else {
            eprintln!("已跳过 Docker 数据，请检查文件权限、格式和更新时间");
        }
    }
}

fn read(path: &Path) -> Option<Value> {
    super::snapshot::read(path, LIMIT, MAX_AGE).filter(valid)
}

fn valid_name(name: &str) -> bool {
    name.len() <= 128
        && name
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}

fn valid_image(image: &str) -> bool {
    let (reference, digest) = image
        .split_once('@')
        .map_or((image, None), |(r, d)| (r, Some(d)));
    image.len() <= 256
        && reference
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && !reference.contains("//")
        && !reference.contains("..")
        && reference
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-:/".contains(&b))
        && digest.is_none_or(|d| {
            d.strip_prefix("sha256:")
                .is_some_and(|s| s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        })
}

fn valid(value: &Value) -> bool {
    let Some(rows) = value.as_array() else {
        return false;
    };
    let mut names = HashSet::new();
    rows.len() <= 128
        && rows.iter().all(|row| {
            let Some(name) = row["name"].as_str() else {
                return false;
            };
            valid_name(name)
                && names.insert(name)
                && matches!(
                    row["state"].as_str(),
                    Some(
                        "running"
                            | "paused"
                            | "exited"
                            | "restarting"
                            | "created"
                            | "dead"
                            | "removing"
                    )
                )
                && row.as_object().is_some_and(|fields| {
                    fields.iter().all(|(field, v)| match field.as_str() {
                        "state" | "name" => true,
                        "health" => {
                            matches!(v.as_str(), Some("healthy" | "unhealthy" | "starting"))
                        }
                        "cpu" => v.as_f64().is_some_and(|n| (0.0..=1_000_000.0).contains(&n)),
                        "memoryBytes" | "restartCount" => {
                            v.as_u64().is_some_and(|n| n <= super::MAX_SAFE)
                        }
                        "project" | "service" => v.as_str().is_some_and(valid_name),
                        "image" => v.as_str().is_some_and(valid_image),
                        "updateAvailable" => v.is_boolean(),
                        _ => false,
                    })
                })
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    #[test]
    fn whitelist_docker_snapshot() {
        let row = json!({"name":"redis-1","state":"running","health":"healthy","cpu":252.1,"memoryBytes":2048});
        assert!(valid(&json!([row, {"name":"db","state":"exited"}])));
        assert!(valid(&json!([])));
        assert!(valid(
            &json!([{"name":"pg","state":"running","image":"repo.test:5000/dev/pg:17",
            "project":"ops","service":"db","restartCount":0,"updateAvailable":false}])
        ));
        assert!(!valid(&json!([row, row])));
        for (key, value) in [
            ("name", json!("../oops")),
            ("name", json!("x".repeat(129))),
            ("state", json!("bad")),
            ("cpu", json!(-1)),
            ("cpu", json!(null)),
            ("memoryBytes", json!(1.5)),
            ("project", json!("with spaces")),
            ("service", json!("a".repeat(129))),
            ("image", json!("user:secret@host/path")),
            ("image", json!("docker.io/../unknown")),
            ("image", json!("a".repeat(257))),
            ("updateAvailable", json!("true")),
            ("restartCount", json!(-1)),
            ("health", json!("none")),
            ("token", json!("hidden")),
        ] {
            let mut bad = row.clone();
            bad[key] = value;
            assert!(!valid(&json!([bad])));
        }
        let many = (0..129)
            .map(|i| json!({"name":format!("c{i}"),"state":"running"}))
            .collect::<Vec<_>>();
        assert!(!valid(&json!(many)));
    }
    #[test]
    fn reject_stale_and_oversize_files() {
        let path =
            env::temp_dir().join(format!("navhub-collector-test-{}.json", std::process::id()));
        let mut file = fs::File::create_new(&path).unwrap();
        use std::io::Write;
        file.write_all(b"[]").unwrap();
        assert_eq!(read(&path), Some(json!([])));
        file.set_modified(std::time::SystemTime::now() - MAX_AGE - Duration::from_secs(5))
            .unwrap();
        assert!(read(&path).is_none());
        file.set_len(LIMIT + 1).unwrap();
        assert!(read(&path).is_none());
        fs::remove_file(path).unwrap();
    }
}
