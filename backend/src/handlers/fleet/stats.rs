//! A complete snapshot replaces the previous one, including missing fields.
//! Never persist raw Docker inspect responses, labels or environment variables.
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stats {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) rx_bps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) tx_bps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    read_bps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    write_bps: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    load1: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) uptime_secs: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) rx_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) tx_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) interface: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) probes: Option<Vec<Probe>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    location: Option<Location>,
    #[serde(skip_serializing_if = "Option::is_none")]
    memory_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    disk_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) docker: Option<Vec<Container>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    drives: Option<Vec<Drive>>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Container {
    pub(super) name: String,
    pub(super) state: State,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) health: Option<Health>,
    #[serde(skip_serializing_if = "Option::is_none")]
    project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    service: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) restart_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    update_available: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cpu: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    memory_bytes: Option<u64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum State {
    Running,
    Paused,
    Exited,
    Restarting,
    Created,
    Dead,
    Removing,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Health {
    Healthy,
    Unhealthy,
    Starting,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Location {
    lat: f64,
    lon: f64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Probe {
    name: String,
    kind: String,
    sent: u8,
    received: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    latency_ms: Option<f64>,
}

impl Stats {
    fn network_valid(&self) -> bool {
        let valid_label =
            |v: &str| !v.is_empty() && v.trim() == v && !v.chars().any(char::is_control);
        let probes = self.probes.as_deref().unwrap_or_default();
        let mut names = HashSet::new();
        self.location
            .as_ref()
            .is_none_or(|l| (-90.0..=90.).contains(&l.lat) && (-180.0..=180.).contains(&l.lon))
            && self
                .interface
                .as_ref()
                .is_none_or(|s| valid_label(s) && s.len() <= 64)
            && [self.rx_bytes, self.tx_bytes]
                .into_iter()
                .flatten()
                .all(|v| v <= MAX_SAFE_INT)
            && probes.len() <= 8
            && probes.iter().all(|p| {
                valid_label(&p.name)
                    && p.name.chars().count() <= 32
                    && names.insert(&p.name)
                    && matches!(p.kind.as_str(), "icmp" | "tcp")
                    && (1..=10).contains(&p.sent)
                    && p.received <= p.sent
                    && match p.latency_ms {
                        None => p.received == 0,
                        Some(ms) => p.received > 0 && (0.0..=60000.).contains(&ms),
                    }
            })
    }
}

const MAX_SAFE_INT: u64 = (1 << 53) - 1;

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

impl Stats {
    pub(super) fn valid(&self) -> bool {
        let containers = self.docker.as_deref().unwrap_or_default();
        let mut names = HashSet::new();
        self.network_valid()
            && self.drives_valid()
            && containers.len() <= 128
            && [self.rx_bps, self.tx_bps, self.read_bps, self.write_bps]
                .into_iter()
                .flatten()
                .all(|v| (0.0..=MAX_SAFE_INT as f64).contains(&v))
            && self.load1.is_none_or(|v| (0.0..=1_000_000.0).contains(&v))
            && self.uptime_secs.is_none_or(|v| v <= 100 * 366 * 86400)
            && [self.memory_bytes, self.disk_bytes]
                .into_iter()
                .flatten()
                .all(|v| v <= MAX_SAFE_INT)
            && containers.iter().all(|c| {
                valid_name(&c.name)
                    && c.project.as_deref().is_none_or(valid_name)
                    && c.service.as_deref().is_none_or(valid_name)
                    && c.image.as_deref().is_none_or(valid_image)
                    && c.restart_count.is_none_or(|n| n <= MAX_SAFE_INT)
                    && names.insert(&c.name)
                    // Docker reports CPU across all cores and can exceed 100%.
                    && c.cpu.is_none_or(|v| (0.0..=1_000_000.0).contains(&v))
                    && c.memory_bytes.is_none_or(|v| v <= MAX_SAFE_INT)
            })
    }
}

// Host aliases only. Never deserialize smartctl output or persist drive identifiers.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Drive {
    name: String,
    protocol: String,
    sampled_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    passed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<i16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hours: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    wear: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    critical_warning: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    media_errors: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spare: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    spare_threshold: Option<u8>,
}

impl Drive {
    fn alarm(&self, now: u64) -> Option<bool> {
        if self.sampled_at > now + 60 || now.saturating_sub(self.sampled_at) > 900 {
            return None;
        }
        if self.critical_warning.is_some_and(|bits| bits != 0) {
            return Some(true);
        }
        self.passed.map(|ok| !ok)
    }
}

impl Stats {
    pub(super) fn drive_alarm(&self) -> Option<bool> {
        let now = time::OffsetDateTime::now_utc().unix_timestamp() as u64;
        let drives = self.drives.as_ref()?;
        let mut status = Some(false);
        for drive in drives {
            match drive.alarm(now) {
                Some(true) => return Some(true),
                Some(false) => (),
                None => status = None,
            }
        }
        status
    }

    fn matching_drives(&self, alarm: bool) -> Vec<String> {
        let now = time::OffsetDateTime::now_utc().unix_timestamp() as u64;
        self.drives
            .iter()
            .flatten()
            .filter(|d| d.alarm(now) == Some(alarm))
            .map(|d| d.name.clone())
            .collect()
    }

    pub(super) fn healthy_drives(&self) -> Vec<String> {
        self.matching_drives(false)
    }

    pub(super) fn failed_drives(&self) -> Vec<String> {
        self.matching_drives(true)
    }

    fn drives_valid(&self) -> bool {
        let Some(drives) = &self.drives else {
            return true;
        };
        let mut names = HashSet::new();
        (1..=32).contains(&drives.len())
            && drives.iter().all(|d| {
                d.name.len() <= 32
                    && valid_name(&d.name)
                    && names.insert(&d.name)
                    && matches!(d.protocol.as_str(), "nvme" | "ata" | "scsi" | "unknown")
                    && (1..=253_402_300_799).contains(&d.sampled_at)
                    && d.temperature.is_none_or(|t| (-60..=200).contains(&t))
                    && [d.hours, d.media_errors]
                        .into_iter()
                        .flatten()
                        .all(|n| n <= MAX_SAFE_INT)
                    && [d.spare, d.spare_threshold]
                        .into_iter()
                        .flatten()
                        .all(|n| n <= 100)
            })
    }
}

#[cfg(test)]
mod disk_tests {
    use super::*;
    use serde_json::{json, Value};
    fn accepts(payload: Value) -> bool {
        serde_json::from_value::<Stats>(json!({"drives":payload})).is_ok_and(|stats| stats.valid())
    }

    #[test]
    fn smart_alarms_require_current_and_conclusive_data() {
        let now = time::OffsetDateTime::now_utc().unix_timestamp();
        let classify =
            |rows: Value| serde_json::from_value::<Stats>(json!({"drives":rows})).unwrap();
        let ok = json!({"name":"a","sampledAt":now,"protocol":"ata","passed":true});
        let unknown = json!({"name":"b","sampledAt":now,"protocol":"unknown"});
        let fail =
            json!({"name":"c","sampledAt":now,"protocol":"nvme","passed":true,"criticalWarning":1});
        assert_eq!(Stats::default().drive_alarm(), None);
        assert_eq!(classify(json!([ok])).drive_alarm(), Some(false));
        assert_eq!(classify(json!([ok, unknown])).drive_alarm(), None);
        let partial = classify(json!([ok, unknown, fail]));
        assert_eq!(partial.drive_alarm(), Some(true));
        assert_eq!(partial.healthy_drives(), ["a"]);
        assert_eq!(partial.failed_drives(), ["c"]);
        for stamp in [now - 901, now + 90] {
            let stale = json!({"name":"d","sampledAt":stamp,"protocol":"scsi","passed":false});
            assert_eq!(classify(json!([stale])).drive_alarm(), None);
        }
    }

    #[test]
    fn disk_health_allows_unknown_but_no_raw_identifiers() {
        let row = json!({"name":"cache","protocol":"nvme","sampledAt":1780286400,
            "passed":false,"wear":102,"temperature":0,"hours":0,"criticalWarning":1,
            "mediaErrors":0,"spare":90,"spareThreshold":10});
        assert!(accepts(
            json!([row,{"name":"backup","protocol":"unknown","sampledAt":1780286400}])
        ));
        assert!(!accepts(json!([row, row])));
        assert!(!accepts(json!([])));
        for (key, value) in [
            ("serialNumber", json!("not-allowed")),
            ("protocol", json!("vendor")),
            ("sampledAt", json!(0)),
            ("name", json!("/dev/sda")),
            ("temperature", json!(201)),
            ("spare", json!(101)),
            ("mediaErrors", json!(1u64 << 53)),
            ("wear", json!(-1)),
            ("passed", json!("true")),
        ] {
            let mut bad = row.clone();
            bad[key] = value;
            assert!(!accepts(json!([bad])));
        }
        let many = (0..33)
            .map(|i| json!({"name":format!("d{i}"),"protocol":"ata","sampledAt":1780286400}))
            .collect::<Vec<_>>();
        assert!(!accepts(json!(many)));
    }
}
