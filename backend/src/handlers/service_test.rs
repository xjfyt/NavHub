//! Isolate each PostgreSQL fixture, including extension creation and teardown.
use sqlx::{postgres::PgConnectOptions, AssertSqlSafe, PgPool};
use std::str::FromStr;

pub async fn isolated(run: impl AsyncFnOnce(&PgPool) -> anyhow::Result<()>) -> anyhow::Result<()> {
    let url = std::env::var("NAVHUB_SERVICES_TEST_URL")?;
    let endpoint = url::Url::parse(&url)?;
    assert!(matches!(
        endpoint.host_str(),
        Some("127.0.0.1" | "localhost")
    ));
    assert_eq!(endpoint.path(), "/navhub_services_test");
    assert!(endpoint.query().is_none());
    let schema = format!("service_test_{}", uuid::Uuid::new_v4().simple());
    let opts = PgConnectOptions::from_str(&url)?.options([("search_path", &schema)]);
    let pg = PgPool::connect_with(opts).await?;
    // pgcrypto is scoped to the database even when installed in an isolated
    // schema. Keep the lock until DROP SCHEMA so concurrent test processes
    // cannot remove the extension while another fixture still uses it.
    let mut guard = pg.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(881043085)")
        .execute(&mut *guard)
        .await?;
    sqlx::query(AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
        .execute(&pg)
        .await?;
    let result = run(&pg).await;
    sqlx::query(AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&pg)
        .await?;
    guard.commit().await?;
    result
}
