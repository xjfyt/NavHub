use super::*;
use reqwest::header::AUTHORIZATION;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};

fn endpoint(kind: &str, url: &str) -> Endpoint {
    Endpoint {
        id: "media-home".into(),
        label: "影音".into(),
        url: url.into(),
        kind: kind.into(),
        allow_private: false,
        interval_secs: 60,
        token_env: None,
    }
}

fn load(extra: &str) -> AppConfig {
    let toml = format!("{}\n{extra}", include_str!("../../../config.example.toml"));
    ::config::Config::builder()
        .add_source(::config::File::from_str(&toml, ::config::FileFormat::Toml))
        .build()
        .unwrap()
        .try_deserialize()
        .unwrap()
}

#[tokio::test]
async fn old_config_has_no_outbound_targets() {
    let mut cfg = load("");
    cfg.services.validate().unwrap();
    assert!(targets(&cfg).is_empty() && local_hosts(&cfg).is_empty());
    assert!(probe(&cfg, "http://example.org/").await.is_none());
}

#[test]
fn only_public_metadata_leaves_the_probe() {
    let mut cfg = load(
        r#"
        [services]
        local_hosts=["NAV.HOME.ARPA"]
        [[services.targets]]
        id="media-home"
        label="相册"
        kind="immich"
        url="https://photos.home.arpa/api/server/statistics"
        token_env="NAVHUB_SERVICE_PHOTOS"
        allow_private=true
    "#,
    );
    cfg.services.validate().unwrap();
    assert_eq!(local_hosts(&cfg), ["nav.home.arpa"]);
    assert_eq!(
        serde_json::to_value(targets(&cfg)).unwrap(),
        json!([{"id":"media-home","label":"相册","kind":"immich","intervalSecs":60,"tls":true}])
    );
    let duplicate = cfg.services.targets[0].clone();
    cfg.services.targets.push(duplicate);
    assert!(cfg.services.validate().is_err());
    cfg.services.targets.pop();
    cfg.services.targets[0].interval_secs = 1;
    assert!(cfg.services.validate().is_err());
}

#[test]
fn strict_input_and_secret_scope() {
    for (kind, url) in [
        ("http", "http://name:password@example.org/"),
        ("http", "http://@example.org/"),
        ("http", "http://example.org?key=oops"),
        ("http", "https://example.org/#secret"),
        ("https", "http://example.org/"),
        ("http", "file:///etc/passwd"),
        ("tcp", "tcp://example.org"),
        ("tcp", "tcp://example.org:0"),
        ("tcp", "tcp://example.org:8096/health"),
        ("http", "http://127.1"),
        ("tcp", "tcp://127.0.0.1:80"),
        ("http", "http://10.0.0.1"),
        ("immich", "https://example.org/api/server/statistics"),
        ("unknown", "https://example.org"),
    ] {
        assert!(endpoint(kind, url).parse_url().is_none(), "{kind} {url}");
    }
    let mut t = endpoint("kuma", "http://example.org/metrics");
    t.token_env = Some("NAVHUB_SERVICE_KUMA".into());
    assert!(t.parse_url().is_none());
    t.url = "https://example.org/metrics".into();
    assert!(t.parse_url().is_some());
    t.token_env = Some("NAVHUB__DATABASE__PASSWORD".into());
    assert!(t.parse_url().is_none());
    let mut private = endpoint("tcp", "tcp://192.168.1.2:8096");
    private.allow_private = true;
    assert!(private.parse_url().is_some());
}

#[test]
fn private_opt_in_is_not_a_bypass_for_reserved_networks() {
    for ip in [
        "127.0.0.1",
        "0.0.0.0",
        "100.100.100.200",
        "169.254.169.254",
        "168.63.129.16",
        "198.18.0.3",
        "::1",
        "fe80::1",
        "fd00:ec2::254",
        "::ffff:10.0.0.2",
        "64:ff9b::7f00:1",
        "2001:db8::1",
        "2002:7f00:1::",
        "ff00::1",
    ] {
        assert!(!allowed(ip.parse().unwrap(), true), "{ip}");
    }
    for ip in ["10.0.0.1", "172.20.0.2", "192.168.1.5", "fd12:3456::1"] {
        let ip = ip.parse().unwrap();
        assert!(!allowed(ip, false));
        assert!(allowed(ip, true));
    }
    for ip in ["8.8.8.8", "2606:4700:4700::1111"] {
        assert!(allowed(ip.parse().unwrap(), false));
    }
}

#[test]
fn secrets_are_sensitive_headers_only() {
    let build = || Client::new().get("https://example.org/");
    let secret = "dummy-api-key";
    for (kind, name) in [("immich", "x-api-key"), ("kuma", AUTHORIZATION.as_str())] {
        let req = adapters::authorize(build(), kind, secret)
            .unwrap()
            .build()
            .unwrap();
        let header = &req.headers()[name];
        assert!(header.is_sensitive());
        assert!(!format!("{req:?}").contains(header.to_str().unwrap()));
        assert!(!req.url().as_str().contains(secret));
    }
    assert!(adapters::authorize(build(), "http", secret).is_none());
    assert!(adapters::authorize(build(), "immich", "a\nb").is_none());
}

#[test]
fn adapters_only_expose_approved_values() {
    let kuma = br#"# HELP monitor_status ...
monitor_status{monitor_name="foo", monitor_url="http://private/"} 1
monitor_status{monitor_name="a } b"} 0 1700000000
monitor_status{monitor_name="c"} 3
monitor_status{monitor_name="d"} 2
monitor_response_time{} 420
"#;
    assert_eq!(
        adapters::parse("kuma", kuma).unwrap(),
        json!({"监控总数":"4","在线":"1","离线":"1","待定":"1","维护":"1"})
    );
    assert!(adapters::parse("kuma", b"monitor_status{} 5").is_none());
    assert_eq!(adapters::parse("immich",br#"{"photos":15,"videos":10,"usage":1073741824,"usageByUser":[{"userName":"secret"}]}"#).unwrap(),
        json!({"照片":"15","视频":"10","已用空间":"1.00 GiB"}));
    assert_eq!(
        adapters::parse("jellyfin", br#"{"Version":"10.10.3-rc.1","Id":"secret"}"#).unwrap(),
        json!({"版本":"10.10.3"})
    );
    assert!(adapters::parse("jellyfin", br#"{"Version":"secret"}"#).is_none());
    assert!(adapters::parse("immich", b"{}").is_none());
}

async fn fixture(kind: &str, response: &'static str) -> Reading {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut buf = [0u8; 1024];
        let n = stream.read(&mut buf).await.unwrap();
        assert!(buf[..n].starts_with(b"GET /health HTTP/"));
        stream.write_all(response.as_bytes()).await.unwrap();
        stream.shutdown().await.unwrap();
    });
    let t = endpoint(
        kind,
        &format!("http://fixture.invalid:{}/health", addr.port()),
    );
    // Pass only this test server's pinned socket to the transport. The production
    // guard remains active for all checks through run(), including loopback.
    let result = timeout(DEADLINE, http(&t, t.parse_url().unwrap(), &[addr]))
        .await
        .unwrap();
    server.await.unwrap();
    result
}

#[tokio::test]
async fn pin_dns_and_do_not_follow_redirects() {
    let ok = fixture("http", "HTTP/1.1 204 No Content\r\n\r\n").await;
    assert_eq!(ok.state, "up");
    assert_eq!(ok.http_status, Some(204));
    assert_eq!(ok.cert_days, None);
    let redirect = fixture(
        "http",
        "HTTP/1.1 302 Found\r\nLocation: /private\r\nContent-Length: 0\r\n\r\n",
    )
    .await;
    assert_eq!(redirect.state, "down");
    assert_eq!(redirect.http_status, Some(302));
    assert!(!redirect.reason.contains("/private"));
    let forbidden = fixture("kuma", "HTTP/1.1 403 Forbidden\r\n\r\n").await;
    assert_eq!(forbidden.state, "unknown");
    assert_eq!(forbidden.http_status, Some(403));
}

#[tokio::test]
async fn oversized_or_invalid_bodies_do_not_report_outages() {
    let large = fixture("kuma", "HTTP/1.1 200 OK\r\nContent-Length: 524289\r\n\r\n").await;
    assert_eq!(large.state, "unknown");
    assert!(large.reason.contains("512 KiB"));
    let malformed = fixture("jellyfin", "HTTP/1.1 200 OK\r\n\r\nsecret").await;
    assert_eq!(malformed.state, "unknown");
    assert!(!format!("{malformed:?}").contains("secret"));
    let valid = fixture(
        "jellyfin",
        "HTTP/1.1 200 OK\r\n\r\n{\"Version\":\"10.11.0\"}",
    )
    .await;
    assert_eq!(valid.metrics, json!({"版本":"10.11.0"}));
}

#[tokio::test]
async fn tcp_handshake_and_loopback_guard() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    assert_eq!(tcp(&[addr]).await.state, "up");
    let t = endpoint("tcp", "tcp://localhost:1234");
    assert_eq!(run(&t).await.state, "unknown");
}

#[test]
fn sample_identity_distinguishes_replaced_endpoints_but_allows_secret_rotation() {
    let mut t = endpoint("kuma", "https://metrics.home.arpa/metrics");
    t.token_env = Some("NAVHUB_SERVICE_METRICS".into());
    let identity = Target::from(&t).identity;
    assert_eq!(identity.len(), 64);
    t.label = "状态".into();
    t.token_env = Some("NAVHUB_SERVICE_METRICS_ROTATED".into());
    assert_eq!(Target::from(&t).identity, identity);
    t.url = "https://metrics-alt.home.arpa/metrics".into();
    assert_ne!(Target::from(&t).identity, identity);
}

#[test]
fn connector_metrics_are_strict_aggregate_values() {
    let parse = |kind, data| adapters::parse(kind, &serde_json::to_vec(&data).unwrap()).unwrap();
    let pve = parse(
        "proxmox",
        json!({"data":[{"type":"node","status":"online","name":"private"},{"type":"qemu","status":"running"},{"type":"lxc","status":"stopped"},{"type":"storage"}]}),
    );
    assert_eq!(
        pve,
        json!({"在线节点":"1 / 1","运行中虚拟机":"1 / 1","运行中容器":"0 / 1"})
    );
    let beszel = parse(
        "beszel",
        json!({"totalItems":4,"items":[{"status":"up","host":"private"},{"status":"down"},{"status":"paused"},{"status":"pending"}]}),
    );
    assert_eq!(
        beszel,
        json!({"系统":"4","在线":"1","离线":"1","已暂停":"1","待接入":"1"})
    );
    let prom = parse(
        "prometheus",
        json!({"status":"success","data":{"activeTargets":[{"health":"up","labels":{"secret":"private"}},{"health":"down"},{"health":"unknown"}]}}),
    );
    assert_eq!(
        prom,
        json!({"活跃目标":"3","可用":"1","不可用":"1","未知":"1"})
    );
    let disk = parse(
        "glances",
        json!([{"percent":91.2,"mnt_point":"/private"},{"percent":5.9}]),
    );
    assert_eq!(
        disk,
        json!({"文件系统":"2","最高使用率":"91.2%","使用率达 90%":"1"})
    );
    let transfer = parse(
        "qbittorrent",
        json!({"dl_info_speed":1048576,"up_info_speed":1536,"dl_info_data":1073741824,"up_info_data":0,"name":"private"}),
    );
    assert_eq!(
        transfer,
        json!({"下载速率":"1.00 MiB/s","上传速率":"1.5 KiB/s","本次下载":"1.00 GiB","本次上传":"0.00 GiB"})
    );
    let sync = parse(
        "syncthing",
        json!({"alloc":1048576,"uptime":3610,"goroutines":35,"myID":"private"}),
    );
    assert_eq!(
        sync,
        json!({"已运行":"1 小时","分配内存":"1.0 MiB","协程":"35"})
    );
    for (kind, data) in [
        (
            "prometheus",
            json!({"status":"error","data":{"activeTargets":[]}}),
        ),
        ("beszel", json!({"totalItems":2,"items":[{"status":"up"}]})),
        ("glances", json!([{"percent":105}])),
        ("proxmox", json!({"data":[{"type":"node"}]})),
        ("syncthing", json!({"alloc":"-1"})),
        ("qbittorrent", json!({})),
    ] {
        assert!(adapters::parse(kind, &serde_json::to_vec(&data).unwrap()).is_none());
    }
}

#[test]
fn connector_auth_requires_secure_target_and_never_uses_query_tokens() {
    for (kind, required, key, value) in [
        (
            "proxmox",
            true,
            "authorization",
            "PVEAPIToken=ui@pve!read=secret",
        ),
        ("beszel", true, "authorization", "secret"),
        ("glances", false, "authorization", "Bearer secret"),
        ("prometheus", false, "authorization", "Bearer secret"),
        ("qbittorrent", true, "authorization", "Bearer secret"),
        ("syncthing", true, "x-api-key", "secret"),
    ] {
        let mut t = endpoint(kind, "https://metrics.example.org/status");
        assert_eq!(t.parse_url().is_none(), required);
        t.token_env = Some("NAVHUB_SERVICE_SECRET".into());
        let url = t.parse_url().unwrap();
        let token = if kind == "proxmox" {
            "ui@pve!read=secret"
        } else {
            "secret"
        };
        let req = adapters::authorize(Client::new().get(url), kind, token)
            .unwrap()
            .build()
            .unwrap();
        assert_eq!(req.headers()[key], value);
        assert!(req.headers()[key].is_sensitive());
        assert!(!format!("{req:?}").contains("secret"));
        t.url = "http://metrics.example.org/status".into();
        assert!(t.parse_url().is_none());
    }
}

#[tokio::test]
async fn new_adapters_handle_local_http_with_no_credentials() {
    let read = fixture("glances", "HTTP/1.1 200 OK\r\n\r\n[{\"percent\":96.2}]").await;
    assert_eq!(read.metrics["最高使用率"], "96.2%");
    let read = fixture(
        "prometheus",
        "HTTP/1.1 200 OK\r\n\r\n{\"status\":\"success\",\"data\":{\"activeTargets\":[]}}",
    )
    .await;
    assert_eq!(read.metrics["活跃目标"], "0");
}

#[tokio::test]
async fn public_app_probes_verify_the_body_and_only_publish_approved_fields() {
    for (kind, reply, expected) in [
        (
            "headscale",
            "HTTP/1.1 200 OK\r\n\r\n{\"status\":\"pass\"}",
            json!({"数据库连接":"正常"}),
        ),
        (
            "outline",
            "HTTP/1.1 200 OK\r\n\r\nOK\n",
            json!({"健康检查":"通过"}),
        ),
        (
            "navhub",
            "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n",
            json!({"服务":"已就绪"}),
        ),
        (
            "openlist",
            concat!(
                "HTTP/1.1 200 OK\r\n\r\n",
                r#"{"code":200,"data":{"site_title":"private","version":"v4.2.9 (Commit: private) - Frontend: v4.2.9"}}"#
            ),
            json!({"版本":"4.2.9"}),
        ),
        (
            "casdoor",
            concat!(
                "HTTP/1.1 200 OK\r\n\r\n",
                r#"{"issuer":"https://private.example.org","authorization_endpoint":"https://private.example.org/authorize","jwks_uri":"https://private.example.org/keys","response_types_supported":["code","id_token"]}"#
            ),
            json!({"OIDC 发现":"可用","响应类型":"2"}),
        ),
    ] {
        let actual = fixture(kind, reply).await;
        assert_eq!(actual.state, "up", "{kind}");
        assert_eq!(actual.metrics, expected, "{kind}");
        assert!(!format!("{actual:?}").contains("private"));

        let fallback = fixture(kind, "HTTP/1.1 200 OK\r\n\r\n<html>private</html>").await;
        assert_eq!(fallback.state, "unknown", "{kind}");
        assert!(!format!("{fallback:?}").contains("private"));

        let mut t = endpoint(kind, "https://example.org/health");
        assert!(t.parse_url().is_some());
        t.token_env = Some("NAVHUB_SERVICE_SECRET".into());
        assert!(t.parse_url().is_none());
    }
    assert_eq!(
        fixture("navhub", "HTTP/1.1 204 No Content\r\n\r\n")
            .await
            .state,
        "unknown"
    );
    assert_eq!(
        fixture("navhub", "HTTP/1.1 503 Service Unavailable\r\n\r\n")
            .await
            .state,
        "down"
    );
}

#[test]
fn public_app_probes_reject_incomplete_and_unsuccessful_documents() {
    assert!(adapters::parse("headscale", br#"{"status":"fail"}"#).is_none());
    assert!(adapters::parse("openlist", br#"{"code":403,"data":{"version":"v4.2.3"}}"#).is_none());
    assert!(adapters::parse(
        "openlist",
        br#"{"code":200,"data":{"version":"v4.private"}}"#
    )
    .is_none());
    assert!(adapters::parse("casdoor", br#"{"issuer":"https://example.org"}"#).is_none());
    assert!(adapters::parse("outline", b"NOT OK").is_none());
}

#[test]
fn database_exporters_only_return_aggregate_numbers() {
    let pg = br#"# HELP pg_up ...
pg_up 1
pg_exporter_last_scrape_error 0
pg_settings_max_connections 100
pg_stat_database_numbackends{datname="private } database"} 5
pg_stat_database_numbackends{datname="second"} 2
pg_stat_database_deadlocks{datname="second"} 0
pg_database_size_bytes{datname="second"} 1.048576e+06
pg_database_size_bytes{datname="first"} 1048576
pg_stat_activity_count{query="private"} 1
"#;
    assert_eq!(
        exporters::parse("postgres", pg).unwrap(),
        json!({"当前连接":"7","连接上限":"100","数据库占用":"2.00 MiB","累计死锁":"0"})
    );
    let redis = br#"redis_up 1
redis_connected_clients 3
redis_blocked_clients 0
redis_memory_used_bytes 1024
redis_db_keys{db="db0"} 3
redis_db_keys{db="db1"} 5
redis_evicted_keys_total 1234 1700000000000
redis_key_size{key="private"} 1
"#;
    assert_eq!(
        exporters::parse("redis", redis).unwrap(),
        json!({"客户端":"3","阻塞客户端":"0","已用内存":"1.00 KiB","键总数":"8","累计淘汰":"1234"})
    );
}

#[test]
fn rustfs_reports_quorum_and_rejects_duplicate_cluster_series() {
    let ready =
        br#"{"ready":true,"service":"rustfs-endpoint","status":"ok","version":"1.0.7-private",
        "details":{"storage":{"readQuorum":true,"writeQuorum":false,"missingDrives":["private"]},
                   "lock":{"ready":true},"iam":{"ready":true}}}"#;
    assert_eq!(
        exporters::parse("rustfs", ready).unwrap(),
        json!({"存储服务":"已就绪","版本":"1.0.7","读取仲裁":"正常","写入仲裁":"未就绪","锁服务":"正常","身份服务":"正常"})
    );
    let metrics = br#"rustfs_runtime_readiness_ready{job="private"} 1
rustfs_cluster_capacity_used_bytes{instance="private"} 1073741824
rustfs_cluster_health_drives_online_count 1
rustfs_cluster_usage_objects_count 0
"#;
    assert_eq!(
        exporters::parse("rustfs", metrics).unwrap(),
        json!({"磁盘占用":"1.00 GiB","在线磁盘":"1","对象数":"0"})
    );
    for (kind,data) in [
        ("rustfs","rustfs_cluster_capacity_used_bytes{instance=\"a\"} 10\nrustfs_cluster_capacity_used_bytes{instance=\"b\"} 20"),
        ("rustfs","rustfs_runtime_readiness_ready 0\nrustfs_cluster_capacity_used_bytes 10"),
        ("rustfs",r#"{"ready":true,"status":"ok"}"#),
        ("postgres","pg_up 1\npg_settings_max_connections NaN"),
        ("postgres","pg_up 1\npg_settings_max_connections +Inf"),
        ("postgres","pg_up 1\npg_exporter_last_scrape_error 1\npg_settings_max_connections 1"),
        ("redis","redis_up 1\nredis_connected_clients -1"),
        ("redis","redis_up 1\nredis_connected_clients 3.5"),
        ("redis","redis_up 1\nredis_db_keys{db=\"db0\"} 2\nredis_db_keys{db=\"db0\"} 3"),
        ("redis","redis_connected_clients 2"),
        ("redis","redis_up 1\nredis_memory_used_bytes 9007199254740992"),
    ] {
        assert!(exporters::parse(kind,data.as_bytes()).is_err());
    }
}

#[tokio::test]
async fn exporters_support_https_bearer_proxies_and_handle_http_200_backend_failure() {
    for kind in ["postgres", "redis", "rustfs"] {
        let mut t = endpoint(kind, "http://collector:8889/metrics");
        assert!(t.parse_url().is_some());
        t.token_env = Some("NAVHUB_SERVICE_PROXY".into());
        assert!(t.parse_url().is_none());
        t.url = "https://collector.example.org/metrics".into();
        let request =
            adapters::authorize(Client::new().get(t.parse_url().unwrap()), kind, "secret")
                .unwrap()
                .build()
                .unwrap();
        assert!(request.headers()[AUTHORIZATION].is_sensitive());
        assert_eq!(request.headers()[AUTHORIZATION], "Bearer secret");
        assert_eq!(
            fixture(kind, "HTTP/1.1 401 Unauthorized\r\n\r\n")
                .await
                .state,
            "unknown"
        );
    }
    for (kind, reply) in [
        ("postgres","HTTP/1.1 200 OK\r\n\r\npg_up 0\npg_exporter_last_scrape_error 1\n"),
        ("redis","HTTP/1.1 200 OK\r\n\r\nredis_up 0\nredis_exporter_last_scrape_error{err=\"private\"} 1\n"),
    ] {
        let sample=fixture(kind,reply).await;
        assert_eq!(sample.state,"unknown");
        assert!(sample.reason.contains("只读权限"));
        assert!(!format!("{sample:?}").contains("private"));
    }
}
