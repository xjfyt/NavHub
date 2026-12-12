//! Fixed, numeric summaries only. No endpoint, instance, path, or device labels.
use serde_json::{json, Value};

pub(super) fn parse(kind: &str, bytes: &[u8]) -> Option<Value> {
    let v: Value = serde_json::from_slice(bytes).ok()?;
    match kind {
        "proxmox" => proxmox(v.get("data")?.as_array()?),
        "prometheus" if v["status"] == "success" => {
            prometheus(v["data"]["activeTargets"].as_array()?)
        }
        "beszel" => beszel(&v),
        "glances" => glances(v.as_array()?),
        "qbittorrent" => Some(json!({
            "下载速率": rate(v["dl_info_speed"].as_u64()?),
            "上传速率": rate(v["up_info_speed"].as_u64()?),
            "本次下载": gib(v["dl_info_data"].as_u64()?),
            "本次上传": gib(v["up_info_data"].as_u64()?),
        })),
        "syncthing" => Some(json!({
            "已运行": format!("{} 小时",v["uptime"].as_u64()?/3600),
            "分配内存": format!("{:.1} MiB",v["alloc"].as_u64()? as f64/1048576.0),
            "协程":v["goroutines"].as_u64()?.to_string(),
        })),
        _ => None,
    }
}

fn rate(n: u64) -> String {
    if n < 1024 {
        format!("{n} B/s")
    } else if n < 1048576 {
        format!("{:.1} KiB/s", n as f64 / 1024.0)
    } else {
        format!("{:.2} MiB/s", n as f64 / 1048576.0)
    }
}

fn gib(n: u64) -> String {
    format!("{:.2} GiB", n as f64 / 1073741824.0)
}

fn proxmox(rows: &[Value]) -> Option<Value> {
    let mut nodes = (0, 0);
    let mut vms = (0, 0);
    let mut containers = (0, 0);
    for row in rows {
        let (counts, up) = match row["type"].as_str()? {
            "node" => (&mut nodes, "online"),
            "qemu" => (&mut vms, "running"),
            "lxc" => (&mut containers, "running"),
            _ => continue,
        };
        if row["status"].as_str()? == up {
            counts.0 += 1
        }
        counts.1 += 1;
    }
    let fraction = |(n, total): (usize, usize)| format!("{n} / {total}");
    Some(json!({
        "在线节点":fraction(nodes),
        "运行中虚拟机":fraction(vms),
        "运行中容器":fraction(containers),
    }))
}

fn prometheus(rows: &[Value]) -> Option<Value> {
    let (mut up, mut down, mut unknown) = (0, 0, 0);
    for row in rows {
        match row["health"].as_str()? {
            "up" => up += 1,
            "down" => down += 1,
            "unknown" => unknown += 1,
            _ => return None,
        }
    }
    Some(
        json!({"活跃目标": rows.len().to_string(), "可用": up.to_string(),"不可用":down.to_string(),"未知":unknown.to_string()}),
    )
}

fn beszel(v: &Value) -> Option<Value> {
    let rows = v["items"].as_array()?;
    if v["totalItems"].as_u64()? != rows.len() as u64 {
        return None;
    }
    let (mut up, mut down, mut paused, mut pending) = (0, 0, 0, 0);
    for row in rows {
        match row["status"].as_str()? {
            "up" => up += 1,
            "down" => down += 1,
            "paused" => paused += 1,
            "pending" => pending += 1,
            _ => return None,
        }
    }
    Some(
        json!({"系统":rows.len().to_string(),"在线":up.to_string(),"离线":down.to_string(),"已暂停":paused.to_string(),"待接入":pending.to_string()}),
    )
}

fn glances(rows: &[Value]) -> Option<Value> {
    // Avoid double counting bind mounts by never summing capacities.
    let mut highest: f64 = 0.0;
    let mut count = 0;
    for row in rows {
        let usage = row["percent"].as_f64()?;
        if !(0.0..=100.0).contains(&usage) {
            return None;
        }
        highest = highest.max(usage);
        if usage >= 90.0 {
            count += 1
        }
    }
    if rows.is_empty() {
        return None;
    }
    Some(json!({
        "文件系统":rows.len().to_string(),
        "最高使用率": format!("{highest:.1}%"),
        "使用率达 90%":count.to_string(),
    }))
}
