//! Explicit operator-owned endpoints, fixed low frequency and no remote configuration.
use crate::Result;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    env, fs,
    io::Read,
    net::{IpAddr, SocketAddr, TcpStream},
    path::Path,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(1);
const FILE_SIZE: u64 = 8192;
const CONFIG_ERROR: &str = "请检查 NAVHUB_PROBES_FILE 文件、节点名称和单个 IP 目标";

#[derive(Default)]
pub struct Monitor {
    location: Option<Value>,
    nodes: Vec<Node>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "lowercase")]
enum Kind {
    #[default]
    Tcp,
    Icmp,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    name: String,
    address: String,
    #[serde(default)]
    kind: Kind,
}

#[derive(PartialEq)]
enum Target {
    Tcp(SocketAddr),
    Icmp(IpAddr),
}

struct Node {
    name: String,
    target: Target,
    history: VecDeque<Option<Duration>>,
}

impl Monitor {
    pub fn load() -> Result<Self> {
        let mut monitor = Self::default();
        if let Ok(input) = env::var("NAVHUB_LOCATION") {
            monitor.location = Some(location(&input).ok_or("NAVHUB_LOCATION 需要有效的纬度,经度")?);
        }
        if let Some(path) = env::var_os("NAVHUB_PROBES_FILE") {
            let path = Path::new(&path);
            if !path.is_absolute()
                || !fs::symlink_metadata(path).is_ok_and(|m| m.is_file() && m.len() <= FILE_SIZE)
            {
                return Err(CONFIG_ERROR);
            }
            let mut raw = Vec::new();
            fs::File::open(path)
                .map_err(|_| CONFIG_ERROR)?
                .take(FILE_SIZE + 1)
                .read_to_end(&mut raw)
                .map_err(|_| CONFIG_ERROR)?;
            monitor.nodes = nodes(&raw).ok_or(CONFIG_ERROR)?;
        }
        Ok(monitor)
    }

    pub fn collect(&mut self, stats: &mut Value) {
        if let Some(location) = &self.location {
            stats["location"] = location.clone();
        }
        let mut rows = Vec::new();
        for node in &mut self.nodes {
            match node.measure() {
                Ok(sample) => rows.push(node.record(sample)),
                Err(message) => eprintln!("{message}"),
            }
        }
        if !rows.is_empty() {
            stats["probes"] = Value::Array(rows);
        }
    }
}

fn location(raw: &str) -> Option<Value> {
    let (lat, lon) = raw.split_once(',')?;
    let lat = lat.trim().parse::<f64>().ok()?;
    let lon = lon.trim().parse::<f64>().ok()?;
    ((-90.0..=90.0).contains(&lat) && (-180.0..=180.0).contains(&lon))
        .then(|| json!({"lat":lat,"lon":lon}))
}

fn nodes(raw: &[u8]) -> Option<Vec<Node>> {
    if raw.len() as u64 > FILE_SIZE {
        return None;
    }
    let entries: Vec<Entry> = serde_json::from_slice(raw).ok()?;
    if !(1..=8).contains(&entries.len()) {
        return None;
    }
    let mut nodes: Vec<Node> = Vec::new();
    for entry in entries {
        let name = entry.name.trim();
        if name.is_empty() || name.chars().count() > 32 || entry.name.chars().any(char::is_control)
        {
            return None;
        }
        let (ip, target) = match entry.kind {
            Kind::Tcp => {
                let addr = entry.address.parse::<SocketAddr>().ok()?;
                if addr.port() == 0 {
                    return None;
                }
                (addr.ip(), Target::Tcp(addr))
            }
            Kind::Icmp => {
                let ip = entry.address.parse::<IpAddr>().ok()?;
                (ip, Target::Icmp(ip))
            }
        };
        if ip.is_unspecified()
            || ip.is_multicast()
            || matches!(ip,IpAddr::V4(addr) if addr.is_broadcast() || addr.is_link_local())
            || matches!(ip,IpAddr::V6(addr) if addr.is_unicast_link_local() || addr.to_ipv4_mapped().is_some())
            || nodes
                .iter()
                .any(|node| node.name == name || node.target == target)
        {
            return None;
        }
        nodes.push(Node {
            name: name.into(),
            target,
            history: VecDeque::new(),
        });
    }
    Some(nodes)
}

impl Node {
    fn measure(&self) -> Result<Option<Duration>> {
        match self.target {
            Target::Tcp(addr) => {
                let start = Instant::now();
                Ok(TcpStream::connect_timeout(&addr, TIMEOUT)
                    .ok()
                    .map(|_| start.elapsed()))
            }
            Target::Icmp(ip) => echo(ip),
        }
    }

    fn record(&mut self, sample: Option<Duration>) -> Value {
        if self.history.len() == 10 {
            self.history.pop_front();
        }
        self.history
            .push_back(sample.filter(|latency| *latency <= TIMEOUT));
        let received = self.history.iter().flatten().count();
        let kind = match self.target {
            Target::Tcp(_) => "tcp",
            Target::Icmp(_) => "icmp",
        };
        let mut stats =
            json!({"name":self.name, "kind":kind, "sent":self.history.len(), "received":received});
        if received > 0 {
            let seconds: f64 = self
                .history
                .iter()
                .flatten()
                .map(Duration::as_secs_f64)
                .sum();
            stats["latencyMs"] = json!((seconds * 1_000_000. / received as f64).round() / 1000.);
        }
        stats
    }
}

#[cfg(not(target_os = "linux"))]
fn echo(_: IpAddr) -> Result<Option<Duration>> {
    Err("ICMP 仅支持 Linux 的非特权 Ping 套接字")
}

#[cfg(target_os = "linux")]
fn echo(ip: IpAddr) -> Result<Option<Duration>> {
    use socket2::{Domain, Protocol, Socket, Type};
    // Linux ping sockets assign the identifier and checksum. Never open raw sockets.
    let (domain, protocol, request, reply) = match ip {
        IpAddr::V4(_) => (Domain::IPV4, Protocol::ICMPV4, 8, 0),
        IpAddr::V6(_) => (Domain::IPV6, Protocol::ICMPV6, 128, 129),
    };
    let unavailable = "当前环境不支持非特权 ICMP，跳过该目标";
    let mut socket = Socket::new(domain, Type::DGRAM, Some(protocol)).map_err(|_| unavailable)?;
    socket
        .set_read_timeout(Some(TIMEOUT))
        .map_err(|_| unavailable)?;
    socket
        .set_write_timeout(Some(TIMEOUT))
        .map_err(|_| unavailable)?;
    if socket.connect(&SocketAddr::new(ip, 0).into()).is_err() {
        return Ok(None);
    }
    let start = Instant::now();
    let mut response = [0u8; 16];
    let sent = socket.send(&[request, 0, 0, 0, 0, 0, 0, 1]).ok() == Some(8);
    Ok((sent
        && socket.read(&mut response).ok() == Some(8)
        && response[..2] == [reply, 0]
        && response[6..8] == [0, 1])
    .then(|| start.elapsed()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn validates_explicit_single_endpoints_and_coordinates() {
        let valid = json!([
            {"name":"local","address":"127.0.0.1:8443"},
            {"name":"service","address":"[::1]:8080","kind":"tcp"},
            {"name":"host","address":"127.0.0.1","kind":"icmp"}
        ]);
        assert_eq!(nodes(valid.to_string().as_bytes()).unwrap().len(), 3);
        for bad in [
            "",
            "x.example.org:443",
            "127.0.0.1:0",
            "127.0.0.1:1-5",
            "0.0.0.0:443",
            "224.0.0.1:80",
            "[::ffff:169.254.169.254]:80",
            "127.0.0.0/8",
            "[::]:1234",
            "127.0.0.1:80; echo",
        ] {
            let raw = json!([{"name":"a","address":bad}]);
            assert!(nodes(raw.to_string().as_bytes()).is_none());
        }
        for bad in [
            json!([]),
            json!([valid[0], valid[0]]),
            json!([{"name":" ","address":"127.0.0.1:443"}]),
            json!([{"name":"x","address":"127.0.0.1:443","command":"extra"}]),
            json!([{"name":"x","address":"127.0.0.1","kind":"icmp6"}]),
        ] {
            assert!(nodes(bad.to_string().as_bytes()).is_none());
        }
        let too_many: Vec<_> = (1..=9)
            .map(|i| json!({"name":i.to_string(),"address":format!("127.0.0.1:{i}")}))
            .collect();
        assert!(nodes(json!(too_many).to_string().as_bytes()).is_none());
        assert_eq!(location("30.5, -75"), Some(json!({"lat":30.5,"lon":-75.0})));
        for bad in ["nan,1", "1,inf", "1,-181", "91,0", "1,2,3"] {
            assert!(location(bad).is_none());
        }
    }

    #[test]
    fn rolling_window_excludes_failed_timings_and_addresses() {
        let mut node = nodes(br#"[{"name":"test","address":"127.0.0.1:1234"}]"#)
            .unwrap()
            .remove(0);
        assert_eq!(
            node.record(None),
            json!({"name":"test","kind":"tcp","sent":1,"received":0})
        );
        node.record(Some(Duration::from_millis(2)));
        let two = node.record(Some(Duration::from_millis(5)));
        assert_eq!(two["latencyMs"], 3.5);
        assert_eq!(two["sent"], 3);
        assert_eq!(two["received"], 2);
        for _ in 0..9 {
            node.record(None);
        }
        assert_eq!(
            node.record(None),
            json!({"name":"test","kind":"tcp","sent":10,"received":0})
        );
    }

    #[test]
    fn tcp_loopback_only() {
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let node = Node {
            name: "local".into(),
            target: Target::Tcp(server.local_addr().unwrap()),
            history: VecDeque::new(),
        };
        assert!(node.measure().unwrap().is_some());
    }
}
