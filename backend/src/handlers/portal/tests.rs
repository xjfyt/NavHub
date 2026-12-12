use super::*;
use sqlx::Executor;

#[test]
fn public_html_escapes_all_authored_strings() {
    let html = page::render(&page::Snapshot {
        title: "<script>x()</script>".into(),
        services: vec![page::Row {
            alias: "<span> & \"test\"".into(),
            status: "up".into(),
        }],
    });
    assert!(html.contains("&lt;script&gt;"));
    assert!(html.contains("&lt;span&gt; &amp; &quot;test&quot;"));
    assert!(!html.contains("<script>"));
    assert!(html.contains("class=up"));
    assert!(clean("https://example.test/").is_err());
    assert!(clean(&"a".repeat(51)).is_err());
}

#[tokio::test]
#[ignore = "requires NAVHUB_SERVICES_TEST_URL pointing to local navhub_services_test"]
async fn isolated_portal_lifecycle() -> anyhow::Result<()> {
    crate::handlers::service_test::isolated(run).await
}

async fn actor(pg: &PgPool, role: Role) -> anyhow::Result<SessionUser> {
    let id = Uuid::new_v4();
    let user = SessionUser {
        id,
        role,
        username: id.to_string(),
        email: format!("{id}@example.test"),
    };
    sqlx::query("INSERT INTO users(id,username,email,role) VALUES($1,$2,$3,$4)")
        .bind(id)
        .bind(&user.username)
        .bind(&user.email)
        .bind(role.as_str())
        .execute(pg)
        .await?;
    Ok(user)
}
async fn service(pg: &PgPool, owner: Uuid, shared: bool) -> anyhow::Result<Uuid> {
    Ok(sqlx::query_scalar("INSERT INTO service_entries(owner_id,name,description,category,public_url,local_url,shared,share_local,maintenance,public_target,local_target)
      VALUES($1,'hidden_name','secret','private_class','https://private.test','http://local.lan',$2,false,false,'trusted','lan') RETURNING id")
          .bind(owner).bind(shared).fetch_one(pg).await?)
}
async fn run(pg: &PgPool) -> anyhow::Result<()> {
    let mut tx = pg.begin().await?;
    for migration in sqlx::migrate!()
        .iter()
        .filter(|m| m.version <= 38 || m.version == 41)
    {
        tx.execute(migration.sql.clone()).await?;
    }
    tx.commit().await?;
    let root = actor(pg, Role::Superadmin).await?;
    let admin = actor(pg, Role::Admin).await?;
    let reader = actor(pg, Role::User).await?;
    let a = service(pg, admin.id, true).await?;
    let b = service(pg, admin.id, true).await?;
    let c = service(pg, root.id, true).await?;
    let private = service(pg, reader.id, false).await?;
    graph::add(pg, &reader, a, b).await?;
    graph::add(pg, &reader, b, c).await?;
    assert!(matches!(
        graph::add(pg, &reader, c, a).await,
        Err(AppError::Conflict(_))
    ));
    assert!(matches!(
        graph::add(pg, &root, private, a).await,
        Err(AppError::NotFound)
    ));
    graph::add(pg, &reader, private, b).await?;
    let (left, right) = tokio::join!(graph::add(pg, &root, a, c), graph::add(pg, &root, c, a));
    assert_ne!(left.is_ok(), right.is_ok());

    let targets = [service_probe::Target {
        id: "trusted".into(),
        tls: true,
        identity: "v1".into(),
        interval_secs: 60,
        kind: "http".into(),
        label: "hidden_target".into(),
    }];
    let draft = |id| Draft {
        title: "Status".into(),
        webhook: false,
        revision: None,
        items: vec![Item {
            entry_id: id,
            alias: "Photos".into(),
        }],
    };
    assert!(save(pg, &reader, draft(a), &targets).await.is_err());
    assert!(save(pg, &admin, draft(c), &targets).await.is_err());
    assert!(save(pg, &root, draft(private), &targets).await.is_err());
    assert!(save(
        pg,
        &admin,
        Draft {
            webhook: true,
            ..draft(a)
        },
        &targets
    )
    .await
    .is_err());
    let initial = save(pg, &admin, draft(a), &targets).await?.page.unwrap();
    assert_eq!(initial.items.len(), 1);
    assert!(matches!(
        save(pg, &admin, draft(a), &targets).await,
        Err(AppError::Conflict(_))
    ));
    let view = save(
        pg,
        &admin,
        Draft {
            revision: Some(initial.revision),
            ..draft(a)
        },
        &targets,
    )
    .await?
    .page
    .unwrap();
    assert_eq!(view.id, initial.id);
    assert_ne!(view.revision, initial.revision);
    let page_id = view.id;
    restricted_portal_checks(pg, page_id, &admin, &reader, draft(a)).await?;
    let snap = || page::snapshot(pg, page_id, &targets);
    assert_eq!(snap().await?.unwrap().services[0].status, "unknown");
    sqlx::query("INSERT INTO service_samples VALUES ('trusted:v1',clock_timestamp(),'up',10,200,42,'hidden_reason','{\"token\":\"hidden\"}')").execute(pg).await?;
    assert_eq!(
        serde_json::to_string(&snap().await?.unwrap())?,
        r#"{"title":"Status","services":[{"alias":"Photos","status":"up"}]}"#
    );
    assert_eq!(
        page::snapshot(pg, page_id, &[]).await?.unwrap().services[0].status,
        "unknown"
    );
    let mut changed = targets.clone();
    changed[0].identity = "v2".into();
    sqlx::query("INSERT INTO service_samples VALUES ('trusted:v2',clock_timestamp(),'down',10,503,NULL,'failure','{}')").execute(pg).await?;
    assert_eq!(
        page::snapshot(pg, page_id, &changed)
            .await?
            .unwrap()
            .services[0]
            .status,
        "unknown"
    );

    // Retry a simulated rejected delivery, deduplicate unchanged results, then publish a new state.
    let root_page = save(pg, &root, draft(a), &targets).await?.page.unwrap();
    let due = || {
        sqlx::query("UPDATE service_portals SET webhook=true,due_at=now() WHERE id=$1")
            .bind(root_page.id)
            .execute(pg)
    };
    due().await?;
    let first = hook::claim(pg).await?.unwrap();
    assert!(hook::claim(pg).await?.is_none());
    let mut first_key = Uuid::nil();
    hook::dispatch(pg, &targets, first, |key, body| {
        first_key = key;
        assert!(!String::from_utf8_lossy(&body).contains("hidden"));
        async { None }
    })
    .await?;
    assert_ne!(first_key, Uuid::nil());
    assert_eq!(
        sqlx::query_scalar::<_, i32>("SELECT failures FROM service_portals WHERE id=$1")
            .bind(root_page.id)
            .fetch_one(pg)
            .await?,
        1
    );
    due().await?;
    hook::dispatch(pg, &targets, hook::claim(pg).await?.unwrap(), |key, _| {
        assert_eq!(key, first_key);
        async { Some(()) }
    })
    .await?;
    due().await?;
    hook::dispatch(
        pg,
        &targets,
        hook::claim(pg).await?.unwrap(),
        |_, _| async { panic!("duplicate notification") },
    )
    .await?;
    sqlx::query("UPDATE service_entries SET maintenance=true WHERE id=$1")
        .bind(a)
        .execute(pg)
        .await?;
    assert_eq!(snap().await?.unwrap().services[0].status, "maintenance");
    due().await?;
    hook::dispatch(
        pg,
        &targets,
        hook::claim(pg).await?.unwrap(),
        |key, body| {
            assert_ne!(key, first_key);
            assert!(String::from_utf8_lossy(&body).contains("maintenance"));
            async { Some(()) }
        },
    )
    .await?;
    due().await?;
    let stale = hook::claim(pg).await?.unwrap();
    remove(pg, &root).await?;
    hook::dispatch(pg, &targets, stale, |_, _| async { panic!("revoked page") }).await?;
    sqlx::query("UPDATE service_entries SET shared=false WHERE id=$1")
        .bind(a)
        .execute(pg)
        .await?;
    assert!(snap().await?.is_none());
    sqlx::query("UPDATE service_entries SET shared=true WHERE id=$1")
        .bind(a)
        .execute(pg)
        .await?;
    assert!(snap().await?.is_none());
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM service_edges WHERE consumer=$1 OR provider=$1"
        )
        .bind(a)
        .fetch_one(pg)
        .await?,
        0
    );
    remove(pg, &admin).await?;
    let next = save(pg, &admin, draft(a), &targets).await?.page.unwrap();
    assert_ne!(page_id, next.id);
    sqlx::query("UPDATE users SET role='user' WHERE id=$1")
        .bind(admin.id)
        .execute(pg)
        .await?;
    assert!(page::snapshot(pg, next.id, &targets).await?.is_none());
    assert!(save(pg, &admin, draft(a), &targets).await.is_err());
    Ok(())
}

async fn restricted_portal_checks(
    pg: &PgPool,
    page_id: Uuid,
    admin: &SessionUser,
    reader: &SessionUser,
    draft: Draft,
) -> anyhow::Result<()> {
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    // Simulate an upgrade with an existing public page, then enable admin-only mode.
    let cfg: crate::config::AppConfig = config::Config::builder()
        .add_source(config::File::from_str(
            include_str!("../../../../config.example.toml"),
            config::FileFormat::Toml,
        ))
        .add_source(config::File::from_str(
            "[services]\nallowed_user_ids = []",
            config::FileFormat::Toml,
        ))
        .build()?
        .try_deserialize()?;
    let redis = crate::cache::connect(&cfg.redis)?;
    let state = Arc::new(AppState::new(cfg, pg.clone(), redis).await?);
    let app = crate::routes::build(&state).with_state(state.clone());
    for (uri, expected) in [
        (format!("/status/{page_id}"), StatusCode::NOT_FOUND),
        ("/api/services".to_owned(), StatusCode::UNAUTHORIZED),
    ] {
        let request = Request::get(uri).body(Body::empty())?;
        assert_eq!(app.clone().oneshot(request).await?.status(), expected);
    }
    let routes = crate::routes::service_routes().with_state(state.clone());
    for (user, expected) in [(reader, StatusCode::FORBIDDEN), (admin, StatusCode::OK)] {
        let request = Request::get("/portal/edges")
            .extension(user.clone())
            .extension(state.cfg.services.access(user.id, user.role, true))
            .body(Body::empty())?;
        assert_eq!(routes.clone().oneshot(request).await?.status(), expected);
    }
    assert!(matches!(
        publish(State(state), Extension(admin.clone()), Json(draft)).await,
        Err(AppError::Forbidden("public_status_disabled"))
    ));
    Ok(())
}
