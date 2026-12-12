//! Linux counters use a monotonic sample interval. Only a single interface is named.
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    env, fs,
    time::{Duration, Instant},
};

type Counters = BTreeMap<String, [u64; 2]>;

pub struct Sample {
    time: Instant,
    network: Option<Counters>,
    disks: Option<Counters>,
}

impl Sample {
    pub fn read() -> Self {
        Self {
            time: Instant::now(),
            network: fs::read_to_string("/proc/net/dev")
                .ok()
                .and_then(|text| network(&text, env::var("NAVHUB_NETWORK").ok().as_deref())),
            disks: disks(),
        }
    }

    pub fn refresh(&mut self, stats: &mut Value) {
        let current = Self::read();
        let elapsed = current.time.duration_since(self.time);
        for (before, after, keys) in [
            (&self.network, &current.network, ["rxBps", "txBps"]),
            (&self.disks, &current.disks, ["readBps", "writeBps"]),
        ] {
            if let (Some(old), Some(new)) = (before, after)
                && let Some(rates) = delta(old, new, elapsed)
            {
                for (key, rate) in keys.into_iter().zip(rates) {
                    if rate <= super::MAX_SAFE as f64 {
                        stats[key] = json!(rate.round() as u64);
                    }
                }
            }
        }
        if let Some(counters) = &current.network {
            totals(counters, stats);
        }
        *self = current;
    }
}

fn totals(counters: &Counters, stats: &mut Value) {
    let Some(name) = counters.keys().next() else {
        return;
    };
    if counters.len() > 1 {
        // FNV-1a over sorted, NUL-delimited names. A set change starts a
        // new billing baseline even when both summed byte counters increased.
        let tag = counters
            .keys()
            .flat_map(|k| k.bytes().chain([0]))
            .fold(0xcbf29ce484222325u64, |hash, byte| {
                (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3)
            });
        stats["interface"] = json!(format!("aggregate-{tag:016x}"));
    } else if name.len() <= 64
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_.-".contains(&c))
    {
        stats["interface"] = json!(name);
    }
    for (idx, key) in ["rxBytes", "txBytes"].into_iter().enumerate() {
        if let Some(bytes) = counters
            .values()
            .try_fold(0_u64, |sum, row| sum.checked_add(row[idx]))
            && bytes <= super::MAX_SAFE
        {
            stats[key] = json!(bytes);
        }
    }
}

fn delta(old: &Counters, new: &Counters, elapsed: Duration) -> Option<[f64; 2]> {
    if elapsed.is_zero() || old.is_empty() || old.len() != new.len() {
        return None;
    }
    let mut sum = [0_u64; 2];
    for (name, current) in new {
        let prev = old.get(name)?;
        for i in 0..2 {
            sum[i] = sum[i].checked_add(current[i].checked_sub(prev[i])?)?;
        }
    }
    Some(sum.map(|bytes| bytes as f64 / elapsed.as_secs_f64()))
}

fn network(text: &str, selected: Option<&str>) -> Option<Counters> {
    let mut result = Counters::new();
    for line in text.lines().skip(2) {
        let (name, values) = line.rsplit_once(':')?;
        let name = name.trim();
        let include = match selected {
            Some(interfaces) => interfaces.split(',').any(|item| item.trim() == name),
            None => {
                name != "lo"
                    && !["veth", "docker", "br-", "virbr", "tailscale", "tun", "wg"]
                        .iter()
                        .any(|prefix| name.starts_with(prefix))
            }
        };
        if include {
            let mut fields = values.split_whitespace();
            result.insert(
                name.into(),
                [fields.next()?.parse().ok()?, fields.nth(7)?.parse().ok()?],
            );
        }
    }
    if selected.is_some_and(|names| {
        names
            .split(',')
            .any(|name| !result.contains_key(name.trim()))
    }) {
        return None;
    }
    Some(result)
}

fn disk_bytes(text: &str) -> Option<[u64; 2]> {
    // Fields 3 and 7 count sectors of 512 bytes regardless of physical block size.
    let mut fields = text.split_whitespace();
    let read = fields.nth(2)?.parse::<u64>().ok()?.checked_mul(512)?;
    let written = fields.nth(3)?.parse::<u64>().ok()?.checked_mul(512)?;
    Some([read, written])
}

fn disks() -> Option<Counters> {
    let mut result = Counters::new();
    for entry in fs::read_dir("/sys/block").ok()? {
        let entry = entry.ok()?;
        let name = entry.file_name().into_string().ok()?;
        // Count whole backing devices once, skipping virtual drives and stacked volumes.
        if ["loop", "ram", "zram", "sr", "dm-", "md"]
            .iter()
            .any(|prefix| name.starts_with(prefix))
            || fs::read_dir(entry.path().join("slaves"))
                .ok()?
                .next()
                .is_some()
        {
            continue;
        }
        let raw = fs::read_to_string(entry.path().join("stat")).ok()?;
        result.insert(name, disk_bytes(&raw)?);
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_interfaces_and_checks_directions() {
        let text = "header\nheader\nlo: 1 2 3 4 5 6 7 8 9\neth0: 15 0 0 0 0 0 0 0 20 0\nveth123: 2 0 0 0 0 0 0 0 9";
        let got = network(text, None).unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got["eth0"], [15, 20]);
        assert_eq!(network(text, Some("lo, eth0")).unwrap().len(), 2);
        assert!(network(text, Some("eth1")).is_none());
        assert!(network("h\nh\neth0: 2", None).is_none());
    }

    #[test]
    fn rates_use_elapsed_time_and_omit_resets_and_hotplug() {
        let old = Counters::from([("a".into(), [10, 20]), ("b".into(), [2, 5])]);
        let mut next = Counters::from([("a".into(), [20, 40]), ("b".into(), [3, 6])]);
        let period = Duration::from_secs(2);
        assert_eq!(delta(&old, &next, period), Some([5.5, 10.5]));
        assert_eq!(delta(&old, &old, period), Some([0., 0.]));
        assert!(delta(&old, &next, Duration::ZERO).is_none());
        assert!(delta(&next, &old, period).is_none());
        next.remove("b");
        assert!(delta(&old, &next, period).is_none());
        assert!(delta(&Counters::new(), &Counters::new(), period).is_none());
    }

    #[test]
    fn network_totals_preserve_real_zero_and_omit_unrepresentable_values() {
        let mut counters = Counters::new();
        let mut stats = json!({});
        totals(&counters, &mut stats);
        assert_eq!(stats, json!({}));
        counters.insert("eth0".into(), [123, 0]);
        totals(&counters, &mut stats);
        assert_eq!(stats, json!({"interface":"eth0","rxBytes":123,"txBytes":0}));
        counters.insert("eth1".into(), [3, 4]);
        totals(&counters, &mut stats);
        let tag = stats["interface"].clone();
        assert_eq!(stats, json!({"interface":tag,"rxBytes":126,"txBytes":4}));
        counters.insert("eth1".into(), [99, 100]);
        totals(&counters, &mut stats);
        assert_eq!(tag, stats["interface"]);
        counters.remove("eth1");
        counters.insert("eth3".into(), [99, 100]);
        totals(&counters, &mut stats);
        assert_ne!(tag, stats["interface"]);
        counters.insert("eth2".into(), [u64::MAX, super::super::MAX_SAFE]);
        stats = json!({});
        totals(&counters, &mut stats);
        assert!(stats.get("rxBytes").is_none() && stats.get("txBytes").is_none());
    }

    #[test]
    fn disk_counters_are_bytes() {
        assert_eq!(disk_bytes("1 2 3 4 5 6 7 8"), Some([1536, 3584]));
        assert!(disk_bytes("1 2 3").is_none());
        assert!(disk_bytes("1 2 18446744073709551615 4 5 6 7").is_none());
    }
}
