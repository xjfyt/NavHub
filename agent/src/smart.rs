//! Only consume a redacted SMART snapshot. Never open disks from the agent.
use serde_json::Value;
use std::{
    collections::HashSet,
    env,
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const LIMIT: u64 = 16 * 1024;
const MAX_AGE: Duration = Duration::from_secs(15 * 60);

pub fn collect(stats: &mut Value) {
    let Some(path) = env::var_os("NAVHUB_SMART_FILE") else {
        return;
    };
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    if let Some(drives) =
        super::snapshot::read(Path::new(&path), LIMIT, MAX_AGE).filter(|rows| valid(rows, now))
    {
        stats["drives"] = drives;
    } else {
        eprintln!("已跳过磁盘健康数据，请检查文件权限、格式和更新时间");
    }
}

fn valid(rows: &Value, now: u64) -> bool {
    let Some(rows) = rows.as_array() else {
        return false;
    };
    let mut names = HashSet::new();
    (1..=32).contains(&rows.len())
        && rows.iter().all(|row| {
            let (Some(name), Some(sampled_at), Some(fields)) = (
                row["name"].as_str(),
                row["sampledAt"].as_u64(),
                row.as_object(),
            ) else {
                return false;
            };
            name.len() <= 32
                && name
                    .as_bytes()
                    .first()
                    .is_some_and(u8::is_ascii_alphanumeric)
                && name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
                && names.insert(name)
                && now
                    .checked_sub(sampled_at)
                    .is_some_and(|age| age <= MAX_AGE.as_secs())
                && matches!(
                    row["protocol"].as_str(),
                    Some("ata" | "scsi" | "nvme" | "unknown")
                )
                && fields.iter().all(|(k, v)| match k.as_str() {
                    "name" | "sampledAt" | "protocol" => true,
                    "passed" => v.is_boolean(),
                    "temperature" => v.as_i64().is_some_and(|t| (-60..=200).contains(&t)),
                    "hours" | "mediaErrors" => v.as_u64().is_some_and(|n| n <= super::MAX_SAFE),
                    "criticalWarning" | "wear" => v.as_u64().is_some_and(|n| n <= 255),
                    "spare" | "spareThreshold" => v.as_u64().is_some_and(|n| n <= 100),
                    _ => false,
                })
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn requires_recent_smart_only_and_no_identifiers() {
        let drive = json!({"name":"pool.1","sampledAt":1000,"protocol":"nvme","wear":123,
            "spare":78,"spareThreshold":20,"mediaErrors":2,"temperature":0,"passed":false,
            "criticalWarning":1,"hours":3});
        assert!(valid(
            &json!([drive,{"name":"a","sampledAt":999,"protocol":"unknown"}]),
            1001
        ));
        assert!(!valid(&json!([drive]), 999));
        assert!(!valid(&json!([drive]), 1901));
        assert!(!valid(&json!([drive, drive]), 1001));
        for (field, v) in [
            ("serial", json!("secret")),
            ("protocol", json!("secret")),
            ("temperature", json!(201)),
            ("wear", json!(256)),
            ("hours", json!(-1)),
            ("mediaErrors", json!(1u64 << 53)),
            ("spare", json!(101)),
            ("name", json!("/dev/sda")),
            ("passed", json!(1)),
        ] {
            let mut invalid = drive.clone();
            invalid[field] = v;
            assert!(!valid(&json!([invalid]), 1001));
        }
    }
}
