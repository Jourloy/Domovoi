//! Requests to the Bot API. The address carries the token: no error is logged with it.

use reqwest::multipart::{Form, Part};
use serde_json::Value;
use std::time::Duration;

/// How long Telegram holds a request for updates when there are none.
pub const POLL: Duration = Duration::from_secs(50);

#[derive(Debug, PartialEq)]
pub enum Fail {
    /// Telegram asked to wait, or could not be reached: the same request may pass later.
    Later(Duration),
    /// The token is not valid any more.
    Token,
    /// Another program gets this bot's updates (a webhook or another poller).
    Taken,
    /// This request will not pass the next time either; Telegram's own words.
    Refused(String),
}

/// A file for a request: the field name it goes under, its name and bytes.
pub struct Upload {
    pub field: String,
    pub name: String,
    pub content_type: String,
    pub bytes: Vec<u8>,
}

#[derive(Clone)]
pub struct BotApi {
    http: reqwest::Client,
    base: String,
}

impl BotApi {
    pub fn new(base: &str) -> anyhow::Result<Self> {
        Ok(BotApi {
            http: reqwest::Client::builder()
                .timeout(POLL + Duration::from_secs(70))
                .build()?,
            base: base.trim_end_matches('/').to_owned(),
        })
    }

    pub async fn call(&self, token: &str, method: &str, body: &Value) -> Result<Value, Fail> {
        let request = self
            .http
            .post(format!("{}/bot{token}/{method}", self.base))
            .json(body);
        self.send(request, method).await
    }

    /// A request with files: the other fields go as text, objects as JSON.
    pub async fn upload(
        &self,
        token: &str,
        method: &str,
        body: &Value,
        files: Vec<Upload>,
    ) -> Result<Value, Fail> {
        if files.is_empty() {
            return self.call(token, method, body).await;
        }
        let mut form = Form::new();
        for (key, value) in body.as_object().into_iter().flatten() {
            let text = match value {
                Value::String(text) => text.clone(),
                Value::Null => continue,
                other => other.to_string(),
            };
            form = form.text(key.clone(), text);
        }
        for file in files {
            let part = Part::bytes(file.bytes)
                .file_name(file.name)
                .mime_str(&file.content_type)
                .map_err(|_| Fail::Refused("Unknown file type.".into()))?;
            form = form.part(file.field, part);
        }
        let request = self
            .http
            .post(format!("{}/bot{token}/{method}", self.base))
            .multipart(form);
        self.send(request, method).await
    }

    async fn send(&self, request: reqwest::RequestBuilder, method: &str) -> Result<Value, Fail> {
        let later = |error: reqwest::Error| {
            tracing::warn!(error = %error.without_url(), method, "telegram");
            Fail::Later(Duration::from_secs(5))
        };
        let response = request.send().await.map_err(later)?;
        let status = response.status().as_u16();
        let mut answer: Value = response.json().await.map_err(later)?;
        if answer["ok"] == true {
            return Ok(answer["result"].take());
        }
        let reason = answer["description"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let retry = answer["parameters"]["retry_after"].as_u64();
        let fail = failure(status, &reason, retry);
        tracing::warn!(status, reason, method, "telegram");
        Err(fail)
    }
}

pub fn failure(status: u16, reason: &str, retry_after: Option<u64>) -> Fail {
    match status {
        429 => Fail::Later(Duration::from_secs(retry_after.unwrap_or(5).max(1))),
        401 | 404 => Fail::Token,
        409 => Fail::Taken,
        500.. => Fail::Later(Duration::from_secs(5)),
        _ => Fail::Refused(reason.to_owned()),
    }
}

/// Telegram refuses an edit that changes nothing: for us that edit is done.
pub fn unchanged(fail: &Fail) -> bool {
    matches!(fail, Fail::Refused(reason) if reason.contains("message is not modified"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_what_to_do_after_a_failure() {
        assert_eq!(
            failure(429, "Too Many Requests", Some(12)),
            Fail::Later(Duration::from_secs(12))
        );
        assert_eq!(failure(401, "Unauthorized", None), Fail::Token);
        assert_eq!(
            failure(409, "Conflict: webhook is active", None),
            Fail::Taken
        );
        assert_eq!(
            failure(502, "Bad Gateway", None),
            Fail::Later(Duration::from_secs(5))
        );
        assert_eq!(
            failure(400, "Bad Request: chat not found", None),
            Fail::Refused("Bad Request: chat not found".into())
        );
        assert!(unchanged(&Fail::Refused(
            "Bad Request: message is not modified: specified new message content".into()
        )));
    }
}
