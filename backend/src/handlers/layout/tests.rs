use super::*;
use crate::models::{Icon, Role, Widget};
use serde_json::json;
use sqlx::PgPool;
use time::OffsetDateTime;

fn uid(id: u128) -> Uuid {
    Uuid::from_u128(id)
}

fn request(id: u128, group: u128, to: u128, target: Option<u128>) -> DropRequest {
    DropRequest {
        kind: Kind::Icon,
        id: uid(id),
        source_group_id: uid(group),
        source_folder_id: None,
        target_group_id: uid(to),
        target_id: target.map(uid),
        index: None,
    }
}

fn sample() -> Board {
    let mut b = Board::default();
    for id in 1..=4 {
        let icon = Icon {
            id: uid(id),
            group_id: uid(if id <= 2 { 10 } else { 11 }),
            name: format!("link-{id}"),
            url: Some(format!("https://example.test/{id}")),
            sub: Some("sub".into()),
            title: Some("title".into()),
            cta: Some("cta".into()),
            size: "pill-size".into(),
            letter: None,
            color: 1,
            image_url: None,
            image_style: "plain".into(),
            image_radius: "rounded".into(),
            is_folder: false,
            iframe_preview: true,
            sort_order: id as i32,
            grid_x: None,
            grid_y: None,
            font_size: "lg".into(),
            text_align: "left".into(),
            created_at: OffsetDateTime::now_utc(),
            updated_at: OffsetDateTime::now_utc(),
        };
        b.icons.insert(icon.id, icon);
    }
    for (id, kind) in [(5, "clock"), (6, "search")] {
        let w = Widget {
            id: uid(id),
            group_id: uid(11),
            widget_type: kind.to_owned(),
            w_span: 2,
            w_row: None,
            config: json!({}),
            sort_order: 1,
            grid_x: None,
            grid_y: None,
            created_at: OffsetDateTime::now_utc(),
            updated_at: OffsetDateTime::now_utc(),
        };
        b.widgets.insert(w.id, w);
    }
    b
}

#[test]
fn icon_only_reorder_keeps_widget_positions_and_rejects_stale_ids() {
    let mut b = sample();
    b.widgets.get_mut(&uid(5)).unwrap().sort_order = 4;
    assert!(b.reorder_icons(uid(11), &[uid(3)]).is_err());
    assert!(b.reorder_icons(uid(11), &[uid(3), uid(3)]).is_err());
    assert!(b.reorder_icons(uid(11), &[uid(1), uid(3)]).is_err());
    b.reorder_icons(uid(11), &[uid(4), uid(3)]).unwrap();
    assert_eq!(b.icons[&uid(4)].sort_order, 0);
    assert_eq!(b.widgets[&uid(5)].sort_order, 1);
    assert_eq!(b.icons[&uid(3)].sort_order, 2);
}

#[test]
fn mixed_move_respects_index_and_excludes_floating_search() {
    let mut b = sample();
    let mut r = request(2, 10, 11, None);
    r.index = Some(1);
    b.apply(r, true).unwrap();
    assert_eq!(b.widgets[&uid(5)].sort_order, 0);
    assert_eq!(b.icons[&uid(2)].sort_order, 1);
    assert_eq!(b.icons[&uid(3)].sort_order, 2);
    assert_eq!(b.widgets[&uid(6)].sort_order, 1);
    let mut w = request(5, 11, 10, None);
    w.kind = Kind::Widget;
    b.apply(w, true).unwrap();
    assert_eq!(b.widgets[&uid(5)].group_id, uid(10));
    assert_eq!(b.widgets[&uid(5)].sort_order, 1);
    w.id = uid(6);
    assert!(b.apply(w, true).is_err());
}

#[test]
fn folder_merge_flattens_without_losing_links_and_dissolves_in_order() {
    let mut b = sample();
    b.apply(request(2, 10, 10, Some(1)), true).unwrap();
    b.apply(request(4, 11, 11, Some(3)), true).unwrap();
    b.apply(request(1, 10, 11, Some(3)), true).unwrap();
    assert_eq!(b.children.len(), 4);
    assert!(b.children.values().all(|c| c.folder_icon_id == uid(3)));
    let mut r = request(3, 11, 11, None);
    r.kind = Kind::Dissolve;
    b.apply(r, true).unwrap();
    assert!(b.children.is_empty());
    let mut icons = b.icons.into_values().collect::<Vec<_>>();
    icons.sort_by_key(|i| i.sort_order);
    assert_eq!(
        icons.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(),
        ["link-3", "link-4", "link-1", "link-2"]
    );
    assert!(icons
        .iter()
        .all(|i| i.size == "pill-size" && i.iframe_preview && i.text_align == "left"));
}

#[test]
fn child_drag_can_reorder_or_cross_folders_and_collapse() {
    let mut b = sample();
    b.apply(request(2, 10, 10, Some(1)), true).unwrap();
    b.apply(request(4, 11, 11, Some(3)), true).unwrap();
    let mut r = request(2, 10, 10, Some(1));
    r.kind = Kind::FolderItem;
    r.source_folder_id = Some(uid(1));
    r.index = Some(0);
    b.apply(r, true).unwrap();
    assert_eq!(b.children[&uid(2)].sort_order, 0);
    assert!(b
        .reorder_children(uid(10), uid(1), &[uid(2), uid(2)])
        .is_err());
    r.target_group_id = uid(11);
    r.target_id = Some(uid(3));
    b.apply(r, true).unwrap();
    assert!(!b.icons[&uid(1)].is_folder);
    assert_eq!(b.icons[&uid(1)].name, "link-1");
    assert_eq!(b.children[&uid(2)].folder_icon_id, uid(3));
    assert_eq!(b.children[&uid(2)].sort_order, 0);
    assert_eq!(b.children.len(), 3);
    r.source_group_id = uid(11);
    r.source_folder_id = Some(uid(3));
    r.target_id = None;
    b.apply(r, true).unwrap();
    assert_eq!(b.icons[&uid(2)].sort_order, 0);
    assert_eq!(b.icons[&uid(2)].size, "pill-size");
    assert_eq!(b.children.len(), 2);
}

#[test]
fn edit_child_distinguishes_missing_from_explicit_null_and_delete_collapses() {
    let mut b = sample();
    b.apply(request(2, 10, 10, Some(1)), true).unwrap();
    let patch = serde_json::from_value(json!({
        "name": "changed", "title": null, "imageUrl": "/assets/icon.svg"
    }))
    .unwrap();
    b.edit_child(uid(10), uid(1), uid(2), patch).unwrap();
    let c = &b.children[&uid(2)];
    assert_eq!(c.name, "changed");
    assert_eq!(c.title, None);
    assert_eq!(c.url.as_deref(), Some("https://example.test/2"));
    assert_eq!(c.image_url.as_deref(), Some("/assets/icon.svg"));
    let patch = serde_json::from_value(json!({"imageUrl":null})).unwrap();
    b.edit_child(uid(10), uid(1), uid(2), patch).unwrap();
    assert_eq!(b.children[&uid(2)].image_url, None);
    b.take_child(uid(10), uid(1), uid(2), true).unwrap();
    assert!(b.children.is_empty());
    assert_eq!(b.icons[&uid(1)].name, "link-1");
    assert!(!b.icons[&uid(1)].is_folder);
}

#[test]
fn invalid_source_group_self_merge_and_wrong_folder_are_rejected() {
    assert!(sample().apply(request(1, 11, 11, Some(3)), true).is_err());
    assert!(sample().apply(request(1, 10, 10, Some(1)), true).is_err());
    let mut b = sample();
    b.apply(request(2, 10, 10, Some(1)), true).unwrap();
    assert!(b.take_child(uid(11), uid(3), uid(2), true).is_err());
    assert!(b.reorder_children(uid(10), uid(1), &[uid(2)]).is_err());
}

async fn save(pool: &PgPool, actor: &SessionUser, r: DropRequest) -> AppResult<LayoutResponse> {
    store::change(
        pool,
        actor,
        vec![r.source_group_id, r.target_group_id],
        "drop",
        |board| board.apply(r, true),
    )
    .await
}

// Run with NAVHUB_LAYOUT_TEST_URL=postgres://.../layout_tests cargo test --locked
// handlers::layout::tests::postgres -- --ignored. Requires a disposable PostgreSQL DB.
#[tokio::test]
#[ignore = "requires NAVHUB_LAYOUT_TEST_URL pointing to a local layout_tests database"]
async fn postgres_atomic_merge_undo_permissions_and_concurrent_drop() -> anyhow::Result<()> {
    let url = std::env::var("NAVHUB_LAYOUT_TEST_URL")?;
    let endpoint = url::Url::parse(&url)?;
    assert!(matches!(
        endpoint.host_str(),
        Some("127.0.0.1" | "localhost")
    ));
    assert_eq!(endpoint.path(), "/layout_tests");
    let pool = PgPool::connect(&url).await?;
    sqlx::migrate!().run(&pool).await?;
    let actor = SessionUser {
        id: Uuid::new_v4(),
        username: Uuid::new_v4().to_string(),
        email: format!("{}@example.test", Uuid::new_v4()),
        role: Role::User,
    };
    sqlx::query("INSERT INTO users(id,username,email,role) VALUES($1,$2,$3,'user')")
        .bind(actor.id)
        .bind(&actor.username)
        .bind(&actor.email)
        .execute(&pool)
        .await?;
    let groups: Vec<Uuid> = sqlx::query_scalar(
        "INSERT INTO groups (name,owner_id) VALUES ('first',$1),('second',$1) RETURNING id",
    )
    .bind(actor.id)
    .fetch_all(&pool)
    .await?;
    let (left, right) = (groups[0], groups[1]);
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "INSERT INTO icons (group_id, name, size, sort_order) VALUES
         ($1,'a','lg',0), ($1,'b','pill-size',1), ($2,'c','sq',0), ($2,'d','sq',1) RETURNING id",
    )
    .bind(left)
    .bind(right)
    .fetch_all(&pool)
    .await?;
    let widget: Uuid = sqlx::query_scalar(
        "INSERT INTO widgets(group_id,widget_type,config,sort_order)
         VALUES($1,'notes','{\"test\":true}',2) RETURNING id",
    )
    .bind(left)
    .fetch_one(&pool)
    .await?;
    let mut tx = pool.begin().await?;
    assert_eq!(next_order(&mut tx, &actor, left).await?, 3);
    assert_eq!(next_order(&mut tx, &actor, right).await?, 2);
    tx.rollback().await?;
    let mut tokens = Vec::new();
    for n in 0..12 {
        let order = if n % 2 == 0 {
            [ids[1], ids[0]]
        } else {
            [ids[0], ids[1]]
        };
        let saved = store::change(&pool, &actor, vec![left], "order", |b| {
            b.reorder_icons(left, &order)
        })
        .await?;
        tokens.push(saved.undo_id.unwrap());
    }
    assert!(store::undo(&pool, &actor, tokens[0]).await.is_err());
    assert!(store::undo(&pool, &actor, tokens[1]).await.is_err());
    assert!(store::undo(&pool, &actor, tokens[10]).await.is_err());
    for token in tokens.into_iter().skip(2).rev() {
        store::undo(&pool, &actor, token).await?;
    }
    let first = DropRequest {
        kind: Kind::Icon,
        id: ids[1],
        source_group_id: left,
        source_folder_id: None,
        target_group_id: left,
        target_id: Some(ids[0]),
        index: None,
    };
    // A legacy nonfolder with a hidden child must not be cascade-deleted. Verify
    // that the destination conversion and inserted members roll back together.
    let guard: Uuid = sqlx::query_scalar(
        "INSERT INTO folder_items (folder_icon_id,name) VALUES ($1,'guard') RETURNING id",
    )
    .bind(ids[1])
    .fetch_one(&pool)
    .await?;
    assert!(matches!(
        save(&pool, &actor, first).await,
        Err(AppError::Conflict(_))
    ));
    let target: (bool, i64) = sqlx::query_as(
        "SELECT is_folder, (SELECT COUNT(*) FROM folder_items WHERE folder_icon_id=$1)
         FROM icons WHERE id=$1",
    )
    .bind(ids[0])
    .fetch_one(&pool)
    .await?;
    assert_eq!(target, (false, 0));
    let cleanup = sqlx::query("DELETE FROM folder_items WHERE id=$1")
        .bind(guard)
        .execute(&pool)
        .await?;
    assert_eq!(cleanup.rows_affected(), 1);
    let response = save(&pool, &actor, first).await?;
    let token = response.undo_id.unwrap();
    assert_eq!(response.icons[0].folder_items[1].id, ids[1]);
    assert_eq!(response.widgets[0].sort_order, 1);
    let other = SessionUser {
        id: Uuid::new_v4(),
        ..actor.clone()
    };
    assert!(matches!(
        store::undo(&pool, &other, token).await,
        Err(AppError::Conflict(_))
    ));
    assert!(matches!(
        save(&pool, &other, first).await,
        Err(AppError::Forbidden(_))
    ));
    let reverted = store::undo(&pool, &actor, token).await?;
    assert_eq!(reverted.icons.len(), 2);
    assert_eq!(reverted.icons[1].size, "pill-size");
    assert_eq!(reverted.icons[0].size, "lg");
    assert_eq!(reverted.widgets[0].sort_order, 2);
    assert!(store::undo(&pool, &actor, token).await.is_err());

    save(&pool, &actor, first).await?;
    save(
        &pool,
        &actor,
        DropRequest {
            id: ids[3],
            source_group_id: right,
            target_group_id: right,
            target_id: Some(ids[2]),
            ..first
        },
    )
    .await?;
    let merge = DropRequest {
        id: ids[0],
        target_group_id: right,
        target_id: Some(ids[2]),
        ..first
    };
    let (one, two) = tokio::join!(save(&pool, &actor, merge), save(&pool, &actor, merge));
    assert!(matches!(
        (&one, &two),
        (Ok(_), Err(AppError::Conflict(_))) | (Err(AppError::Conflict(_)), Ok(_))
    ));
    let merged = one.or(two)?;
    assert_eq!(merged.icons.len(), 1);
    assert_eq!(
        merged.icons[0]
            .folder_items
            .iter()
            .map(|it| it.name.as_str())
            .collect::<Vec<_>>(),
        ["c", "d", "a", "b"]
    );
    assert_eq!(merged.widgets[0].id, widget);
    let unmerged = store::undo(&pool, &actor, merged.undo_id.unwrap()).await?;
    assert_eq!(unmerged.icons.len(), 2);
    assert!(unmerged.icons.iter().all(|i| i.folder_items.len() == 2));

    let extract = DropRequest {
        kind: Kind::FolderItem,
        source_folder_id: Some(ids[0]),
        target_group_id: right,
        target_id: None,
        index: Some(0),
        ..first
    };
    let moved = save(&pool, &actor, extract).await?;
    let single = moved.icons.iter().find(|i| i.id == ids[0]).unwrap();
    assert!(!single.is_folder);
    assert_eq!(single.size, "lg");
    let former_child = moved.icons.iter().find(|i| i.id == ids[1]).unwrap();
    assert_eq!((former_child.group_id, former_child.sort_order), (right, 0));
    sqlx::query("UPDATE icons SET name='later' WHERE id=$1")
        .bind(ids[1])
        .execute(&pool)
        .await?;
    assert!(matches!(
        store::undo(&pool, &actor, moved.undo_id.unwrap()).await,
        Err(AppError::Conflict(_))
    ));
    let name: String = sqlx::query_scalar("SELECT name FROM icons WHERE id=$1")
        .bind(ids[1])
        .fetch_one(&pool)
        .await?;
    assert_eq!(name, "later");
    sqlx::query("DELETE FROM users WHERE id=$1")
        .bind(actor.id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[test]
fn draft_folder_respects_explicit_first_slot() {
    let mut b = sample();
    let mut drop = request(2, 10, 10, Some(1));
    drop.index = Some(0);
    b.apply(drop, true).unwrap();
    assert_eq!(b.children[&uid(2)].sort_order, 0);
    assert_eq!(b.children.len(), 2);
}

#[test]
fn batch_preserves_grid_order_and_rejects_duplicates_and_wrong_groups() {
    let req = |ids: Vec<u128>, merge| BatchRequest {
        ids: ids.into_iter().map(uid).collect(),
        source_group_id: uid(10),
        target_group_id: uid(if merge { 10 } else { 11 }),
        merge,
    };
    let mut b = sample();
    assert!(b.batch(req(vec![2, 2], true)).is_err());
    assert!(b.batch(req(vec![1, 3], false)).is_err());
    b.batch(req(vec![2, 1], false)).unwrap();
    assert_eq!(b.icons[&uid(1)].group_id, uid(11));
    assert!(b.icons[&uid(2)].sort_order > b.icons[&uid(1)].sort_order);
    let mut b = sample();
    b.batch(req(vec![2, 1], true)).unwrap();
    assert!(b.icons[&uid(1)].is_folder);
    assert_eq!(b.children.len(), 2);
}
