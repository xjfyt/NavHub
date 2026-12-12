use super::*;
use serde_json::{json, Value};
use sqlx::{Executor, PgPool};

const MIGRATION: &str = include_str!("../../../migrations/035_starter_groups.sql");

#[test]
fn manifest_matches_seed_and_all_assets_exist() {
    let snapshot: Value =
        serde_json::from_str(MIGRATION.split("$catalog$").nth(1).unwrap()).unwrap();
    assert_eq!(snapshot, json!(&*CATALOG));
    let mut ids = HashSet::new();
    for group in CATALOG.iter() {
        assert!((8..=10).contains(&group.sites.len()));
        for site in &group.sites {
            assert!(ids.insert(&site.id));
            assert!(site
                .id
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-'));
            assert_eq!(url::Url::parse(&site.url).unwrap().scheme(), "https");
            let path = format!("/brands/{}.svg", site.id);
            assert!(validate_image(Some(&path)).is_ok());
            let asset = format!("{}/../frontend/public{path}", env!("CARGO_MANIFEST_DIR"));
            let svg = std::fs::read_to_string(asset).unwrap();
            assert!(svg.starts_with("<svg ") && svg.contains("<path "));
            assert!(
                !svg.contains("<script") && !svg.contains("<image") && !svg.contains("href=\"http")
            );
        }
    }
}

#[test]
fn import_only_accepts_catalog_names_and_known_logos() {
    assert!(matches!(
        select(Role::Guest, "AI 首页"),
        Err(AppError::Forbidden(_))
    ));
    assert!(select(Role::User, "AI 首页").unwrap().search);
    assert!(select(Role::User, "unknown").is_err());
    assert!(serde_json::from_value::<Import>(json!({"name":"AI 首页","ownerId":"x"})).is_err());
    for path in [
        "/brands/unknown.svg",
        "/brands/../foo.svg",
        "/brands/chatgpt.svg?x",
        " /brands/chatgpt.svg",
    ] {
        assert!(validate_image(Some(path)).is_err());
    }
    for path in [
        "builtin:home",
        "/uploads/example.png",
        "/api/favicon?url=example.com",
        "https://example.com/favicon.ico",
    ] {
        assert!(validate_image(Some(path)).is_ok());
    }
    let occupied = HashSet::from(["工具".to_string(), "工具 (2)".to_string()]);
    assert_eq!(available_name("工具", &occupied), "工具 (3)");
}

// Scoped to a dedicated local database. Everything, including schema creation,
// runs in a transaction and is rolled back after the test.
#[tokio::test]
#[ignore = "requires NAVHUB_STARTER_TEST_URL pointing to a local navhub_starter_* database"]
async fn postgres_preserves_upgrades_and_installs_private_copies() -> anyhow::Result<()> {
    let url = std::env::var("NAVHUB_STARTER_TEST_URL")?;
    let endpoint = url::Url::parse(&url)?;
    assert!(matches!(
        endpoint.host_str(),
        Some("127.0.0.1" | "localhost")
    ));
    assert!(endpoint.path().starts_with("/navhub_starter_"));
    let pool = PgPool::connect(&url).await?;
    let mut tx = pool.begin().await?;
    tx.execute("CREATE SCHEMA starter_test; SET LOCAL search_path = starter_test")
        .await?;
    for migration in sqlx::migrate!().iter().filter(|m| m.version < 35) {
        tx.execute(migration.sql.clone()).await?;
    }
    let old: &str = "SELECT count(*) FROM icons WHERE name = 'Writing Studio'";
    tx.execute("SAVEPOINT upgrade; INSERT INTO users (username,email,role) VALUES ('old','test@example.test','user')").await?;
    tx.execute(MIGRATION).await?;
    assert_eq!(
        sqlx::query_scalar::<_, i64>(old)
            .fetch_one(&mut *tx)
            .await?,
        1
    );
    tx.execute(
        "ROLLBACK TO upgrade; UPDATE icons SET url='https://example.test/' WHERE name='Claude'",
    )
    .await?;
    tx.execute(MIGRATION).await?;
    assert_eq!(
        sqlx::query_scalar::<_, i64>(old)
            .fetch_one(&mut *tx)
            .await?,
        1
    );
    tx.execute("ROLLBACK TO upgrade").await?;
    tx.execute(MIGRATION).await?;
    let groups: Vec<(String, i64)> = sqlx::query_as(
        "SELECT g.name,count(*) FROM groups g JOIN icons i ON g.id=i.group_id
         WHERE g.pushed AND g.owner_id IS NULL AND NOT g.push_allow_edit AND i.image_url LIKE '/brands/%.svg'
         GROUP BY g.id ORDER BY g.sort_order")
        .fetch_all(&mut *tx).await?;
    assert_eq!(
        groups,
        CATALOG
            .iter()
            .map(|g| (g.name.clone(), g.sites.len() as i64))
            .collect::<Vec<_>>()
    );
    let actor: Uuid = sqlx::query_scalar(
        "INSERT INTO users (username,email,role) VALUES ('alice','alice@example.test','user') RETURNING id")
        .fetch_one(&mut *tx).await?;
    let first = insert(&mut tx, actor, &CATALOG[0]).await?;
    let second = insert(&mut tx, actor, &CATALOG[0]).await?;
    assert_ne!(first.0, second.0);
    assert_eq!(first.1, "AI 首页 (2)");
    assert_eq!(second.1, "AI 首页 (3)");
    let n: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM groups g JOIN icons i ON g.id=i.group_id JOIN widgets w ON w.group_id=g.id
         WHERE g.id=$1 AND g.owner_id=$2 AND NOT g.pushed AND w.widget_type='search'
         AND i.image_url LIKE '/brands/%.svg' AND i.image_style='plain' AND i.size='sq'")
        .bind(first.0).bind(actor).fetch_one(&mut *tx).await?;
    assert_eq!(n, 8);
    tx.rollback().await?;
    Ok(())
}
