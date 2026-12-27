//! The bot that writes to people in Telegram when something waits for their decision ("Telegram notifications" in
//! `docs/api.md`). A person connects it on the site: a one-time link opens the bot, Start ties the chat to them. Once
//! a thing waits no more, the bot deletes its message: the chat keeps only what still needs an answer.

use crate::{
    App, E, J, R,
    auth::{Viewer, invite_token, sha256_hex},
    measurements, shipments, waiting,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::FromRow;
use std::time::Duration;
use tokio::sync::OnceCell;
use uuid::Uuid;

/// How long Telegram holds a request for updates when there are none.
const POLL: Duration = Duration::from_secs(50);
const RETRY: Duration = Duration::from_secs(5);
const NOTIFY: Duration = Duration::from_secs(5);
const TAKE: &str =
    "INSERT INTO telegram_notices (user_id, about, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING";
const OFF: E = E::Conflict("Telegram notifications are not set up on the server.");

pub struct Bot {
    token: String,
    /// The public address of the site, for links in messages.
    site: String,
    pub api: String,
    name: OnceCell<String>,
}

/// Why Telegram did not do what it was asked.
#[derive(Debug, PartialEq)]
enum Fail {
    /// The person blocked the bot or deleted the account.
    Gone,
    /// This message will not pass the next time either.
    Refused,
    Later,
}

impl Bot {
    pub fn new(token: String, site: &str) -> Self {
        Bot {
            token,
            site: site.trim_end_matches('/').to_owned(),
            api: "https://api.telegram.org".into(),
            name: OnceCell::new(),
        }
    }

    async fn call(&self, app: &App, method: &str, body: Value) -> Result<Value, Fail> {
        // The address has the token in it: no error is logged with it.
        let later = |error: reqwest::Error| {
            tracing::warn!(error = %error.without_url(), method, "telegram");
            Fail::Later
        };
        let response = app
            .http
            .post(format!("{}/bot{}/{method}", self.api, self.token))
            .timeout(POLL + Duration::from_secs(10))
            .json(&body)
            .send()
            .await
            .map_err(later)?;
        let status = response.status();
        let mut answer: Value = response.json().await.map_err(later)?;
        if answer["ok"] == true {
            return Ok(answer["result"].take());
        }
        let reason = answer["description"].as_str().unwrap_or_default();
        let fail = failure(status, reason);
        if fail != Fail::Gone {
            tracing::warn!(%status, reason, method, "telegram");
        }
        Err(fail)
    }

    async fn name(&self, app: &App) -> R<&str> {
        self.name
            .get_or_try_init(|| async {
                let me = self.call(app, "getMe", json!({})).await.ok();
                me.and_then(|me| me["username"].as_str().map(str::to_owned))
                    .ok_or(E::Conflict("Telegram is not responding. Try again later."))
            })
            .await
            .map(String::as_str)
    }

    /// `text` is HTML: what people and agents wrote goes through `escape`. Gives the id of the message.
    async fn send(
        &self,
        app: &App,
        chat: i64,
        text: &str,
        button: Option<(&str, String)>,
    ) -> Result<Option<i64>, Fail> {
        let mut body = json!({"chat_id": chat, "text": text, "parse_mode": "HTML",
            "link_preview_options": {"is_disabled": true}});
        if let Some((text, url)) = button {
            body["reply_markup"] =
                json!({"inline_keyboard": [[{"text": text, "url": url, "style": "primary"}]]});
        }
        let message = self.call(app, "sendMessage", body).await?;
        Ok(message["message_id"].as_i64())
    }
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn failure(status: StatusCode, reason: &str) -> Fail {
    match status {
        StatusCode::FORBIDDEN => Fail::Gone,
        StatusCode::BAD_REQUEST if reason.contains("chat not found") => Fail::Gone,
        StatusCode::BAD_REQUEST => Fail::Refused,
        _ => Fail::Later,
    }
}

/* ---------- Settings of a person ---------- */

async fn settings(app: &App, user: Uuid) -> R<Json<Value>> {
    let linked: Option<(String, bool)> = sqlx::query_as(
        "SELECT account, enabled FROM telegram_links WHERE user_id = $1 AND chat_id IS NOT NULL",
    )
    .bind(user)
    .fetch_optional(&app.pool)
    .await?;
    let enabled = linked.as_ref().is_some_and(|(_, enabled)| *enabled);
    let account = linked.map(|(account, _)| account);
    Ok(Json(
        json!({"available": app.telegram.is_some(), "account": account, "enabled": enabled}),
    ))
}

pub async fn get(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.human()?;
    settings(&app, viewer.id).await
}

/// A one-time link to the bot. The chat connected before stays until Start is pressed.
pub async fn connect(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.human()?;
    let bot = app.telegram.as_ref().ok_or(OFF)?;
    let name = bot.name(&app).await?;
    let code = invite_token();
    sqlx::query(
        "INSERT INTO telegram_links (user_id, code_hash, code_expires_at)
         VALUES ($1, $2, now() + interval '15 minutes')
         ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, code_expires_at = EXCLUDED.code_expires_at",
    )
    .bind(viewer.id)
    .bind(sha256_hex(&code))
    .execute(&app.pool)
    .await?;
    Ok(Json(
        json!({"url": format!("https://t.me/{name}?start={code}")}),
    ))
}

#[derive(Deserialize)]
pub struct Input {
    enabled: bool,
}

pub async fn patch(viewer: Viewer, State(app): State<App>, J(input): J<Input>) -> R<Json<Value>> {
    viewer.human()?;
    let changed = sqlx::query(
        "UPDATE telegram_links SET enabled = $2, since = CASE WHEN enabled THEN since ELSE now() END
         WHERE user_id = $1 AND chat_id IS NOT NULL",
    )
    .bind(viewer.id)
    .bind(input.enabled)
    .execute(&app.pool)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(E::Conflict("Connect Telegram first."));
    }
    settings(&app, viewer.id).await
}

pub async fn remove(viewer: Viewer, State(app): State<App>) -> R<StatusCode> {
    viewer.human()?;
    sqlx::query("DELETE FROM telegram_links WHERE user_id = $1")
        .bind(viewer.id)
        .execute(&app.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- What people write to the bot ---------- */

#[derive(Deserialize)]
struct Update {
    update_id: i64,
    message: Option<Message>,
}

#[derive(Deserialize)]
struct Message {
    chat: Chat,
    #[serde(default)]
    text: String,
}

#[derive(Deserialize)]
struct Chat {
    id: i64,
    #[serde(rename = "type")]
    kind: String,
    username: Option<String>,
    first_name: Option<String>,
}

/// Answers people who open the bot, for as long as the server runs.
pub async fn listen(app: App) {
    let mut offset = 0;
    while app.telegram.is_some() {
        if receive(&app, &mut offset).await.is_none() {
            tokio::time::sleep(RETRY).await;
        }
    }
}

/// Waits for the next messages and answers them; `None` if Telegram did not give them.
pub async fn receive(app: &App, offset: &mut i64) -> Option<()> {
    let bot = app.telegram.as_ref()?;
    let ask = json!({"offset": *offset, "timeout": POLL.as_secs(), "allowed_updates": ["message"]});
    let updates = bot.call(app, "getUpdates", ask).await.ok()?;
    for update in updates.as_array()? {
        // One that cannot be read must not come again and again.
        *offset = (*offset).max(update["update_id"].as_i64()? + 1);
        let Ok(Update {
            update_id,
            message: Some(message),
        }) = serde_json::from_value(update.clone())
        else {
            continue;
        };
        if message.chat.kind != "private" {
            continue;
        }
        let code = message.text.strip_prefix("/start ").map(str::trim);
        let text = match link(app, &message.chat, code).await {
            Ok(text) => text,
            Err(error) => {
                tracing::error!(?error, update_id, "connecting Telegram");
                "Could not connect Telegram. Get a new link on the site.".into()
            }
        };
        let button = ("Open Domovoi", bot.site.clone());
        bot.send(app, message.chat.id, &text, Some(button))
            .await
            .ok();
    }
    Some(())
}

/// Ties the chat to the person who was given the code, and says what to answer.
async fn link(app: &App, chat: &Chat, code: Option<&str>) -> R<String> {
    let Some(code) = code else {
        return Ok("To get notifications, open Settings → Profile in Domovoi and choose “Connect Telegram”.".into());
    };
    let account = match (&chat.username, &chat.first_name) {
        (Some(username), _) => format!("@{username}"),
        (None, name) => name.clone().unwrap_or_default(),
    };
    let name: Option<String> = sqlx::query_scalar(
        "UPDATE telegram_links l SET chat_id = $2, account = $3, enabled = true, since = now(),
                code_hash = NULL, code_expires_at = NULL
         FROM users u WHERE u.id = l.user_id AND l.code_hash = $1 AND l.code_expires_at > now()
         RETURNING u.name",
    )
    .bind(sha256_hex(code))
    .bind(chat.id)
    .bind(account)
    .fetch_optional(&app.pool)
    .await?;
    Ok(match name {
        Some(name) => format!(
            "Telegram is connected to the profile “{}” in Domovoi. I'll write when something needs your decision.",
            escape(&name)
        ),
        None => "The link has expired or was already used. Get a new one in Domovoi: Settings → Profile.".into(),
    })
}

/* ---------- Notices ---------- */

#[derive(FromRow)]
struct Notice {
    user_id: Uuid,
    chat_id: i64,
    about: Uuid,
    at: DateTime<Utc>,
    kind: String,
    slug: String,
    /// Of the issue; for a measurement and a release the id of the project.
    identifier: String,
    /// Of the issue; for a measurement and a release the name of the project.
    title: String,
    /// The agent that asks; empty for a stage.
    agent: String,
    /// What got worse in a measurement, how a release ended.
    #[sqlx(default)]
    details: String,
}

/// Tells people what waits for them, for as long as the server runs.
pub async fn watch(app: App) {
    let mut ticks = tokio::time::interval(NOTIFY);
    ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        ticks.tick().await;
        if let Err(error) = notify(&app).await {
            tracing::error!(?error, "telegram notices");
        }
    }
}

/// Whom a thing waits for is the same as on the site ("Waiting for you"), but an idea is the person's own draft and no news.
/// A project the agents have finished comes too, as the issue with the result.
/// A stage somebody moved to themselves is not news to them.
async fn due(app: &App) -> R<Vec<Notice>> {
    Ok(sqlx::query_as(&format!(
        "WITH asks AS (
             {}
             UNION ALL
             SELECT r.id, 'ready', r.id, b.stage_at, i.creator_id, ''
             FROM project_builds b JOIN issues i ON i.id = b.issue_id JOIN issues r ON r.id = b.result_id
             WHERE b.stage = 'done'
         )
         SELECT l.user_id, l.chat_id, a.about, a.at, a.kind, w.slug, w.key || '-' || i.number AS identifier, i.title,
                a.agent
         FROM asks a
         JOIN issues i ON i.id = a.issue_id
         JOIN workspaces w ON w.id = i.workspace_id
         JOIN members m ON m.workspace_id = w.id
         JOIN telegram_links l ON l.user_id = m.user_id AND l.enabled AND l.chat_id IS NOT NULL
         WHERE a.at > GREATEST(l.since, now() - interval '1 day') AND a.kind <> 'idea'
           AND i.archived_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = i.project_id AND p.archived_at IS NOT NULL)
           AND (a.person IS NULL OR a.person = l.user_id)
           AND (a.kind IN ('question', 'client') OR l.user_id IS DISTINCT FROM
                (SELECT v.actor_id FROM activity v WHERE v.issue_id = i.id AND v.kind = 'stage'
                 ORDER BY v.seq DESC LIMIT 1))
           AND NOT EXISTS (SELECT 1 FROM telegram_notices n
                           WHERE n.user_id = l.user_id AND n.about = a.about AND n.at = a.at)
         ORDER BY a.at",
        waiting::asks()
    ))
    .fetch_all(&app.pool)
    .await?)
}

#[derive(FromRow)]
struct Measured {
    user_id: Uuid,
    chat_id: i64,
    about: Uuid,
    at: DateTime<Utc>,
    slug: String,
    workspace_id: Uuid,
    project_id: Uuid,
}

/// What got worse in projects that are measured on a schedule. The message waits for the commit behind it, but no longer
/// than three hours; the commit found after that comes in one more message.
async fn worsened(app: &App) -> R<Vec<Notice>> {
    let measured: Vec<Measured> = sqlx::query_as(
        "SELECT l.user_id, l.chat_id, x.id AS about, x.at, w.slug, w.id AS workspace_id, x.project_id
         FROM (SELECT *, COALESCE(finished_at, created_at + interval '3 hours') AS at FROM measurements) x
         JOIN workspaces w ON w.id = x.workspace_id
         JOIN projects p ON p.id = x.project_id AND p.archived_at IS NULL
         JOIN recurrences r ON r.project_id = p.id AND r.measure AND NOT r.paused
         JOIN members m ON m.workspace_id = w.id
         JOIN telegram_links l ON l.user_id = m.user_id AND l.enabled AND l.chat_id IS NOT NULL
         WHERE x.at <= now() AND x.at > GREATEST(l.since, now() - interval '1 day')
           AND NOT EXISTS (SELECT 1 FROM telegram_notices n
                           WHERE n.user_id = l.user_id AND n.about = x.id AND n.at = x.at)
         ORDER BY x.at",
    )
    .fetch_all(&app.pool)
    .await?;
    let mut notices = Vec::new();
    for x in measured {
        let Some((title, details)) =
            measurements::bad_news(app, x.workspace_id, x.project_id, x.about).await?
        else {
            // Looked at once: nothing to tell about it.
            sqlx::query(TAKE)
                .bind(x.user_id)
                .bind(x.about)
                .bind(x.at)
                .execute(&app.pool)
                .await?;
            continue;
        };
        notices.push(Notice {
            user_id: x.user_id,
            chat_id: x.chat_id,
            about: x.about,
            at: x.at,
            kind: "measurement".into(),
            slug: x.slug,
            identifier: x.project_id.to_string(),
            title,
            agent: String::new(),
            details,
        });
    }
    Ok(notices)
}

/// Releases of projects that have ended.
async fn shipped(app: &App) -> R<Vec<Notice>> {
    let ended = shipments::ended(app).await?;
    let notice = |x: shipments::Ended| Notice {
        user_id: x.user_id,
        chat_id: x.chat_id,
        about: x.about,
        at: x.at,
        kind: if x.done { "shipped" } else { "unshipped" }.into(),
        slug: x.slug,
        identifier: x.project_id.to_string(),
        title: x.project,
        agent: String::new(),
        details: x.details,
    };
    Ok(ended.into_iter().map(notice).collect())
}

#[derive(FromRow)]
struct Sent {
    user_id: Uuid,
    about: Uuid,
    at: DateTime<Utc>,
    chat_id: i64,
    message_id: i64,
}

/// Deletes the messages about what waits for the person no more: an answered question, a stage that has passed, an
/// archived issue. Whatever `due` would send still waits here, or a message would come and go again and again.
async fn clear(app: &App, bot: &Bot) -> R<()> {
    let gone: Vec<Sent> = sqlx::query_as(&format!(
        "SELECT n.user_id, n.about, n.at, n.chat_id, n.message_id FROM telegram_notices n
         WHERE n.message_id IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM ({}) a JOIN issues i ON i.id = a.issue_id
             WHERE a.about = n.about AND a.at = n.at AND (a.person IS NULL OR a.person = n.user_id)
               AND i.archived_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = i.project_id AND p.archived_at IS NOT NULL))",
        waiting::asks()
    ))
    .fetch_all(&app.pool)
    .await?;
    for sent in gone {
        let message = json!({"chat_id": sent.chat_id, "message_id": sent.message_id});
        // Too old to delete, or the chat is gone: nothing more to do about it.
        if let Err(Fail::Later) = bot.call(app, "deleteMessage", message).await {
            break;
        }
        // Forgotten: if it waits again, it is told again.
        sqlx::query("DELETE FROM telegram_notices WHERE user_id = $1 AND about = $2 AND at = $3")
            .bind(sent.user_id)
            .bind(sent.about)
            .bind(sent.at)
            .execute(&app.pool)
            .await?;
    }
    Ok(())
}

/// Sends what has not been sent yet and deletes what waits no more.
pub async fn notify(app: &App) -> R<()> {
    let Some(bot) = &app.telegram else {
        return Ok(());
    };
    clear(app, bot).await?;
    sqlx::query("DELETE FROM telegram_notices WHERE at < now() - interval '2 days'")
        .execute(&app.pool)
        .await?;
    let notices = due(app)
        .await?
        .into_iter()
        .chain(worsened(app).await?)
        .chain(shipped(app).await?);
    for notice in notices {
        // Taken before it is sent: two servers do not send the same one.
        let taken = sqlx::query(TAKE)
            .bind(notice.user_id)
            .bind(notice.about)
            .bind(notice.at)
            .execute(&app.pool)
            .await?;
        if taken.rows_affected() == 0 {
            continue;
        }
        let url = match notice.kind.as_str() {
            "measurement" => format!(
                "{}/w/{}/measurements/{}",
                bot.site, notice.slug, notice.identifier
            ),
            "shipped" | "unshipped" => format!(
                "{}/w/{}/shipments?project={}",
                bot.site, notice.slug, notice.identifier
            ),
            _ => format!("{}/w/{}/issue/{}", bot.site, notice.slug, notice.identifier),
        };
        let button = Some(("Open", url));
        match bot.send(app, notice.chat_id, &words(&notice), button).await {
            // News that waits for nothing stays in the chat.
            Ok(Some(message))
                if !matches!(
                    notice.kind.as_str(),
                    "ready" | "measurement" | "shipped" | "unshipped"
                ) =>
            {
                sqlx::query(
                    "UPDATE telegram_notices SET chat_id = $4, message_id = $5
                     WHERE user_id = $1 AND about = $2 AND at = $3",
                )
                .bind(notice.user_id)
                .bind(notice.about)
                .bind(notice.at)
                .bind(notice.chat_id)
                .bind(message)
                .execute(&app.pool)
                .await?;
            }
            Ok(_) | Err(Fail::Refused) => {}
            Err(Fail::Gone) => {
                sqlx::query("UPDATE telegram_links SET chat_id = NULL WHERE chat_id = $1")
                    .bind(notice.chat_id)
                    .execute(&app.pool)
                    .await?;
            }
            Err(Fail::Later) => {
                sqlx::query(
                    "DELETE FROM telegram_notices WHERE user_id = $1 AND about = $2 AND at = $3",
                )
                .bind(notice.user_id)
                .bind(notice.about)
                .bind(notice.at)
                .execute(&app.pool)
                .await?;
                // The rest would wait for the same timeout.
                break;
            }
        }
    }
    Ok(())
}

fn words(notice: &Notice) -> String {
    let agent = match notice.agent.as_str() {
        "" => "An agent".into(),
        name => escape(name),
    };
    let head = match notice.kind.as_str() {
        "question" => format!("💬 <b>{agent} is waiting for your answer</b>"),
        "build" => "📐 <b>A project is waiting for your decision</b>".into(),
        "ready" => "🎉 <b>A project is ready to look at</b>".into(),
        "model" => "🧊 <b>A 3D model is waiting for you</b>".into(),
        "reference" => "🎨 <b>A reference is waiting for you</b>".into(),
        "article" => "📝 <b>An article is waiting for you</b>".into(),
        "deal" => "🤝 <b>A client's request is waiting for you</b>".into(),
        "client" => "⏰ <b>It is time to write to a client</b>".into(),
        "measurement" => "📉 <b>Measurement: it got worse</b>".into(),
        "shipped" => "🚀 <b>Release finished</b>".into(),
        "unshipped" => "⚠️ <b>Release failed</b>".into(),
        _ => "🎬 <b>A video is waiting for you</b>".into(),
    };
    let title = escape(&notice.title);
    let issue = format!("<b>{}</b>\n{title}", notice.identifier);
    let (about, note) = match notice.kind.as_str() {
        "measurement" | "shipped" | "unshipped" => {
            (format!("<b>{title}</b>"), escape(&notice.details))
        }
        _ => (issue, String::new()),
    };
    format!("{head}\n<blockquote>{about}</blockquote>\n{note}")
        .trim_end()
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_lost_chat_is_disconnected() {
        use StatusCode as S;
        for (status, reason, fail) in [
            (
                S::FORBIDDEN,
                "Forbidden: bot was blocked by the user",
                Fail::Gone,
            ),
            (S::BAD_REQUEST, "Bad Request: chat not found", Fail::Gone),
            (
                S::BAD_REQUEST,
                "Bad Request: BUTTON_URL_INVALID",
                Fail::Refused,
            ),
            (S::UNAUTHORIZED, "Unauthorized", Fail::Later),
            (S::TOO_MANY_REQUESTS, "Too Many Requests", Fail::Later),
            (S::BAD_GATEWAY, "", Fail::Later),
        ] {
            assert_eq!(failure(status, reason), fail, "{reason}");
        }
    }

    #[test]
    fn a_message_names_the_issue_and_keeps_its_markup() {
        let notice = Notice {
            user_id: Uuid::nil(),
            chat_id: 1,
            about: Uuid::nil(),
            at: Utc::now(),
            kind: "question".into(),
            slug: "studio".into(),
            identifier: "DOM-12".into(),
            title: "Payment <b> & receipts".into(),
            agent: "Codex".into(),
            details: String::new(),
        };
        assert_eq!(
            words(&notice),
            "💬 <b>Codex is waiting for your answer</b>\n<blockquote><b>DOM-12</b>\nPayment &lt;b&gt; &amp; receipts</blockquote>"
        );
    }
}
