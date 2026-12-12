use super::*;
use axum::response::{Html, IntoResponse, Response};
use std::fmt::Write;

#[derive(Serialize)]
pub(super) struct Snapshot {
    pub title: String,
    pub services: Vec<Row>,
}

#[derive(Serialize, sqlx::FromRow)]
pub(super) struct Row {
    pub alias: String,
    pub status: String,
}

// A single snapshot with explicit projections. Never serialize private service structs.
pub(super) async fn snapshot(
    pg: &PgPool,
    id: Uuid,
    targets: &[service_probe::Target],
) -> AppResult<Option<Snapshot>> {
    let mut tx = pg.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let title=sqlx::query_scalar::<_,String>("SELECT p.title FROM service_portals p JOIN users u ON p.owner_id=u.id WHERE p.id=$1 AND u.role IN ('admin','superadmin')")
        .bind(id).fetch_optional(&mut *tx).await?;
    let Some(title) = title else { return Ok(None) };
    let ids: Vec<_> = targets.iter().map(|t| t.id.as_str()).collect();
    let keys: Vec<_> = targets
        .iter()
        .map(|t| format!("{}:{}", t.id, t.identity))
        .collect();
    let limits: Vec<_> = targets.iter().map(|t| t.interval_secs as i32 * 3).collect();
    let services=sqlx::query_as::<_,Row>(
        "SELECT i.alias,CASE WHEN t.key IS NULL THEN 'unknown' WHEN s.maintenance THEN 'maintenance'
            WHEN r.checked_at IS NULL OR r.checked_at < now()-make_interval(secs=>t.ttl) THEN 'unknown'
            ELSE r.state END AS status
         FROM service_portal_items i
         JOIN service_entries s ON s.id=i.entry_id
         LEFT JOIN unnest($2::text[],$3::text[],$4::int[]) AS t(id,key,ttl) ON t.id=s.public_target AND t.key=i.sample_key
         LEFT JOIN LATERAL (
           SELECT state,checked_at FROM service_samples
           WHERE target_id=t.key AND checked_at>=greatest(s.public_since,s.resumed_at)
           ORDER BY checked_at DESC LIMIT 1
         ) r ON TRUE
         WHERE i.page_id=$1 AND s.shared AND s.public_url<>'' AND s.public_target<>'' ORDER BY i.position")
         .bind(id).bind(ids).bind(keys).bind(limits).fetch_all(&mut *tx).await?;
    tx.commit().await?;
    Ok((!services.is_empty()).then_some(Snapshot { title, services }))
}

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub(super) fn render(snapshot: &Snapshot) -> String {
    let title = escape(&snapshot.title);
    let mut html = include_str!("status.html").replace("{{title}}", &title);
    let total = snapshot.services.len();
    let up = snapshot
        .services
        .iter()
        .filter(|s| s.status == "up")
        .count();
    let _ = write!(
        html,
        "<div class=metric><strong>{up}</strong> / {total} 项运行正常</div><ul>"
    );
    for entry in &snapshot.services {
        let (class, desc) = match entry.status.as_str() {
            "up" => ("up", "正常"),
            "down" => ("down", "不可用"),
            "slow" => ("slow", "响应慢"),
            "maintenance" => ("pause", "维护中"),
            _ => ("unknown", "暂无数据"),
        };
        let _ = write!(
            html,
            "<li><span>{}</span><b class={class}>{desc}</b></li>",
            escape(&entry.alias)
        );
    }
    html.push_str("</ul><footer>每分钟自动刷新</footer></main></body></html>");
    html
}

pub async fn public(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
) -> AppResult<Response> {
    if !state.cfg.services.publishing_enabled() {
        return Err(AppError::NotFound);
    }
    let snapshot = snapshot(&state.pg, id, &service_probe::targets(&state.cfg))
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(([
      ("content-security-policy","default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"),
      ("referrer-policy","no-referrer"),
      ("x-robots-tag","noindex, nofollow, noarchive")
    ],Html(render(&snapshot))).into_response())
}
