use super::*;
use crate::{config::AppConfig, service_probe::Reading};
use serde_json::json;
use sqlx::Executor;

fn account(role: Role) -> SessionUser {
    SessionUser {
        id: Uuid::new_v4(),
        role,
        username: role.as_str().to_owned(),
        email: format!("{}@example.test", role.as_str()),
    }
}

fn draft() -> Draft {
    Draft {
        name: "Music".into(),
        description: "Music library".into(),
        category: "Media".into(),
        public_url: "https://music.example.test/".into(),
        local_url: "http://nas.internal:8096/".into(),
        shared: false,
        share_local: false,
        maintenance: false,
        public_target: String::new(),
        local_target: String::new(),
    }
}

fn monitored() -> Draft {
    Draft {
        public_target: "trusted".into(),
        local_target: "trusted".into(),
        shared: true,
        ..draft()
    }
}

fn reading() -> Reading {
    Reading {
        state: "up".into(),
        latency_ms: Some(123),
        http_status: Some(200),
        cert_days: Some(99),
        cert_expires_at: None,
        reason: "administrator-only".into(),
        metrics: json!({"users":"12"}),
    }
}

#[test]
fn entry_points_and_capabilities_are_validated_separately() {
    let user = account(Role::User);
    let admin = account(Role::Admin);
    assert!(draft().validate(&user, &[]).is_ok());
    assert!(draft().validate(&account(Role::Guest), &[]).is_err());
    assert!(monitored().validate(&user, &[]).is_err());
    assert!(monitored().validate(&admin, &[]).is_err());
    for bad in [
        Draft {
            shared: true,
            ..draft()
        },
        Draft {
            share_local: true,
            ..draft()
        },
        Draft {
            local_target: "trusted".into(),
            ..draft()
        },
    ] {
        let mut d = bad;
        assert!(matches!(
            d.validate(&user, &[]),
            Err(AppError::Forbidden(_))
        ));
    }
    for mut bad in [
        Draft {
            name: " ".into(),
            ..draft()
        },
        Draft {
            description: "界".repeat(301),
            ..draft()
        },
        Draft {
            shared: true,
            public_url: String::new(),
            ..draft()
        },
        Draft {
            public_url: String::new(),
            local_url: String::new(),
            ..draft()
        },
    ] {
        assert!(bad.validate(&admin, &[]).is_err());
    }
    for url in [
        "file:///root",
        "https://me:a@host",
        "//example.test/",
        "javascript:alert(1)",
        "https://safe.example/\n",
        "http:example.test",
        "https://music.example/a b",
        "https://safe.example\\@evil.test",
    ] {
        assert!(browser_url(&mut url.to_owned()).is_err());
    }
    let mut forged = json!(draft());
    forged["ownerId"] = json!(admin.id);
    assert!(serde_json::from_value::<Draft>(forged).is_err());
}

async fn actor(pool: &PgPool, role: Role) -> anyhow::Result<SessionUser> {
    let user = account(role);
    sqlx::query("INSERT INTO users(id,username,email,role) VALUES($1,$2,$3,$4)")
        .bind(user.id)
        .bind(&user.username)
        .bind(&user.email)
        .bind(user.role.as_str())
        .execute(pool)
        .await?;
    Ok(user)
}

// Isolated schema in a dedicated local database. Run the actual handlers, not
// a permissive SQL mock. No external service is contacted by this test.
#[tokio::test]
#[ignore = "requires NAVHUB_SERVICES_TEST_URL pointing to local navhub_services_test"]
async fn postgres_service_lifecycle() -> anyhow::Result<()> {
    crate::handlers::service_test::isolated(run).await
}

async fn run(pg: &PgPool) -> anyhow::Result<()> {
    let mut tx = pg.begin().await?;
    for migration in sqlx::migrate!().iter().filter(|m| m.version < 38) {
        tx.execute(migration.sql.clone()).await?;
    }
    tx.commit().await?;
    let admin = actor(pg, Role::Admin).await?;
    let user = actor(pg, Role::User).await?;
    let superadmin = actor(pg, Role::Superadmin).await?;
    let count = || sqlx::query_scalar::<_, i64>("SELECT count(*) FROM icons").fetch_one(pg);
    let original = count().await?;
    for migration in sqlx::migrate!().iter().filter(|m| m.version >= 38) {
        pg.execute(migration.sql.clone()).await?;
    }
    let mut cfg: AppConfig = config::Config::builder()
        .add_source(config::File::from_str(
            include_str!("../../../../config.example.toml"),
            config::FileFormat::Toml,
        ))
        .build()?
        .try_deserialize()?;
    cfg.services = serde_json::from_value(json!({"targets":[{"id":"trusted","label":"Demo",
        "kind":"http","url":"https://test.invalid/","interval_secs":60}]}))?;
    let targets = service_probe::targets(&cfg);
    let redis = crate::cache::connect(&cfg.redis)?;
    let state = State(Arc::new(AppState::new(cfg, pg.clone(), redis).await?));

    let private = create(state.clone(), Extension(user.clone()), Json(draft()))
        .await?
        .0;
    assert!(private.can_edit && private.external.is_none());
    assert!(list(state.clone(), Extension(superadmin.clone()))
        .await?
        .0
        .items
        .is_empty());
    assert!(matches!(
        delete(
            state.clone(),
            Extension(superadmin.clone()),
            Path(private.id)
        )
        .await,
        Err(AppError::NotFound)
    ));
    let service = create(state.clone(), Extension(admin.clone()), Json(monitored()))
        .await?
        .0;
    spaces::exercise(pg, &admin, &user, &superadmin, service.id, private.id).await?;
    let path = || Path(service.id);
    assert_eq!(service.external.unwrap().state, "unknown");
    assert!(history(state.clone(), Extension(admin.clone()), path())
        .await?
        .0
        .uptime24h
        .is_none());
    let demoted = SessionUser {
        role: Role::User,
        ..admin.clone()
    };
    for reader in [&demoted, &user] {
        let reader = Extension(reader.clone());
        assert!(history(state.clone(), reader.clone(), path())
            .await
            .is_err());
        assert!(delete(state.clone(), reader.clone(), path()).await.is_err());
        assert!(update(state.clone(), reader.clone(), path(), Json(draft()))
            .await
            .is_err());
        assert!(check(state.clone(), reader, path()).await.is_err());
    }
    let first = check(state.clone(), Extension(admin.clone()), path()).await?;
    assert_eq!(first, StatusCode::NO_CONTENT);
    assert!(matches!(
        check(state.clone(), Extension(admin.clone()), path()).await,
        Err(AppError::Conflict(_))
    ));
    // Two workers competing for the same target used by both scopes.
    let (a, b) = tokio::try_join!(
        scheduler::claim(pg, &targets),
        scheduler::claim(pg, &targets)
    )?;
    let mut leases: Vec<_> = a.into_iter().chain(b).collect();
    assert_eq!(leases.len(), 1);
    let abandoned = leases.pop().unwrap();
    assert!(scheduler::claim(pg, &targets).await?.is_empty());
    pg.execute("UPDATE service_jobs SET lease_until=now()-interval '1 second'")
        .await?;
    let lease = scheduler::claim(pg, &targets).await?.pop().unwrap();
    scheduler::finish(pg, &abandoned, &targets[0], reading()).await?;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM service_samples")
            .fetch_one(pg)
            .await?,
        0
    );
    scheduler::finish(pg, &lease, &targets[0], reading()).await?;
    let directory = list(state.clone(), Extension(user.clone())).await?.0;
    assert!(directory.targets.is_empty());
    let shared = directory.items.iter().find(|s| s.id == service.id).unwrap();
    assert!(!shared.can_edit && shared.draft.local_url.is_empty() && shared.internal.is_none());
    let data = json!(shared);
    assert_eq!(data["external"]["state"], "up");
    assert_eq!(data["external"]["metrics"], json!({}));
    for secret in ["administrator-only", "trusted", "nas.internal"] {
        assert!(!data["external"].to_string().contains(secret));
    }
    assert_eq!(data["publicTarget"], "");
    assert_eq!(data["external"]["latencyMs"], json!(null));
    let hist = history(state.clone(), Extension(superadmin.clone()), path())
        .await?
        .0;
    assert_eq!(hist.uptime24h, Some(100.0));
    assert_eq!(hist.samples.len(), 2);
    let exported =
        crate::handlers::me_export::export_my_data(state.clone(), Extension(admin.clone()))
            .await?
            .0;
    assert_eq!(exported.services.len(), 1);
    assert!(!json!(exported.services).to_string().contains("trusted"));
    let mut changed = targets.clone();
    changed[0].identity = "changed URL".into();
    let mut conn = pg.acquire().await?;
    let e = Entry::managed(&mut conn, &admin, service.id).await?;
    assert!(samples::read(&mut conn, &e, &changed)
        .await?
        .samples
        .is_empty());
    assert_eq!(
        render(&mut conn, vec![e], &admin, &changed).await?[0]
            .external
            .as_ref()
            .unwrap()
            .state,
        "unknown"
    );
    drop(conn);

    let paused = Draft {
        maintenance: true,
        ..monitored()
    };
    let _ = update(
        state.clone(),
        Extension(admin.clone()),
        path(),
        Json(paused),
    )
    .await?;
    assert!(check(state.clone(), Extension(admin.clone()), path())
        .await
        .is_err());
    pg.execute("UPDATE service_jobs SET due_at=now()").await?;
    assert!(scheduler::claim(pg, &targets).await?.is_empty());
    // Another binding to the same target may still be sampled while paused.
    pg.execute(
        "INSERT INTO service_samples(target_id,checked_at,state,reason,metrics)
        SELECT target_id,clock_timestamp(),'down','','{}' FROM service_samples",
    )
    .await?;
    let resumed = update(
        state.clone(),
        Extension(admin.clone()),
        path(),
        Json(monitored()),
    )
    .await?
    .0;
    assert_eq!(resumed.external.unwrap().state, "unknown");
    assert_eq!(
        history(state.clone(), Extension(admin.clone()), path())
            .await?
            .0
            .uptime24h,
        Some(100.0)
    );
    pg.execute(
        "INSERT INTO service_samples(target_id,checked_at,state,reason,metrics)
        SELECT DISTINCT target_id,now(),'down','','{}'::jsonb FROM service_samples",
    )
    .await?;
    let hist = history(state.clone(), Extension(admin.clone()), path())
        .await?
        .0;
    assert_eq!(hist.uptime7d, Some(50.0));
    let _ = update(
        state.clone(),
        Extension(admin.clone()),
        path(),
        Json(draft()),
    )
    .await?;
    assert!(
        history(state.clone(), Extension(superadmin.clone()), path())
            .await
            .is_err()
    );
    let _ = update(
        state.clone(),
        Extension(admin.clone()),
        path(),
        Json(monitored()),
    )
    .await?;
    assert!(history(state.clone(), Extension(admin.clone()), path())
        .await?
        .0
        .samples
        .is_empty());
    assert_eq!(
        delete(state.clone(), Extension(superadmin.clone()), path()).await?,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        delete(state.clone(), Extension(user), Path(private.id)).await?,
        StatusCode::NO_CONTENT
    );
    assert_eq!(count().await?, original);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM service_pauses")
            .fetch_one(pg)
            .await?,
        0
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(DISTINCT action) FROM audit_log WHERE kind='service' AND action LIKE 'service.%'"
        )
        .fetch_one(pg)
        .await?,
        4
    );
    pg.execute("UPDATE service_samples SET checked_at=checked_at-interval '31 days'")
        .await?;
    prune(pg).await?;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM service_samples")
            .fetch_one(pg)
            .await?,
        0
    );
    local_only_and_uptime(state, admin, superadmin, &targets[0]).await
}

async fn local_only_and_uptime(
    state: State<Arc<AppState>>,
    admin: SessionUser,
    superadmin: SessionUser,
    target: &Target,
) -> anyhow::Result<()> {
    let pg = &state.pg;
    let local = Draft {
        public_url: String::new(),
        public_target: String::new(),
        share_local: true,
        ..monitored()
    };
    let service = create(state.clone(), Extension(admin.clone()), Json(local))
        .await?
        .0;
    pg.execute("UPDATE service_entries SET local_since=now()-interval '31 days', resumed_at=now()-interval '31 days'").await?;
    sqlx::query(
        "INSERT INTO service_samples(target_id,checked_at,state,reason,metrics)
         SELECT $1,now()-age,state,'operator only','{}'
         FROM (VALUES
             (interval '6 minutes','unknown'),(interval '12 hours','slow'),
             (interval '2 days','down'),(interval '10 days','down'),
             (interval '24 days','down'),(interval '31 days','up')
         ) AS fixture(age,state)",
    )
    .bind(sample_key(target))
    .execute(pg)
    .await?;
    let h = history(state.clone(), Extension(admin), Path(service.id))
        .await?
        .0;
    assert_eq!(h.samples.len(), 5);
    assert_eq!(
        (h.uptime24h, h.uptime7d, h.uptime30d),
        (Some(100.), Some(50.), Some(25.))
    );
    let reader = actor(pg, Role::Guest).await?;
    assert!(list(state.clone(), Extension(reader)).await.is_err());
    let member = account(Role::User);
    let visible = list(state.clone(), Extension(member))
        .await?
        .0
        .items
        .pop()
        .unwrap();
    assert!(visible.external.is_none());
    assert_eq!(visible.draft.local_url, "http://nas.internal:8096/");
    assert_eq!(visible.internal.unwrap().state, "stale");
    delete(state, Extension(superadmin), Path(service.id)).await?;
    Ok(())
}

#[tokio::test]
#[ignore = "requires NAVHUB_SERVICES_TEST_URL pointing to local navhub_services_test"]
async fn postgres_monitor_alerts() -> anyhow::Result<()> {
    crate::handlers::service_test::isolated(alert_scenario).await
}

async fn alert_scenario(pg: &PgPool) -> anyhow::Result<()> {
    for migration in sqlx::migrate!().iter() {
        pg.execute(migration.sql.clone()).await?;
    }
    let owner = actor(pg, Role::Admin).await?;
    let other = actor(pg, Role::Superadmin).await?;
    let member = actor(pg, Role::User).await?;
    let targets = [Target {
        id: "trusted".into(),
        label: "Demo".into(),
        kind: "https".into(),
        interval_secs: 60,
        tls: true,
        identity: "unique".into(),
    }];
    let first = save(pg, &owner, None, monitored(), &targets).await?.0;
    let second = save(pg, &owner, None, monitored(), &targets).await?.0;
    let push = async |state: &str, days: Option<i32>| -> anyhow::Result<()> {
        pg.execute("UPDATE service_jobs SET due_at=now()").await?;
        let job = scheduler::claim(pg, &targets).await?.pop().unwrap();
        let mut r = reading();
        r.state = state.into();
        r.cert_days = days;
        r.cert_expires_at =
            days.map(|d| OffsetDateTime::now_utc().unix_timestamp() + i64::from(d) * 86400);
        scheduler::finish(pg, &job, &targets[0], r).await?;
        Ok(())
    };
    let notices = || {
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM system_messages WHERE target_user_id=$1")
            .bind(owner.id)
            .fetch_one(pg)
    };
    let inbox = || alerts::visible(pg, &owner, &targets);
    push("up", Some(14)).await?;
    push("up", Some(13)).await?;
    assert_eq!(notices().await?, 1);
    let rows = inbox().await?;
    assert_eq!(rows.len(), 1);
    let event = rows[0].id;
    assert!(!rows[0].urgent);
    assert!(alerts::visible(pg, &other, &targets).await?.is_empty());
    assert!(alerts::visible(pg, &member, &targets).await.is_err());
    assert!(alerts::mark(pg, &other, event).await.is_err());
    assert!(alerts::mark(pg, &member, event).await.is_err());
    alerts::mark(pg, &owner, event).await?;
    assert!(inbox().await?[0].acknowledged_at.is_some());
    push("up", Some(3)).await?;
    let rows = inbox().await?;
    assert!(rows[0].urgent && rows[0].acknowledged_at.is_none());
    push("down", None).await?;
    push("unknown", None).await?;
    push("down", None).await?;
    assert_eq!(notices().await?, 2);
    push("down", None).await?;
    push("down", None).await?;
    assert_eq!(notices().await?, 3);
    push("unknown", None).await?;
    assert_eq!(
        inbox()
            .await?
            .iter()
            .filter(|x| x.ended_at.is_none())
            .count(),
        2
    );
    push("slow", Some(90)).await?;
    assert_eq!(notices().await?, 5);
    assert!(inbox().await?.iter().all(|x| x.ended_at.is_some()));
    assert!(alerts::mark(pg, &owner, event).await.is_err());
    let mut replacement = targets.clone();
    replacement[0].identity = "replacement".into();
    assert!(alerts::visible(pg, &owner, &replacement).await?.is_empty());
    for id in [first.id, second.id] {
        let _ = save(
            pg,
            &owner,
            Some(id),
            Draft {
                maintenance: true,
                ..monitored()
            },
            &targets,
        )
        .await?;
    }
    assert!(inbox().await?.is_empty());
    assert!(!sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT FROM system_messages WHERE title LIKE '%Music%' OR content LIKE '%Music%')").fetch_one(pg).await?);
    let device:Uuid=sqlx::query_scalar("INSERT INTO fleet_devices(owner_id,name,kind,token_hash,deadline_secs,threshold,due_at) VALUES($1,'daily','backup','abc',3600,90,now()) RETURNING id")
    .bind(owner.id).fetch_one(pg).await?;
    let fault: Uuid = sqlx::query_scalar(
        "INSERT INTO fleet_events(device_id,state,muted) VALUES($1,'failed',true) RETURNING id",
    )
    .bind(device)
    .fetch_one(pg)
    .await?;
    assert_eq!(inbox().await?[0].id, fault);
    assert!(alerts::mark(pg, &other, fault).await.is_err());
    alerts::mark(pg, &owner, fault).await?;
    assert!(inbox().await?[0].acknowledged_at.is_some());
    Ok(())
}
