//! Outbound destinations are operator-defined. DNS answers are validated and
//! pinned for this request. Never log transport errors (bot tokens in URLs).
use super::*;
use anyhow::ensure;
use lettre::{
    transport::smtp::{
        authentication::Credentials,
        client::{Tls, TlsParameters},
    },
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::net::SocketAddr;
use tokio::net::lookup_host;
use url::Url;

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Config {
    pub channels: Vec<Channel>,
    pub assistant: Option<Assistant>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Feishu,
    Wecom,
    Telegram,
    Smtp,
}

impl Kind {
    pub fn key(self) -> &'static str {
        match self {
            Self::Feishu => "feishu",
            Self::Wecom => "wecom",
            Self::Telegram => "telegram",
            Self::Smtp => "smtp",
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Channel {
    pub owner_id: Uuid,
    pub kind: Kind,
    credential_env: String,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Openai,
    Deepseek,
    Ollama,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Assistant {
    pub provider: Provider,
    pub model: String,
    pub owners: Vec<Uuid>,
    endpoint: Option<String>,
    key_env: Option<String>,
}

fn valid_env(name: &str, prefix: &str) -> bool {
    name.len() <= 96
        && name.strip_prefix(prefix).is_some_and(|tail| {
            !tail.is_empty()
                && tail
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
        })
}

impl Config {
    pub fn validate(&self) -> anyhow::Result<()> {
        let mut seen = std::collections::HashSet::new();
        ensure!(
            self.channels.len() <= 32,
            "integrations.channels 最多 32 项"
        );
        for c in &self.channels {
            ensure!(
                seen.insert((c.owner_id, c.kind)) && valid_env(&c.credential_env, "NAVHUB_ALERT_"),
                "告警渠道重复或凭据变量名无效"
            );
        }
        if let Some(ai) = &self.assistant {
            ensure!(
                !ai.owners.is_empty()
                    && ai.owners.len() <= 32
                    && !ai.model.is_empty()
                    && ai.model.len() <= 128
                    && ai
                        .model
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-._:/".contains(&b)),
                "请检查助手模型名和授权用户"
            );
            ensure!(
                ai.url().is_some(),
                "助手地址须为 HTTPS chat/completions 或本机 Ollama"
            );
            ensure!(
                match ai.provider {
                    Provider::Ollama => ai.key_env.is_none(),
                    _ => ai
                        .key_env
                        .as_ref()
                        .is_some_and(|s| valid_env(s, "NAVHUB_AI_")),
                },
                "助手凭据配置无效"
            );
        }
        Ok(())
    }
}

fn secret(env: &str) -> Option<String> {
    std::env::var(env)
        .ok()
        .filter(|v| !v.trim().is_empty() && v.len() <= 4096 && !v.contains(['\n', '\r']))
}

impl Assistant {
    pub fn url(&self) -> Option<Url> {
        let input = match self.provider {
            Provider::Openai => self
                .endpoint
                .as_deref()
                .unwrap_or("https://api.openai.com/v1/chat/completions"),
            Provider::Deepseek if self.endpoint.is_none() => {
                "https://api.deepseek.com/v1/chat/completions"
            }
            Provider::Ollama if self.endpoint.is_none() => {
                "http://127.0.0.1:11434/v1/chat/completions"
            }
            _ => return None,
        };
        let u = Url::parse(input).ok()?;
        if self.provider == Provider::Ollama {
            return Some(u);
        }
        (u.scheme() == "https"
            && u.username().is_empty()
            && u.password().is_none()
            && u.query().is_none()
            && u.fragment().is_none()
            && u.domain().is_some()
            && u.path().ends_with("/chat/completions"))
        .then_some(u)
    }
    pub fn binding(&self) -> Option<Vec<u8>> {
        let mut h = Sha256::new().chain_update(serde_json::to_vec(self).ok()?);
        if let Some(e) = &self.key_env {
            h.update(secret(e)?)
        }
        Some(h.finalize().to_vec())
    }
    pub async fn ask(&self, prompt: &str, expected: &[u8]) -> Option<String> {
        let key = if let Some(e) = &self.key_env {
            Some(secret(e)?)
        } else {
            None
        };
        let mut h = Sha256::new().chain_update(serde_json::to_vec(self).ok()?);
        if let Some(k) = &key {
            h.update(k)
        }
        if h.finalize().as_slice() != expected {
            return None;
        }
        let body = json!({"model": self.model,"messages":[{"role":"user","content":prompt}],"stream":false});
        let data = post(self.url()?, body, key, self.provider == Provider::Ollama).await?;
        let text = data["choices"][0]["message"]["content"].as_str()?.trim();
        (!text.is_empty()).then(|| text.chars().take(4000).collect())
    }
}

pub enum Transport {
    Chat(Kind, Url, Option<String>),
    Mail(Mail),
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Mail {
    host: String,
    username: String,
    password: String,
    from: String,
    to: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Telegram {
    token: String,
    chat_id: i64,
}

impl Channel {
    pub fn load(&self) -> Option<(Transport, Vec<u8>)> {
        let value = secret(&self.credential_env)?;
        let binding = Sha256::digest(value.as_bytes()).to_vec();
        Some((Transport::parse(self.kind, &value)?, binding))
    }
}

fn valid_key(v: &str) -> bool {
    !v.is_empty()
        && v.len() <= 256
        && v.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
}

impl Transport {
    fn parse(kind: Kind, v: &str) -> Option<Self> {
        let (url, chat) = match kind {
            Kind::Feishu if valid_key(v) => (
                format!("https://open.feishu.cn/open-apis/bot/v2/hook/{v}"),
                None,
            ),
            Kind::Wecom if valid_key(v) => (
                format!("https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key={v}"),
                None,
            ),
            Kind::Telegram => {
                let t: Telegram = serde_json::from_str(v).ok()?;
                let (id, token) = t.token.split_once(':')?;
                if id.parse::<u64>().is_err() || !valid_key(token) || t.chat_id == 0 {
                    return None;
                }
                (
                    format!("https://api.telegram.org/bot{}/sendMessage", t.token),
                    Some(t.chat_id.to_string()),
                )
            }
            Kind::Smtp => {
                let m: Mail = serde_json::from_str(v).ok()?;
                if m.username.is_empty()
                    || m.password.is_empty()
                    || m.host.is_empty()
                    || !m
                        .host
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
                    || m.from.parse::<lettre::Address>().is_err()
                    || m.to.parse::<lettre::Address>().is_err()
                {
                    return None;
                }
                return Some(Self::Mail(m));
            }
            _ => return None,
        };
        Some(Self::Chat(kind, Url::parse(&url).ok()?, chat))
    }
    pub async fn send(self, text: &str) -> Option<()> {
        match self {
            Self::Mail(m) => m.send(text).await,
            Self::Chat(kind, url, chat) => {
                let body = match kind {
                    Kind::Feishu => json!({"msg_type":"text","content":{"text":text}}),
                    Kind::Wecom => json!({"msgtype":"text","text":{"content":text}}),
                    Kind::Telegram => json!({"chat_id":chat?,"text":text}),
                    _ => return None,
                };
                let res = post(url, body, None, false).await?;
                let ok = match kind {
                    Kind::Feishu => {
                        res["code"] == 0 || res["code"].is_null() && res["StatusCode"] == 0
                    }
                    Kind::Wecom => res["errcode"] == 0,
                    Kind::Telegram => res["ok"] == true,
                    _ => false,
                };
                ok.then_some(())
            }
        }
    }
}

async fn resolve(host: &str, port: u16) -> Option<Vec<SocketAddr>> {
    let addrs: Vec<_> = lookup_host((host, port)).await.ok()?.collect();
    (!addrs.is_empty()
        && addrs
            .iter()
            .all(|a| crate::service_probe::allowed(a.ip(), false)))
    .then_some(addrs)
}

async fn post(url: Url, body: Value, key: Option<String>, local: bool) -> Option<Value> {
    let mut builder = reqwest::Client::builder()
        .no_proxy()
        .retry(reqwest::retry::never())
        .redirect(reqwest::redirect::Policy::none());
    if local {
        if url.as_str() != "http://127.0.0.1:11434/v1/chat/completions" {
            return None;
        }
    } else {
        let host = url.domain()?;
        let addrs = resolve(host, url.port_or_known_default()?).await?;
        builder = builder.https_only(true).resolve_to_addrs(host, &addrs);
    }
    let mut request = builder.build().ok()?.post(url).json(&body);
    if let Some(token) = key {
        request = request.bearer_auth(token)
    }
    let mut response = request.send().await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let mut buf = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if buf.len() + chunk.len() > 128 * 1024 {
            return None;
        }
        buf.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&buf).ok()
}

impl Mail {
    async fn send(self, text: &str) -> Option<()> {
        let addr = resolve(&self.host, 465)
            .await?
            .into_iter()
            .find(|s| s.is_ipv4())?;
        let message = Message::builder()
            .from(self.from.parse::<lettre::Address>().ok()?.into())
            .to(self.to.parse::<lettre::Address>().ok()?.into())
            .subject("NavHub · 监控事件")
            .body(text.to_owned())
            .ok()?;
        let tls = TlsParameters::new(self.host).ok()?;
        let transport =
            AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(addr.ip().to_string())
                .port(465)
                .tls(Tls::Wrapper(tls))
                .credentials(Credentials::new(self.username, self.password))
                .build();
        transport.send(message).await.ok().map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn restricted_transports() {
        for k in [Kind::Feishu, Kind::Wecom] {
            assert!(Transport::parse(k, "secret-key").is_some());
            assert!(Transport::parse(k, "https://example.test/key").is_none());
            assert!(Transport::parse(k, "token&redirect=").is_none());
        }
        assert!(Transport::parse(
            Kind::Telegram,
            r#"{"token":"123:bot_secret","chat_id":-123}"#
        )
        .is_some());
        assert!(
            Transport::parse(Kind::Telegram, r#"{"token":"123:bot_secret","chat_id":0}"#).is_none()
        );
        assert!(Transport::parse(Kind::Smtp,r#"{"host":"smtp.example.test","username":"me","password":"password","from":"me@example.test","to":"recipient@example.test"}"#).is_some());
        assert!(resolve("127.0.0.1", 465).await.is_none());
        assert!(resolve("::1", 465).await.is_none());
        assert!(post(
            Url::parse("http://localhost:11434/v1/chat/completions").unwrap(),
            json!({}),
            None,
            true
        )
        .await
        .is_none());
    }
}
