use super::*;
use crate::models::Role;
use events::{ingest, prune, scan, Report};
use serde_json::{json, Value};
use sqlx::Executor;

fn host(cpu: f32) -> Report {
    Report::Host {
        cpu,
        memory: 50.,
        disk: 12.,
        stats: Default::default(),
    }
}
#[test]
fn typed_reports_validate_data_and_credentials() {
    assert_eq!(host(80.).status("host", 80).unwrap(), "warning");
    assert_eq!(host(60.).status("host", 80).unwrap(), "ok");
    assert!(host(f32::NAN).status("host", 80).is_err());
    assert!(host(100.5).status("host", 80).is_err());
    assert!(host(0.).status("backup", 80).is_err());
    assert!(serde_json::from_str::<Report>(r#"{"success":true,"id":"test"}"#).is_err());
    assert!(
        serde_json::from_str::<Report>(r#"{"cpu":2,"memory":23,"disk":25,"success":true}"#)
            .is_err()
    );
    assert!(serde_json::from_str::<Report>(r#"{"success":true}"#).is_ok());
    let key = issue();
    assert_eq!(key.len(), 64);
    assert_ne!(key, issue());
    assert_ne!(hex::encode(digest(&key)), key);
}

fn extended(stats: Value) -> Result<Report, serde_json::Error> {
    serde_json::from_value(json!({"cpu":95,"memory":40,"disk":60,"stats":stats}))
}

#[test]
fn host_stats_are_optional_bounded_and_do_not_accept_raw_docker_metadata() {
    let legacy = serde_json::from_str::<Report>(r#"{"cpu":0,"memory":0,"disk":0}"#).unwrap();
    assert_eq!(legacy.status("host", 90).unwrap(), "ok");
    assert!(serde_json::from_str::<Report>(r#"{"success":true,"stats":{}}"#).is_err());
    let containers = |n| {
        (0..n).map(|i| json!({"name":format!("db-{i}"), "state":"running","health":"healthy","cpu":250.2})).collect::<Vec<_>>()
    };
    assert_eq!(
        extended(json!({"docker":containers(128)}))
            .unwrap()
            .status("host", 90)
            .unwrap(),
        "warning"
    );
    for stats in [
        json!({"docker":containers(129)}),
        json!({"docker":[{"name":"db","state":"running"},{"name":"db","state":"dead"}]}),
        json!({"docker":[{"name":"db","state":"running","health":"ok"}]}),
        json!({"docker":[{"name":"db","state":"running","env":["private"]}]}),
        json!({"docker":[{"name":"db","state":"unsupported"}]}),
        json!({"docker":[{"name":"a/b","state":"running"}]}),
        json!({"docker":[{"name":"svc","state":"running","cpu":-0.1}]}),
        json!({"docker":[{"name":"x".repeat(129),"state":"dead"}]}),
        json!({"rxBps":-1}),
        json!({"txBps":1e80}),
        json!({"load1":-1}),
        json!({"memoryBytes":-1}),
        json!({"diskBytes":1u64<<53}),
        json!({"uptimeSecs":1.5}),
        json!({"writeBps":-1}),
    ] {
        assert!(extended(stats)
            .ok()
            .is_none_or(|r| r.status("host", 90).is_err()));
    }
}

#[tokio::test]
#[ignore = "requires a local NAVHUB_SERVICES_TEST_URL"]
async fn postgres_fleet_lifecycle() -> anyhow::Result<()> {
    crate::handlers::service_test::isolated(run).await
}

async fn age(pg: &PgPool) -> anyhow::Result<()> {
    sqlx::query(
        "UPDATE fleet_devices SET last_seen=now()-interval '1 hour',due_at=now()-interval '30 min'",
    )
    .execute(pg)
    .await?;
    Ok(())
}
async fn run(pg: &PgPool) -> anyhow::Result<()> {
    for m in sqlx::migrate!().iter().filter(|m| m.version <= 39) {
        pg.execute(m.sql.clone()).await?;
    }
    let mut a = SessionUser {
        id: Uuid::new_v4(),
        role: Role::User,
        username: "test".into(),
        email: "a@b.test".into(),
    };
    let registration = |kind: &str| Registration {
        name: "node".into(),
        kind: kind.into(),
        deadline_secs: 180,
        threshold: 90,
    };
    assert!(register(pg, &a, registration("host")).await.is_err());
    a.role = Role::Admin;
    sqlx::query("INSERT INTO users(id,username,email,role) VALUES ($1,'test','a@b.test','admin')")
        .bind(a.id)
        .execute(pg)
        .await?;
    let b = SessionUser {
        id: Uuid::new_v4(),
        role: Role::Superadmin,
        username: "other".into(),
        email: "other@example.test".into(),
    };
    let hostkey = register(pg, &a, registration("host")).await?;
    let token = &hostkey.token;
    let id = hostkey.id;
    // An existing device and its history must survive the additive migration.
    sqlx::query("INSERT INTO fleet_samples(device_id,sampled_at,cpu,memory,disk)
      SELECT $1,now()-interval '48 hours'+n*interval '1 minute',n,10,20 FROM generate_series(1,35) n")
        .bind(id).execute(pg).await?;
    for m in sqlx::migrate!().iter().filter(|m| m.version >= 40) {
        pg.execute(m.sql.clone()).await?;
    }
    let old = summary(pg, &a).await?;
    assert_eq!(old.devices[0].stats, json!({}));
    assert_eq!(old.devices[0].cpu, Some(35.));
    let recent = old.devices[0].recent.as_array().unwrap();
    assert_eq!(recent.len(), 30);
    assert_eq!(recent[0]["cpu"], 6);
    assert_eq!(recent[29]["cpu"], 35);
    assert_eq!(
        recent[29]["at"].as_i64().unwrap() - recent[0]["at"].as_i64().unwrap(),
        29 * 60
    );
    assert!(recent[29]["rxBps"].is_null());
    assert!(matches!(
        ingest(pg, "bad", host(1.)).await,
        Err(AppError::Unauthorized)
    ));
    assert!(ingest(pg, token, Report::Backup { success: false })
        .await
        .is_err());
    let stats = json!({"rxBps":42.5,"txBps":0.0,"diskBytes":256,"readBps":12.5,"load1":0.5,"uptimeSecs":91,
      "docker":[{"name":"db-1","state":"running","health":"healthy","cpu":350.5,"memoryBytes":2048}]});
    assert_eq!(
        ingest(pg, token, extended(stats.clone())?).await?,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        ingest(pg, token, host(95.)).await?,
        StatusCode::TOO_MANY_REQUESTS
    );
    let rich = summary(pg, &a).await?;
    assert_eq!(rich.devices[0].stats["docker"], stats["docker"]);
    assert_eq!(rich.devices[0].stats["uptimeSecs"], 91);
    assert!(rich.devices[0].stats.get("writeBps").is_none());
    assert!(summary(pg, &b).await?.devices.is_empty());
    age(pg).await?;
    ingest(pg, token, host(91.)).await?;
    assert_eq!(trend(pg, &a, id).await?[0].cpu, 93.);
    assert!(trend(pg, &b, id).await?.is_empty());
    assert!(summary(pg, &b).await?.devices.is_empty());
    assert!(change(pg, &b, id, Change::Remove).await.is_err());
    let dash = summary(pg, &a).await?;
    assert_eq!(dash.devices[0].stats, json!({}));
    assert_eq!(dash.devices[0].recent[28]["rxBps"], 42.5);
    assert_eq!(dash.devices[0].recent[28]["txBps"], 0);
    assert!(dash.devices[0].recent[29]["rxBps"].is_null());
    assert!(!dash.devices[0].recent.to_string().contains("docker"));
    assert_eq!(dash.events.len(), 1);
    assert!(!serde_json::to_string(&dash)?.contains(token));
    let count =
        || sqlx::query_scalar::<_, i64>("SELECT count(*) FROM system_messages").fetch_one(pg);
    assert_eq!(count().await?, 1);
    age(pg).await?;
    ingest(pg, token, host(40.)).await?;
    assert!(summary(pg, &a).await?.events[0].ended_at.is_some());
    assert_eq!(count().await?, 2);
    change(pg, &a, id, Change::Mute(60)).await?;
    age(pg).await?;
    let (x, y) = tokio::join!(scan(pg), scan(pg));
    x?;
    y?;
    let dash = summary(pg, &a).await?;
    assert_eq!(dash.events.len(), 2);
    assert_eq!(dash.devices[0].state, "overdue");
    assert!(dash.events[0].muted);
    let fresh = issue();
    change(pg, &a, id, Change::Rotate(&fresh)).await?;
    assert!(matches!(
        ingest(pg, token, host(5.)).await,
        Err(AppError::Unauthorized)
    ));
    ingest(pg, &fresh, host(1.)).await?;
    assert_eq!(count().await?, 2);
    change(pg, &a, id, Change::Remove).await?;
    assert!(ingest(pg, &fresh, host(1.)).await.is_err());
    assert!(summary(pg, &a).await?.events.is_empty());
    let backup = register(pg, &a, registration("backup")).await?;
    assert_eq!(summary(pg, &a).await?.devices[0].recent, json!([]));
    ingest(pg, &backup.token, Report::Backup { success: false }).await?;
    assert_eq!(summary(pg, &a).await?.devices[0].state, "failed");
    age(pg).await?;
    ingest(pg, &backup.token, Report::Backup { success: true }).await?;
    assert_eq!(summary(pg, &a).await?.devices[0].state, "ok");
    sqlx::query("UPDATE fleet_events SET ended_at=now()-interval '31 days'")
        .execute(pg)
        .await?;
    prune(pg).await?;
    assert!(summary(pg, &a).await?.events.is_empty());
    Ok(())
}

#[test]
fn network_reports_have_bounded_fields_and_unambiguous_loss() {
    let samples = json!([{"name":"edge","kind":"tcp","sent":3,"received":2,"latencyMs":1.5},{"name":"home","kind":"icmp","sent":1,"received":0}]);
    let valid = |s| extended(s).is_ok_and(|r| r.status("host", 90).is_ok());
    assert!(valid(
        json!({"probes":samples,"interface":"eth0","rxBytes":0,"location":{"lat":0,"lon":0}})
    ));
    for invalid in [
        json!({"probes":[samples[0],samples[0]]}),
        json!({"probes":[{"name":"bad","kind":"tcp","sent":1,"received":0,"latencyMs":0}]}),
        json!({"probes":[{"name":"bad","kind":"icmp","sent":1,"received":2}]}),
        json!({"probes":[{"name":"bad","kind":"tcp","sent":1,"received":1}]}),
        json!({"location":{"lat":-92,"lon":0}}),
        json!({"location":{"lat":0,"lon":180.5}}),
        json!({"interface":"   "}),
        json!({"txBytes":1u64<<54}),
    ] {
        assert!(!valid(invalid));
    }
}

#[tokio::test]
#[ignore = "requires a local NAVHUB_SERVICES_TEST_URL"]
async fn postgres_traffic_counter_resets_and_ownership() -> anyhow::Result<()> {
    crate::handlers::service_test::isolated(traffic).await
}

async fn traffic(pg: &PgPool) -> anyhow::Result<()> {
    for m in sqlx::migrate!().iter() {
        pg.execute(m.sql.clone()).await?;
    }
    let mut owner = SessionUser {
        id: Uuid::new_v4(),
        role: Role::Admin,
        username: "owner".into(),
        email: "owner@a.test".into(),
    };
    sqlx::query(
        "INSERT INTO users(id,username,email,role) VALUES ($1,'owner','owner@a.test','admin')",
    )
    .bind(owner.id)
    .execute(pg)
    .await?;
    let key = register(
        pg,
        &owner,
        Registration {
            name: "计数验证".into(),
            kind: "host".into(),
            deadline_secs: 90,
            threshold: 99,
        },
    )
    .await?;
    for (up, rx, tx, iface, expired) in [
        (60, 100, 50, "a", false),
        (73, 400, 100, "a", false),
        (92, 30, 200, "a", false),
        (105, 90, 210, "b", false),
        (1, 120, 250, "b", false),
        (60, 250, 300, "b", true),
        (80, 250, 304, "b", false),
    ] {
        sqlx::query("UPDATE fleet_devices SET last_seen=now()-interval '12 seconds',due_at=CASE WHEN $1 THEN now()-interval '1 second' ELSE now()+interval '60 seconds' END").bind(expired).execute(pg).await?;
        let report = extended(
            json!({"rxBytes":rx,"txBytes":tx,"interface":iface,"uptimeSecs":up,"probes":[{"name":"入口","kind":"icmp","sent":2,"received":1,"latencyMs":7.2}]}),
        )?;
        assert_eq!(
            ingest(pg, &key.token, report).await?,
            StatusCode::NO_CONTENT
        );
    }
    let result = serde_json::to_value(usage::calendar(pg, &owner).await?)?;
    let rows = result["rows"].as_array().unwrap();
    assert_eq!(
        rows.iter().map(|v| v["rx"].as_i64().unwrap()).sum::<i64>(),
        300
    );
    assert_eq!(
        rows.iter().map(|v| v["tx"].as_i64().unwrap()).sum::<i64>(),
        54
    );
    assert_eq!(
        rows.iter()
            .map(|v| v["intervals"].as_i64().unwrap())
            .sum::<i64>(),
        2
    );
    assert_eq!(
        summary(pg, &owner).await?.devices[0].recent[0]["probes"][0]["received"],
        1
    );
    let now = time::OffsetDateTime::now_utc().unix_timestamp();
    let disk = |name: &str, ok: bool, at: i64| json!({"name":name,"sampledAt":at,"protocol":"ata","passed":ok});
    let push = async |stats: Value| -> anyhow::Result<()> {
        sqlx::query("UPDATE fleet_devices SET last_seen=now()-interval '12 seconds'")
            .execute(pg)
            .await?;
        assert_eq!(
            ingest(pg, &key.token, extended(stats)?).await?,
            StatusCode::NO_CONTENT
        );
        Ok(())
    };
    let faults = || {
        sqlx::query_scalar::<_, Vec<String>>(
            "SELECT drives FROM fleet_events WHERE state='disk_health' AND ended_at IS NULL",
        )
        .fetch_optional(pg)
    };
    push(json!({"drives":[disk("a",false,now),disk("b",false,now)]})).await?;
    push(json!({})).await?;
    assert_eq!(faults().await?.unwrap(), ["a", "b"]);
    push(json!({"drives":[disk("a",true,now),disk("b",true,now-3600)]})).await?;
    assert_eq!(faults().await?.unwrap(), ["b"]);
    push(json!({"drives":[disk("b",true,now)]})).await?;
    assert!(faults().await?.is_none());
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM system_messages WHERE title LIKE '磁盘健康%'"
        )
        .fetch_one(pg)
        .await?,
        2
    );
    owner.role = Role::User;
    assert!(usage::calendar(pg, &owner).await.is_err());
    owner.role = Role::Admin;
    let id = owner.id;
    owner.id = Uuid::new_v4();
    assert_eq!(
        serde_json::to_value(usage::calendar(pg, &owner).await?)?["rows"],
        json!([])
    );
    owner.id = id;
    change(pg, &owner, key.id, Change::Remove).await?;
    assert_eq!(
        serde_json::to_value(usage::calendar(pg, &owner).await?)?["rows"],
        json!([])
    );
    Ok(())
}
