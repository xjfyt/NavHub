use super::*;

#[derive(sqlx::FromRow, Serialize)]
pub struct Edge {
    consumer: Uuid,
    provider: Uuid,
}

pub async fn edges(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> AppResult<Json<Vec<Edge>>> {
    if user.role == Role::Guest {
        return Err(AppError::Forbidden("member_required"));
    }
    let result=sqlx::query_as::<_,Edge>(
    "SELECT e.consumer,e.provider FROM service_edges e JOIN service_entries a ON a.id=e.consumer JOIN service_entries b ON b.id=e.provider
    WHERE e.owner_id=$1 AND (a.owner_id=$1 OR a.shared) AND (b.owner_id=$1 OR b.shared) ORDER BY e.consumer,e.provider"
    ).bind(user.id).fetch_all(&state.pg).await?;
    Ok(Json(result))
}

pub async fn link(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path((consumer, provider)): Path<(Uuid, Uuid)>,
) -> AppResult<StatusCode> {
    add(&state.pg, &user, consumer, provider).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(super) async fn add(
    pg: &PgPool,
    user: &SessionUser,
    consumer: Uuid,
    provider: Uuid,
) -> AppResult<()> {
    if consumer == provider {
        return Err(AppError::BadRequest("不能依赖自身".into()));
    }
    let mut tx = pg.begin().await?;
    // Serialize edits to one personal graph. Two simultaneous individually valid
    // inserts in opposite directions must never commit a cycle.
    lock(&mut tx, user).await?;
    let rows=sqlx::query("SELECT id FROM service_entries WHERE id=ANY($1) AND (owner_id=$2 OR shared) ORDER BY id FOR SHARE")
        .bind([consumer,provider]).bind(user.id).fetch_all(&mut *tx).await?;
    if rows.len() != 2 {
        return Err(AppError::NotFound);
    }
    let cycle=sqlx::query_scalar::<_,bool>(
        "WITH RECURSIVE providers(id) AS (SELECT $2::uuid UNION SELECT e.provider FROM service_edges e JOIN providers p ON e.consumer=p.id WHERE e.owner_id=$1)
        SELECT EXISTS (SELECT FROM providers WHERE id=$3)"
    ).bind(user.id).bind(provider).bind(consumer).fetch_one(&mut *tx).await?;
    if cycle {
        return Err(AppError::Conflict("该依赖会形成循环".into()));
    }
    let total =
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM service_edges WHERE owner_id=$1")
            .bind(user.id)
            .fetch_one(&mut *tx)
            .await?;
    if total >= 500 {
        return Err(AppError::BadRequest("已达到 500 条个人依赖上限".into()));
    }
    sqlx::query("INSERT INTO service_edges(owner_id,consumer,provider) VALUES($1,$2,$3) ON CONFLICT DO NOTHING")
        .bind(user.id).bind(consumer).bind(provider).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

pub async fn unlink(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Path((consumer, provider)): Path<(Uuid, Uuid)>,
) -> AppResult<StatusCode> {
    if user.role == Role::Guest {
        return Err(AppError::Forbidden("member_required"));
    }
    sqlx::query("DELETE FROM service_edges WHERE owner_id=$1 AND consumer=$2 AND provider=$3")
        .bind(user.id)
        .bind(consumer)
        .bind(provider)
        .execute(&state.pg)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
