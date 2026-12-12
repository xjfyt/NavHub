//! Public data only. The path selects a fixed source, never a user-supplied URL,
//! ticker or query. A single flight per source bounds upstream traffic per instance.
use crate::{
    error::{AppError, AppResult},
    models::SessionUser,
};
use axum::{extract::Path, Extension, Json};
use serde_json::{json, Value};
use std::{
    sync::LazyLock,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

const MAX_BYTES: usize = 2 * 1024 * 1024;
const STALE_LIMIT: Duration = Duration::from_secs(4 * 3600);
const SOURCES: &[(&str, &str, u64)] = &[
    (
        "stocks",
        "https://qt.gtimg.cn/q=usAAPL,usMSFT,usNVDA,usTSLA,usAMZN,usGOOGL,usMETA,usAMD,usBABA,usTSM,sh600519,sh601318,sh600036,sh688981,sz000001,sz300750,sz002594,hk00700,hk09988,hk01810",
        60,
    ),
    (
        "exchange",
        "https://api.frankfurter.dev/v1/latest?base=USD",
        3600,
    ),
    (
        "top",
        "https://www.ithome.com/rss/",
        300,
    ),
    (
        "hn",
        "https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=16",
        300,
    ),
    (
        "nba",
        "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard",
        60,
    ),
    (
        "eng.1",
        "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard",
        60,
    ),
    (
        "esp.1",
        "https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard",
        60,
    ),
    (
        "ger.1",
        "https://site.api.espn.com/apis/site/v2/sports/soccer/ger.1/scoreboard",
        60,
    ),
    (
        "ita.1",
        "https://site.api.espn.com/apis/site/v2/sports/soccer/ita.1/scoreboard",
        60,
    ),
    (
        "fra.1",
        "https://site.api.espn.com/apis/site/v2/sports/soccer/fra.1/scoreboard",
        60,
    ),
];

#[derive(Default)]
struct Entry {
    good: Option<(Instant, i64, Value)>,
    failed: Option<Instant>,
}

impl Entry {
    fn payload(&self, source: &str) -> Value {
        let recent = self
            .good
            .as_ref()
            .filter(|(t, _, _)| t.elapsed() < STALE_LIMIT);
        json!({
            "source": source,
            "fetchedAt": recent.map(|(_,ts,_)|ts),
            "stale": recent.is_some() && self.failed.is_some(),
            "data": recent.map(|(_,_,data)|data)
        })
    }
    fn needs_update(&self, ttl: u64) -> bool {
        if self
            .failed
            .is_some_and(|t| t.elapsed() < Duration::from_secs(30))
        {
            return false;
        }
        self.good
            .as_ref()
            .is_none_or(|(t, _, _)| t.elapsed() >= Duration::from_secs(ttl))
    }
}

static CACHE: LazyLock<Vec<Mutex<Entry>>> =
    LazyLock::new(|| SOURCES.iter().map(|_| Mutex::default()).collect());
static HTTP: LazyLock<Result<reqwest::Client, reqwest::Error>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .connect_timeout(Duration::from_secs(3))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("NavHub/1.0")
        .build()
});

pub async fn feed(
    Extension(_user): Extension<SessionUser>,
    Path(source): Path<String>,
) -> AppResult<Json<Value>> {
    let idx = SOURCES
        .iter()
        .position(|(id, _, _)| *id == source)
        .ok_or(AppError::NotFound)?;
    let (id, url, ttl) = SOURCES[idx];
    let mut entry = CACHE[idx].lock().await;
    if entry.needs_update(ttl) {
        match fetch(id, url).await {
            Some(data) => {
                entry.good = Some((
                    Instant::now(),
                    time::OffsetDateTime::now_utc().unix_timestamp(),
                    data,
                ));
                entry.failed = None;
            }
            None => {
                tracing::debug!(source = id, "widget source unavailable");
                entry.failed = Some(Instant::now());
            }
        }
    }
    Ok(Json(entry.payload(id)))
}

async fn fetch(source: &str, url: &str) -> Option<Value> {
    let mut response = HTTP.as_ref().ok()?.get(url).send().await.ok()?;
    if !response.status().is_success()
        || response
            .content_length()
            .is_some_and(|n| n > MAX_BYTES as u64)
    {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if body.len() + chunk.len() > MAX_BYTES {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    parse(source, &body)
}

fn parse(source: &str, bytes: &[u8]) -> Option<Value> {
    match source {
        "stocks" => quotes(bytes),
        "top" => headlines(std::str::from_utf8(bytes).ok()?),
        _ => {
            let root: Value = serde_json::from_slice(bytes).ok()?;
            match source {
                "hn" => hacker_news(&root),
                "exchange" => exchange(&root),
                _ => games(&root),
            }
        }
    }
}

// The wire format includes GBK names. Extract only ASCII symbols, numbers and market time.
fn quotes(bytes: &[u8]) -> Option<Value> {
    let mut rows = Vec::new();
    for line in String::from_utf8_lossy(bytes).lines().take(32) {
        let Some((code, row)) = line
            .trim()
            .strip_prefix("v_")
            .and_then(|s| s.split_once("=\""))
        else {
            continue;
        };
        let cells: Vec<_> = row.split('~').take(33).collect();
        if cells.len() < 33 || !code.bytes().all(|b| b.is_ascii_alphanumeric()) {
            continue;
        }
        let (Ok(price), Ok(change)) = (cells[3].parse::<f64>(), cells[32].parse::<f64>()) else {
            continue;
        };
        if !price.is_finite() || price <= 0. || !change.is_finite() {
            continue;
        }
        let symbol = code.strip_prefix("us").unwrap_or(code);
        let digits: String = cells[30].chars().filter(char::is_ascii_digit).collect();
        if digits.len() != 14 {
            continue;
        }
        let date = format!(
            "{}-{}-{} {}:{}",
            &digits[..4],
            &digits[4..6],
            &digits[6..8],
            &digits[8..10],
            &digits[10..12]
        );
        rows.push(json!({"symbol":symbol,"price":price,"change":change,"date":date}));
    }
    (!rows.is_empty()).then_some(Value::Array(rows))
}

fn exchange(root: &Value) -> Option<Value> {
    if root["base"] != "USD" {
        return None;
    }
    let mut rates = root["rates"].as_object()?.clone();
    rates.retain(|k, v| {
        k.len() == 3
            && k.bytes().all(|b| b.is_ascii_uppercase())
            && v.as_f64().is_some_and(|v| v > 0.)
    });
    if rates.is_empty() {
        return None;
    }
    rates.insert("USD".into(), json!(1));
    Some(json!({"rates":rates,"date":root["date"].as_str()?}))
}

fn headlines(xml: &str) -> Option<Value> {
    let rows: Vec<_> = xml
        .split("<item>")
        .skip(1)
        .filter_map(|item| {
            let item = item.split_once("</item>")?.0;
            let value = |key: &str| {
                item.split_once(&format!("<{key}>"))?
                    .1
                    .split_once(&format!("</{key}>"))
                    .map(|pair| pair.0.trim())
            };
            let url = url::Url::parse(value("link")?).ok()?;
            if url.scheme() != "https"
                || url.host_str() != Some("www.ithome.com")
                || !url.username().is_empty()
                || url.password().is_some()
                || url.port().is_some()
            {
                return None;
            }
            let title = value("title")?
                .replace("&quot;", "\"")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&amp;", "&");
            if title.is_empty() {
                return None;
            }
            Some(json!({
                "title": title.chars().take(180).collect::<String>(),
                "url": url.as_str(),
                "time": value("pubDate")
            }))
        })
        .take(16)
        .collect();
    (!rows.is_empty()).then_some(Value::Array(rows))
}

fn hacker_news(root: &Value) -> Option<Value> {
    let rows: Vec<_> = root["hits"]
        .as_array()?
        .iter()
        .filter_map(|item| {
            let id = item["objectID"].as_str()?;
            if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            Some(json!({
                "title": item["title"].as_str()?.chars().take(180).collect::<String>(),
                "url": format!("https://news.ycombinator.com/item?id={id}"),
                "time": item["created_at"].as_str()
            }))
        })
        .take(16)
        .collect();
    (!rows.is_empty()).then_some(Value::Array(rows))
}

fn games(root: &Value) -> Option<Value> {
    let events = root["events"].as_array()?;
    let mut rows = Vec::new();
    for event in events.iter().take(24) {
        let status = &event["status"];
        let competitors = event["competitions"][0]["competitors"].as_array()?;
        let side = |key: &str| -> Option<Value> {
            let row = competitors.iter().find(|v| v["homeAway"] == key)?;
            Some(json!({
                "short": row["team"]["abbreviation"].as_str()?,
                "name": row["team"]["shortDisplayName"].as_str()?,
                "score": row["score"].as_str()
            }))
        };
        rows.push(json!({
            "date":event["date"].as_str()?,
            "home":side("home")?,
            "away":side("away")?,
            "state":status["type"]["state"].as_str()?,
            "phase":status["type"]["name"].as_str(),
            "clock":status["displayClock"].as_str(),
            "period":status["period"].as_u64()
        }));
    }
    Some(Value::Array(rows))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sources_are_fixed_and_distinct() {
        let mut keys = std::collections::HashSet::new();
        for &(source, url, ttl) in SOURCES {
            assert!(keys.insert(source) && url.starts_with("https://") && ttl >= 60);
        }
    }
    #[test]
    fn untrusted_links_are_not_passed_through() {
        let rss="<item><title>OK &amp; fine</title><link>https://www.ithome.com/1/test.htm</link></item><item><title>no</title><link>https://www.ithome.com.attacker.test</link></item>";
        assert_eq!(headlines(rss).unwrap()[0]["title"], "OK & fine");
        assert_eq!(headlines(rss).unwrap().as_array().unwrap().len(), 1);
        assert!(hacker_news(&json!({"hits":[{"objectID":"?x","title":"x"}]})).is_none());
    }
    #[test]
    fn stock_requires_finite_prices_and_market_time() {
        let mut fields = ["0"; 33];
        fields[3] = "123.45";
        fields[30] = "2026/12/12 15:00:00";
        fields[32] = "-0.56";
        let row = format!("v_usAAA=\"{}~\";", fields.join("~"));
        let got = quotes(row.as_bytes()).unwrap();
        assert_eq!(got[0]["date"], "2026-12-12 15:00");
        assert_eq!(got[0]["change"], -0.56);
        assert!(quotes(row.replace("123.45", "NaN").as_bytes()).is_none());
    }
    #[test]
    fn currency_requires_usd_base() {
        assert!(exchange(&json!({"base":"EUR","rates":{"USD":1}})).is_none());
        let got =
            exchange(&json!({"base":"USD","date":"2026-12-11","rates":{"EUR":0.88,"XXX":-1}}))
                .unwrap();
        assert_eq!(got["rates"], json!({"USD":1,"EUR":0.88}));
    }
    #[test]
    fn scoreboard_empty_differs_from_unavailable() {
        assert_eq!(games(&json!({"events":[]})), Some(json!([])));
        assert!(games(&json!({})).is_none());
        let got=games(&json!({"events":[{"date":"2026-12-12T15:00Z","status":{"type":{"state":"pre"}},"competitions":[{"competitors":[{"team":{"abbreviation":"A","shortDisplayName":"Alpha"},"homeAway":"away"},{"team":{"abbreviation":"B","shortDisplayName":"Beta"},"homeAway":"home"}]}]}]})).unwrap();
        assert_eq!(got[0]["home"]["short"], "B");
    }
    #[test]
    fn snapshot_ages_out_and_failure_has_backoff() {
        let mut entry = Entry {
            good: Some((Instant::now() - Duration::from_secs(100), 42, json!([1]))),
            failed: Some(Instant::now()),
        };
        assert!(!entry.needs_update(60));
        assert_eq!(entry.payload("nba")["stale"], true);
        entry.good.as_mut().unwrap().0 -= STALE_LIMIT;
        assert!(entry.payload("nba")["data"].is_null());
    }
}
