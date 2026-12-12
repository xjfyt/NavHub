use super::*;
use crate::models::Role;
use serde_json::{json, Value};
use sqlx::Executor;

#[test]
fn validates_metadata_and_rejects_non_reference_images() {
    let row = json!({"name":"pg","state":"running","project":"main","service":"postgres","image":"repo.test:5000/postgres:18","restartCount":2,"updateAvailable":false});
    for (field, value) in [
        ("image", json!("https://oops")),
        ("image", json!("login:secret@host/db")),
        ("image", json!("x".repeat(257))),
        ("project", json!("a/b")),
        ("service", json!("s".repeat(129))),
        ("restartCount", json!(1u64 << 53)),
        ("updateAvailable", json!("true")),
        ("env", json!([])),
    ] {
        let mut bad = row.clone();
        bad[field] = value;
        assert!(serde_json::from_value::<Stats>(json!({"docker":[bad]}))
            .ok()
            .is_none_or(|s| !s.valid()));
    }
    let stats: Stats = serde_json::from_value(json!({"docker":[row]})).unwrap();
    assert!(stats.valid());
    assert_eq!(serde_json::to_value(stats).unwrap()["docker"][0], row);
}

#[tokio::test]
#[ignore = "requires a local NAVHUB_SERVICES_TEST_URL"]
async fn postgres_container_incidents() -> anyhow::Result<()> {
    crate::handlers::service_test::isolated(run).await
}

async fn run(pg: &PgPool) -> anyhow::Result<()> {
    for m in sqlx::migrate!().iter() {
        pg.execute(m.sql.clone()).await?;
    }
    let user = SessionUser {
        id: Uuid::new_v4(),
        role: Role::Admin,
        username: "alice".into(),
        email: "alice@example.test".into(),
    };
    let other = SessionUser {
        id: Uuid::new_v4(),
        role: Role::Superadmin,
        username: "other".into(),
        email: "other@example.test".into(),
    };
    sqlx::query(
        "INSERT INTO users(id,username,email,role) VALUES($1,'alice','alice@example.test','admin')",
    )
    .bind(user.id)
    .execute(pg)
    .await?;
    let key = register(
        pg,
        &user,
        Registration {
            name: "host".into(),
            kind: "host".into(),
            deadline_secs: 180,
            threshold: 90,
        },
    )
    .await?;
    let submit = async |cpu: u8, rows: Value| -> anyhow::Result<()> {
        sqlx::query("UPDATE fleet_devices SET last_seen=now()-interval '30 seconds'")
            .execute(pg)
            .await?;
        let stats = if rows.is_null() {
            json!({})
        } else {
            json!({"docker":rows})
        };
        let report = serde_json::from_value(json!({"cpu":cpu,"memory":2,"disk":1,"stats":stats}))?;
        assert_eq!(
            ingest(pg, &key.token, report).await?,
            StatusCode::NO_CONTENT
        );
        Ok(())
    };
    let messages =
        || sqlx::query_scalar::<_, i64>("SELECT count(*) FROM system_messages").fetch_one(pg);
    let open = || {
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM fleet_events WHERE ended_at IS NULL")
            .fetch_one(pg)
    };
    let snapshot = |n: u8, h: &str| json!([{"name":"private-db","state":"running","health":h,"restartCount":n}]);
    submit(3, snapshot(7, "healthy")).await?;
    assert_eq!(messages().await?, 0);
    submit(95, snapshot(8, "unhealthy")).await?;
    submit(96, snapshot(9, "unhealthy")).await?;
    assert_eq!(messages().await?, 3);
    assert_eq!(open().await?, 3);
    let dashboard = summary(pg, &user).await?;
    assert_eq!(
        dashboard
            .events
            .iter()
            .filter(|e| e.containers == ["private-db"])
            .count(),
        2
    );
    assert!(summary(pg, &other).await?.events.is_empty());
    // Legacy reports and incomplete snapshots cannot announce a Docker recovery.
    submit(2, Value::Null).await?;
    submit(2, json!([{"name":"private-db","state":"running"}])).await?;
    assert_eq!(messages().await?, 4);
    assert_eq!(open().await?, 2);
    submit(2, snapshot(9, "starting")).await?;
    assert_eq!(open().await?, 1);
    submit(2, snapshot(9, "healthy")).await?;
    submit(2, snapshot(0, "healthy")).await?;
    assert_eq!(open().await?, 0);
    assert_eq!(messages().await?, 6);
    assert!(
        sqlx::query_scalar::<_, bool>(
            "SELECT bool_and(target_type='user' AND target_user_id=$1
       AND (title||content) NOT LIKE '%private-db%') FROM system_messages"
        )
        .bind(user.id)
        .fetch_one(pg)
        .await?
    );
    sqlx::query("UPDATE fleet_devices SET muted_until=now()+interval '1 hour'")
        .execute(pg)
        .await?;
    submit(2, snapshot(1, "unhealthy")).await?;
    assert_eq!(open().await?, 2);
    sqlx::query("UPDATE fleet_devices SET muted_until=NULL")
        .execute(pg)
        .await?;
    submit(2, snapshot(1, "healthy")).await?;
    assert_eq!(open().await?, 0);
    assert_eq!(messages().await?, 6);
    submit(
        2,
        json!([{"name":"task","state":"exited"},{"name":"other","state":"dead"}]),
    )
    .await?;
    assert_eq!(open().await?, 1);
    submit(2, json!([])).await?;
    assert_eq!(open().await?, 0);
    assert_eq!(messages().await?, 7);
    Ok(())
}
