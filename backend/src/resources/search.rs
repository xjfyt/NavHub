use super::*;

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Source {
    pub id: String,
    kind: String,
    origin: String,
    token_env: Option<String>,
    template: Option<String>,
}

fn safe_link(base: &Url, path: &str) -> Option<Url> {
    let url = base.join(path).ok()?;
    (url.origin() == base.origin() && url.username().is_empty() && url.password().is_none())
        .then_some(url)
}
impl Source {
    pub fn valid(&self) -> bool {
        let Ok(url) = Url::parse(&self.origin) else {
            return false;
        };
        self.id.len() <= 60
            && !self.id.trim().is_empty()
            && !self.id.chars().any(char::is_control)
            && url.scheme() == "https"
            && url.domain().is_some()
            && url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none()
            && url.username().is_empty()
            && url.password().is_none()
            && match self.kind.as_str() {
                "link" => {
                    self.token_env.is_none()
                        && self.template.as_ref().is_some_and(|p| {
                            p.starts_with('/')
                                && p.contains("{query}")
                                && safe_link(&url, p).is_some()
                        })
                }
                "openlist" | "outline" => {
                    self.template.is_none()
                        && self.token_env.as_ref().is_some_and(|s| {
                            s.starts_with("NAVHUB_SEARCH_")
                                && s.bytes().all(|b| {
                                    b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_'
                                })
                        })
                }
                _ => false,
            }
    }

    async fn run(&self, q: &str) -> anyhow::Result<Vec<Value>> {
        let base = Url::parse(&self.origin)?;
        if let Some(t) = &self.template {
            let encoded: String = url::form_urlencoded::byte_serialize(q.as_bytes()).collect();
            let href = safe_link(&base, &t.replace("{query}", &encoded)).context("link")?;
            return Ok(vec![
                json!({"title":format!("在 {} 中搜索",self.id),"url":href.as_str()}),
            ]);
        }
        let token = std::env::var(self.token_env.as_ref().context("missing")?)?;
        ensure!(!token.trim().is_empty(), "empty token");
        let http = client(&base).await?;
        let outline = self.kind == "outline";
        let req = if outline {
            http.post(base.join("/api/documents.search")?)
                .bearer_auth(token)
                .json(&json!({"query":q,"limit":10}))
        } else {
            http.post(base.join("/api/fs/search")?)
                .header("Authorization", token)
                .json(&json!({"parent":"/","keywords":q,"page":1,"per_page":10,"password":""}))
        };
        results(&base, outline, &read(req).await?)
    }
}
fn results(base: &Url, outline: bool, data: &Value) -> anyhow::Result<Vec<Value>> {
    let rows = if outline {
        &data["data"]
    } else {
        &data["data"]["content"]
    };
    Ok(rows
        .as_array()
        .context("schema")?
        .iter()
        .take(10)
        .filter_map(|row| {
            let (name, href) = if outline {
                let doc = &row["document"];
                (
                    doc["title"].as_str()?,
                    safe_link(base, doc["url"].as_str()?)?,
                )
            } else {
                let name = row["name"].as_str()?;
                let path = row["parent"].as_str()?;
                let mut url = base.clone();
                if path
                    .split('/')
                    .chain([name])
                    .any(|s| matches!(s, "." | ".."))
                {
                    return None;
                }
                url.path_segments_mut()
                    .ok()?
                    .extend(path.split('/').filter(|p| !p.is_empty()))
                    .push(name);
                (name, url)
            };
            Some(json!({"title":name.chars().take(160).collect::<String>(),"url":href.as_str()}))
        })
        .collect())
}
pub(super) async fn list(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
) -> Json<Value> {
    let c = &state.cfg.services.resources;
    if !c.permits(&user) {
        return Json(json!([]));
    }
    Json(Value::Array(
        c.sources.iter().map(|s| json!(s.id)).collect(),
    ))
}
#[derive(Deserialize)]
pub(super) struct Query {
    source: String,
    query: String,
}
static SEARCH: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
pub(super) async fn query(
    State(state): State<Arc<AppState>>,
    Extension(user): Extension<SessionUser>,
    Json(body): Json<Query>,
) -> AppResult<Json<Vec<Value>>> {
    let c = &state.cfg.services.resources;
    if !c.permits(&user) {
        return Err(AppError::Forbidden("source_forbidden"));
    }
    let q = body.query.trim();
    if q.is_empty() || q.len() > 512 || q.chars().any(char::is_control) {
        return Err(AppError::BadRequest("搜索内容无效".into()));
    }
    let src = c
        .sources
        .iter()
        .find(|s| s.id == body.source)
        .ok_or(AppError::NotFound)?;
    let _permit = SEARCH
        .try_acquire()
        .map_err(|_| AppError::Unavailable("search_busy"))?;
    src.run(q)
        .await
        .map(Json)
        .map_err(|_| AppError::Unavailable("search_unavailable"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn search_result_origins_and_paths() {
        let u = Url::parse("https://docs.example.com/").unwrap();
        let docs = json!({"data":[{"document":{"title":"a","url":"/doc/a"}},{"document":{"title":"b","url":"//elsewhere.test/"}}]});
        assert_eq!(results(&u, true, &docs).unwrap().len(), 1);
        let files = json!({"data":{"content":[{"parent":"/a","name":"b #?.md"}]}});
        assert_eq!(
            results(&u, false, &files).unwrap()[0]["url"],
            "https://docs.example.com/a/b%20%23%3F.md"
        );
    }
}
