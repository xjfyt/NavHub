//! Outbound-only collector. No shell, process list, Docker socket or inbound port.
mod containers;
mod probes;
mod rates;
mod smart;
mod snapshot;

const MAX_SAFE: u64 = (1 << 53) - 1;
use reqwest::{Url, blocking::Client, redirect::Policy};
use serde_json::{Value, json};
use std::{env, fs, path::Path, process::ExitCode, thread, time::Duration};
use sysinfo::{Disks, System};

type Result<T> = std::result::Result<T, &'static str>;

fn destination(input: &str) -> Result<Url> {
    let mut url = Url::parse(input).map_err(|_| "无效的 NAVHUB_URL")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !matches!(url.scheme(), "https") && !(local && url.scheme() == "http")
        || url.host_str().is_none()
        || url.password().is_some()
        || !url.username().is_empty()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err("NAVHUB_URL 需要 HTTPS 根地址，本机回环允许 HTTP");
    }
    url.set_path("/api/fleet/report");
    Ok(url)
}

fn load_secret() -> Result<String> {
    let raw = if let Some(p) = env::var_os("NAVHUB_AGENT_TOKEN_FILE") {
        fs::read_to_string(p).map_err(|_| "无法读取令牌文件")?
    } else {
        env::var("NAVHUB_AGENT_TOKEN")
            .map_err(|_| "请提供 NAVHUB_AGENT_TOKEN_FILE 或 NAVHUB_AGENT_TOKEN")?
    };
    let secret = raw.trim();
    if secret.len() != 64 || !secret.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("令牌格式不正确");
    }
    Ok(secret.into())
}

fn percentage(used: u64, total: u64) -> Result<f64> {
    if total == 0 || used > total {
        return Err("无效的资源容量");
    }
    Ok((used as f64 * 1000.0 / total as f64).round() / 10.0)
}

fn collect(
    system: &mut System,
    sample: &mut rates::Sample,
    probes: &mut probes::Monitor,
) -> Result<Value> {
    system.refresh_cpu_usage();
    system.refresh_memory();
    let disks = Disks::new_with_refreshed_list().map_err(|_| "无法读取磁盘信息")?;
    let key = env::var("NAVHUB_MOUNT").unwrap_or_else(|_| {
        if cfg!(windows) {
            r"C:\".into()
        } else {
            "/".into()
        }
    });
    let volume = disks
        .iter()
        .find(|d| d.mount_point() == Path::new(&key))
        .ok_or("找不到指定挂载点，请检查 NAVHUB_MOUNT")?;
    let total = volume.total_space();
    let disk = percentage(total.saturating_sub(volume.available_space()), total)?;
    let memory = percentage(system.used_memory(), system.total_memory())?;
    let cpu = (f64::from(system.global_cpu_usage()).clamp(0., 100.) * 10.).round() / 10.;
    let mut stats = json!({});
    for (key, bytes) in [("memoryBytes", system.total_memory()), ("diskBytes", total)] {
        if bytes <= MAX_SAFE {
            stats[key] = json!(bytes);
        }
    }
    if let Ok(load) = System::load_average()
        && (0.0..=1_000_000.0).contains(&load.one)
    {
        stats["load1"] = json!(load.one);
    }
    if let Ok(uptime) = System::uptime()
        && uptime <= 100 * 366 * 86400
    {
        stats["uptimeSecs"] = json!(uptime);
    }
    sample.refresh(&mut stats);
    probes.collect(&mut stats);
    containers::collect(&mut stats);
    smart::collect(&mut stats);
    Ok(json!({"cpu":cpu,"memory":memory,"disk":disk,"stats":stats}))
}

fn run() -> Result<()> {
    let command = env::args().nth(1).unwrap_or_else(|| "run".into());
    let backup = match command.as_str() {
        "run" | "once" | "sample" => None,
        "backup-ok" => Some(json!({"success":true})),
        "backup-failed" => Some(json!({"success":false})),
        _ => return Err("用法 navhub-agent [run|once|sample|backup-ok|backup-failed]"),
    };
    let mut system = System::new().map_err(|_| "系统不受支持")?;
    let mut sample = backup.is_none().then(rates::Sample::read);
    let mut probes = probes::Monitor::default();
    if backup.is_none() {
        probes = probes::Monitor::load()?;
        system.refresh_cpu_usage();
        thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL.max(Duration::from_secs(1)));
    }
    if command == "sample" {
        println!(
            "{}",
            collect(
                &mut system,
                sample.as_mut().ok_or("未初始化采样")?,
                &mut probes
            )?
        );
        return Ok(());
    }
    let endpoint = destination(&env::var("NAVHUB_URL").map_err(|_| "请设置 NAVHUB_URL")?)?;
    let seconds = env::var("NAVHUB_INTERVAL")
        .unwrap_or_else(|_| "60".into())
        .parse::<u64>()
        .ok()
        .filter(|v| (15..=3600).contains(v))
        .ok_or("上报间隔需要为 15 至 3600 秒")?;
    let client = Client::builder()
        .redirect(Policy::none())
        .no_proxy()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "初始化 HTTP 客户端失败")?;
    loop {
        let data = match &backup {
            Some(value) => value.clone(),
            None => collect(
                &mut system,
                sample.as_mut().ok_or("未初始化采样")?,
                &mut probes,
            )?,
        };
        let result = client
            .post(endpoint.clone())
            .bearer_auth(load_secret()?)
            .json(&data)
            .send();
        let failure = match result {
            Ok(response) if response.status().is_success() => None,
            Ok(response) if response.status().as_u16() == 401 => {
                return Err("令牌已失效或没有权限");
            }
            Ok(response)
                if response.status().is_client_error() && response.status().as_u16() != 429 =>
            {
                return Err("上报被拒绝，请核对设备类型和配置");
            }
            _ => Some("上报失败，请检查网络与服务状态"),
        };
        if command != "run" {
            return failure.map_or(Ok(()), Err);
        }
        if let Some(message) = failure {
            eprintln!("{message}")
        }
        thread::sleep(Duration::from_secs(seconds));
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restrict_endpoint() {
        for url in [
            "http://example.org",
            "https://user:abc@example.org",
            "file:///",
            "http://localhost.example.org",
            "https://example.org?param=1",
            "https://example.org/#hello",
            "https://example.org/x",
        ] {
            assert!(destination(url).is_err());
        }
        assert_eq!(
            destination("https://example.org:8899/").unwrap().as_str(),
            "https://example.org:8899/api/fleet/report"
        );
        assert!(destination("http://127.0.0.1:18093").is_ok());
    }
    #[test]
    fn bounded_percentage() {
        assert!(percentage(0, 0).is_err());
        assert!(percentage(11, 10).is_err());
        assert_eq!(percentage(2, 3).unwrap(), 66.7);
    }
}
