use super::*;
use crate::models::Role;
use sqlx::Executor;

fn account(role: Role) -> SessionUser {
    SessionUser {
        id: Uuid::new_v4(),
        role,
        username: role.as_str().to_owned(),
        email: format!("{}@example.test", role.as_str()),
    }
}

#[test]
fn config_is_fail_closed() -> anyhow::Result<()> {
    let owner = Uuid::new_v4();
    let channel = json!({"kind":"feishu","owner_id":owner,"credential_env":"NAVHUB_ALERT_FEISHU"});
    let config: Config = serde_json::from_value(json!({"channels":[channel.clone(),channel]}))?;
    assert!(config.validate().is_err());
    for u in [
        "https://example.test/v1/chat/completions",
        "http://example.test/v1/chat/completions",
        "https://user:secret@example.test/v1/chat/completions",
        "https://127.0.0.1/v1/chat/completions",
        "https://example.test/v1/chat/completions?key=abc",
    ] {
        let config: Config = serde_json::from_value(
            json!({"assistant":{"provider":"openai","endpoint":u,"owners":[owner],"model":"test","key_env":"NAVHUB_AI_KEY"}}),
        )?;
        assert_eq!(
            config.validate().is_ok(),
            u.starts_with("https://example.test") && !u.contains('?')
        );
    }
    let config: Config = serde_json::from_value(
        json!({"assistant":{"provider":"ollama","owners":[owner],"model":"test","key_env":"NAVHUB_AI_KEY"}}),
    )?;
    assert!(config.validate().is_err());
    assert!(
        serde_json::from_value::<Preview>(json!({"intent":"backup","prompt":"outbound"})).is_err()
    );
    assert!(serde_json::from_value::<Approval>(
        json!({"nonce":owner,"confirmed":true,"endpoint":"other"})
    )
    .is_err());
    Ok(())
}

#[tokio::test]
#[ignore = "requires NAVHUB_SERVICES_TEST_URL"]
async fn postgres_automation() -> anyhow::Result<()> {
    crate::handlers::service_test::isolated(run).await
}

async fn run(pg: &PgPool) -> anyhow::Result<()> {
    for migration in sqlx::migrate!().iter() {
        pg.execute(migration.sql.clone()).await?;
    }
    let owner = account(Role::Admin);
    let other = account(Role::Superadmin);
    for u in [&owner, &other] {
        sqlx::query("INSERT INTO users(id,username,email,role) VALUES($1,$2,$3,$4)")
            .bind(u.id)
            .bind(&u.username)
            .bind(&u.email)
            .bind(u.role.as_str())
            .execute(pg)
            .await?;
        sqlx::query("INSERT INTO fleet_devices(owner_id,kind,name,token_hash,deadline_secs,threshold,last_seen,due_at)
           VALUES($1,'host','private-host',$2,90,75,now(),now()+interval '1 hour')")
           .bind(u.id).bind(u.id.as_bytes().as_slice()).execute(pg).await?;
    }
    sqlx::query("INSERT INTO fleet_samples(device_id,cpu,memory,disk) SELECT id,43,88,27 FROM fleet_devices WHERE owner_id=$1").bind(owner.id).execute(pg).await?;
    sqlx::query("INSERT INTO fleet_events(device_id,state,muted) SELECT id,'warning',false FROM fleet_devices WHERE owner_id=$1").bind(owner.id).execute(pg).await?;
    let mut cfg: crate::config::AppConfig = config::Config::builder()
        .add_source(config::File::from_str(
            include_str!("../../../config.example.toml"),
            config::FileFormat::Toml,
        ))
        .build()?
        .try_deserialize()?;
    assert!(cfg.integrations.channels.is_empty() && cfg.integrations.assistant.is_none());
    cfg.integrations = serde_json::from_value(
        json!({"assistant":{"provider":"ollama","model":"local","owners":[owner.id]}}),
    )?;
    cfg.integrations.validate()?;
    let redis = crate::cache::connect(&cfg.redis)?;
    let state = State(Arc::new(AppState::new(cfg, pg.clone(), redis).await?));
    assert!(status(state.clone(), Extension(account(Role::User)))
        .await
        .is_err());
    let load = |u| status(state.clone(), Extension(u));
    let data = load(owner.clone()).await?.0;
    assert_eq!(data["summary"]["hosts"], 1);
    assert_eq!(data["summary"]["peakMemory"], 88);
    assert_eq!(data["summary"]["open"], 1);
    assert!(data["daily"].is_null());
    let other_data = load(other.clone()).await?.0;
    assert!(other_data["assistant"].is_null());
    assert_eq!(other_data["summary"]["open"], 0);
    assert!(other_data["summary"]["peakMemory"].is_null());

    test_delivery(&state.0, owner.id).await?;
    let review = |u| {
        preview(
            state.clone(),
            Extension(u),
            Json(Preview {
                intent: Intent::Triage,
            }),
        )
    };
    assert!(review(other.clone()).await.is_err());
    let data = review(owner.clone()).await?.0;
    let nonce: Uuid = serde_json::from_value(data["nonce"].clone())?;
    let prompt = data["prompt"].as_str().unwrap();
    assert!(!prompt.contains("private-host") && !prompt.contains(&owner.id.to_string()));
    let approve = || Approval {
        nonce,
        confirmed: true,
    };
    let binding = assistant(&state.0, owner.id).unwrap().binding().unwrap();
    assert!(consume(
        pg,
        owner.id,
        Approval {
            nonce,
            confirmed: false
        },
        &binding
    )
    .await
    .is_err());
    assert!(consume(pg, other.id, approve(), &binding).await.is_err());
    assert!(consume(pg, owner.id, approve(), &[0]).await.is_err());
    assert_eq!(consume(pg, owner.id, approve(), &binding).await?, prompt);
    assert!(consume(pg, owner.id, approve(), &binding).await.is_err());
    let next = review(owner.clone()).await?.0;
    let again = Approval {
        nonce: serde_json::from_value(next["nonce"].clone())?,
        confirmed: true,
    };
    assert!(consume(pg, owner.id, again, &binding).await.is_err());

    assert!(change_channel(
        state.clone(),
        Extension(owner.clone()),
        Json(Subscription {
            kind: Kind::Feishu,
            enabled: true
        })
    )
    .await
    .is_err());
    assert!(set_daily(pg, owner.id, 24).await.is_err());
    set_daily(pg, owner.id, 1).await?;
    sqlx::query("UPDATE automation_daily SET next_at=now()-interval '1 minute'")
        .execute(pg)
        .await?;
    worker::daily(&state.0).await?;
    worker::daily(&state.0).await?;
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM system_messages WHERE target_user_id=$1 AND title='每日运维巡检'"
        )
        .bind(owner.id)
        .fetch_one(pg)
        .await?,
        1
    );
    assert!(load(owner.clone()).await?.0["daily"]["report"]
        .as_str()
        .unwrap()
        .contains("88%"));
    set_daily(pg, owner.id, -1).await?;
    assert!(load(owner.clone()).await?.0["daily"].is_null());
    sqlx::query("UPDATE users SET role='user' WHERE id=$1")
        .bind(owner.id)
        .execute(pg)
        .await?;
    assert!(events(&state.0, owner.id).await.is_err());
    Ok(())
}

async fn test_delivery(state: &AppState, owner: Uuid) -> anyhow::Result<()> {
    let pg = &state.pg;
    let kind = Kind::Feishu;
    let binding = b"test-profile";
    sqlx::query("INSERT INTO automation_channels(owner_id,kind,binding,enabled_since) VALUES($1,'feishu',$2,now()-interval '1 hour')")
        .bind(owner).bind(binding.as_slice()).execute(pg).await?;
    let due = || sqlx::query("UPDATE automation_channels SET next_at=now()").execute(pg);
    let count =
        || sqlx::query_scalar::<_, i64>("SELECT count(*) FROM automation_receipts").fetch_one(pg);

    worker::deliver(state, owner, kind, b"changed", async |_| {
        panic!("different destination")
    })
    .await?;
    worker::deliver(state, owner, kind, binding, async |_| None).await?;
    assert_eq!(count().await?, 0);
    assert!(
        sqlx::query_scalar::<_, bool>(
            "SELECT failures=1 AND next_at>now() FROM automation_channels"
        )
        .fetch_one(pg)
        .await?
    );
    due().await?;
    worker::deliver(state, owner, kind, binding, async |body| {
        assert!(body.contains("主机资源") && !body.contains("private-host"));
        Some(())
    })
    .await?;
    assert_eq!(count().await?, 1);
    due().await?;
    worker::deliver(state, owner, kind, binding, async |_| {
        panic!("duplicate notification")
    })
    .await?;

    sqlx::query("UPDATE fleet_events SET ended_at=now()")
        .execute(pg)
        .await?;
    sqlx::query("INSERT INTO fleet_events(device_id,state,muted) SELECT id,'overdue',true FROM fleet_devices WHERE owner_id=$1")
      .bind(owner).execute(pg).await?;
    due().await?;
    worker::deliver(state, owner, kind, binding, async |body| {
        assert!(body.contains("恢复") && !body.contains("心跳逾期") && !body.contains("提醒"));
        Some(())
    })
    .await?;
    assert_eq!(count().await?, 2);
    Ok(())
}
