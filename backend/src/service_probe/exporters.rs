//! One exporter per target. Never expose arbitrary labels, errors, database names,
//! paths or URLs. Only documented counters from the allowlist reach the dashboard.
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const INVALID: &str = "指标格式不匹配，请检查软件版本和采集范围";
const UNAVAILABLE: &str = "采集器未取得服务数据，请检查连接和只读权限";
const MAX: u64 = (1 << 53) - 1;

pub(super) fn parse(kind: &str, bytes: &[u8]) -> Result<Value, &'static str> {
    let text = std::str::from_utf8(bytes).map_err(|_| INVALID)?;
    if kind == "rustfs" && text.trim_start().starts_with('{') {
        return readiness(bytes);
    }
    let fields = match kind {
        "postgres" => POSTGRES,
        "redis" => REDIS,
        "rustfs" => RUSTFS,
        _ => return Err(INVALID),
    };
    let totals = samples(text, fields).ok_or(INVALID)?;
    let mut output = json!({});
    for &(key, label, rule) in fields {
        let Some(&n) = totals.get(key) else {
            if matches!(rule, Rule::Up) {
                return Err(INVALID);
            }
            continue;
        };
        match rule {
            Rule::Up if n == 0 => return Err(UNAVAILABLE),
            Rule::Error if n == 1 => return Err(UNAVAILABLE),
            Rule::Ready if n == 0 => return Err("RustFS 采集结果未就绪，请检查存储与节点状态"),
            Rule::Up | Rule::Ready | Rule::Error if n > 1 => return Err(INVALID),
            Rule::Up | Rule::Ready | Rule::Error => (),
            Rule::Bytes | Rule::SumBytes => output[label] = json!(size(n)),
            Rule::Count | Rule::Sum => output[label] = json!(n.to_string()),
        }
    }
    if output == json!({}) {
        return Err(INVALID);
    }
    Ok(output)
}

#[derive(Clone, Copy)]
enum Rule {
    Up,
    Error,
    Ready,
    Count,
    Sum,
    Bytes,
    SumBytes,
}

type Field = (&'static str, &'static str, Rule);
const POSTGRES: &[Field] = &[
    ("pg_up", "", Rule::Up),
    ("pg_exporter_last_scrape_error", "", Rule::Error),
    ("pg_stat_database_numbackends", "当前连接", Rule::Sum),
    ("pg_settings_max_connections", "连接上限", Rule::Count),
    ("pg_database_size_bytes", "数据库占用", Rule::SumBytes),
    ("pg_stat_database_deadlocks", "累计死锁", Rule::Sum),
];
const REDIS: &[Field] = &[
    ("redis_up", "", Rule::Up),
    ("redis_exporter_last_scrape_error", "", Rule::Error),
    ("redis_connected_clients", "客户端", Rule::Count),
    ("redis_blocked_clients", "阻塞客户端", Rule::Count),
    ("redis_memory_used_bytes", "已用内存", Rule::Bytes),
    ("redis_db_keys", "键总数", Rule::Sum),
    ("redis_evicted_keys_total", "累计淘汰", Rule::Count),
];
const RUSTFS: &[Field] = &[
    ("rustfs_runtime_readiness_ready", "", Rule::Ready),
    (
        "rustfs_cluster_health_drives_online_count",
        "在线磁盘",
        Rule::Count,
    ),
    (
        "rustfs_cluster_health_drives_offline_count",
        "离线磁盘",
        Rule::Count,
    ),
    (
        "rustfs_cluster_capacity_used_bytes",
        "磁盘占用",
        Rule::Bytes,
    ),
    (
        "rustfs_cluster_capacity_free_bytes",
        "剩余空间",
        Rule::Bytes,
    ),
    (
        "rustfs_cluster_usage_objects_buckets_count",
        "存储桶",
        Rule::Count,
    ),
    ("rustfs_cluster_usage_objects_count", "对象数", Rule::Count),
];

fn size(n: u64) -> String {
    let mut value = n as f64;
    for unit in ["B", "KiB", "MiB", "GiB", "TiB", "PiB"] {
        if value < 1024.0 {
            return if unit == "B" {
                format!("{n} B")
            } else {
                format!("{value:.2} {unit}")
            };
        }
        value /= 1024.0;
    }
    unreachable!("bounded by MAX")
}

// Parse only the Prometheus text format emitted by the supported collectors.
// Repeated gauges would double-count clusters, so require a single source.
// Allow summation only for per-database series, once per label set.
fn samples<'a>(text: &'a str, fields: &[Field]) -> Option<HashMap<&'a str, u64>> {
    let mut totals = HashMap::new();
    let mut seen = HashSet::new();
    for line in text.lines().map(str::trim) {
        let Some((key, _)) = line.split_once(['{', ' ', '\t']) else {
            continue;
        };
        let Some((_, _, rule)) = fields.iter().find(|f| f.0 == key) else {
            continue;
        };
        let rest = &line[key.len()..];
        let (labels, values) = if let Some(rest) = rest.strip_prefix('{') {
            let (labels, values) = rest.rsplit_once('}')?;
            if !values.starts_with([' ', '\t']) {
                return None;
            }
            (labels, values)
        } else {
            ("", rest)
        };
        let mut values = values.split_ascii_whitespace();
        let value = values.next()?.parse::<f64>().ok()?;
        if !(0.0..=MAX as f64).contains(&value) || value.fract() != 0.0 {
            return None;
        }
        if let Some(timestamp) = values.next() {
            timestamp.parse::<i64>().ok()?;
            if values.next().is_some() {
                return None;
            }
        }
        let grouping = if matches!(rule, Rule::Sum | Rule::SumBytes) {
            labels
        } else {
            ""
        };
        if !seen.insert((key, grouping)) {
            return None;
        }
        let total = totals.entry(key).or_insert(0u64);
        *total = total.checked_add(value as u64)?;
        if *total > MAX {
            return None;
        }
    }
    Some(totals)
}

fn readiness(bytes: &[u8]) -> Result<Value, &'static str> {
    let doc: Value = serde_json::from_slice(bytes).map_err(|_| INVALID)?;
    if doc["service"] != "rustfs-endpoint" || doc["ready"] != true || doc["status"] != "ok" {
        return Err(INVALID);
    }
    let mut output = json!({"存储服务":"已就绪"});
    if let Some(version) = doc["version"]
        .as_str()
        .and_then(super::adapters::version_number)
    {
        output["版本"] = version["版本"].clone();
    }
    let details = &doc["details"];
    for (label, field) in [
        ("读取仲裁", &details["storage"]["readQuorum"]),
        ("写入仲裁", &details["storage"]["writeQuorum"]),
        ("身份服务", &details["iam"]["ready"]),
        ("锁服务", &details["lock"]["ready"]),
    ] {
        if let Some(ok) = field.as_bool() {
            output[label] = json!(if ok { "正常" } else { "未就绪" });
        }
    }
    Ok(output)
}
