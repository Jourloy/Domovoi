//! The workspace's own Telegram bots and the channels they publish to ("Telegram posts" in `docs/api.md`). The API
//! only keeps them: the service `telegram/` checks every bot and channel left in `checking` and fills in what Telegram
//! says. The token goes in once, sealed, and never comes back out.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    unique,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

const OFF: E = E::Conflict("The server has no encryption key, so a bot cannot be connected.");
const BOT_MISSING: &str = "Bot not found.";
pub const CHANNEL_MISSING: &str = "Channel not found.";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Bot {
    id: Uuid,
    username: String,
    name: String,
    state: String,
    error: String,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub id: Uuid,
    bot_id: Uuid,
    chat_id: Option<i64>,
    handle: String,
    kind: String,
    pub title: String,
    pub username: String,
    rights: Value,
    pub state: String,
    error: String,
    pub project_id: Option<Uuid>,
    checked_at: Option<DateTime<Utc>>,
    /// Subscribers, as of the last count; `None` before the first.
    members: Option<i32>,
    /// The channel's discussion group: `none` — there is none, `missing` — the bot is not in it and hears no comments,
    /// `ok` — comments come in.
    discussion: String,
}

const BOT: &str = "SELECT id, username, name, state, error, created_at FROM telegram_bots";
pub const CHANNEL: &str = "SELECT c.id, c.bot_id, c.chat_id, c.handle, c.kind, c.title, c.username,
        jsonb_build_object('post', COALESCE((c.rights->>'post')::boolean, false),
                           'edit', COALESCE((c.rights->>'edit')::boolean, false),
                           'delete', COALESCE((c.rights->>'delete')::boolean, false),
                           'pin', COALESCE((c.rights->>'pin')::boolean, false)) AS rights,
        c.state, c.error, c.project_id, c.checked_at, c.members,
        CASE WHEN c.discussion_chat_id IS NULL THEN 'none'
             WHEN EXISTS (SELECT 1 FROM telegram_channels d WHERE d.bot_id = c.bot_id
                            AND d.chat_id = c.discussion_chat_id AND d.state = 'ok') THEN 'ok'
             ELSE 'missing' END AS discussion
    FROM telegram_channels c";

pub async fn channels(pool: &PgPool, workspace: Uuid) -> sqlx::Result<Vec<Channel>> {
    sqlx::query_as(&format!(
        "{CHANNEL} WHERE c.workspace_id = $1 ORDER BY lower(c.title), lower(c.handle), c.id"
    ))
    .bind(workspace)
    .fetch_all(pool)
    .await
}

async fn bot(pool: &PgPool, workspace: Uuid, id: Uuid) -> R<Bot> {
    sqlx::query_as(&format!("{BOT} WHERE workspace_id = $1 AND id = $2"))
        .bind(workspace)
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or(E::NotFound(BOT_MISSING))
}

async fn channel(pool: &PgPool, workspace: Uuid, id: Uuid) -> R<Channel> {
    sqlx::query_as(&format!(
        "{CHANNEL} WHERE c.workspace_id = $1 AND c.id = $2"
    ))
    .bind(workspace)
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(E::NotFound(CHANNEL_MISSING))
}

pub async fn get(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut bots: Vec<Bot> = sqlx::query_as(&format!(
        "{BOT} WHERE workspace_id = $1 ORDER BY created_at, id"
    ))
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    let mut autopublish: Vec<Uuid> = sqlx::query_scalar(
        "SELECT a.project_id FROM telegram_autopublish a JOIN projects p ON p.id = a.project_id
         WHERE p.workspace_id = $1",
    )
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    let mut channels = channels(&app.pool, ws.id).await?;
    if let Some(reach) = &viewer.projects {
        channels.retain(|c| c.project_id.is_some_and(|id| reach.contains(&id)));
        bots.retain(|bot| channels.iter().any(|c| c.bot_id == bot.id));
        autopublish.retain(|id| reach.contains(id));
    }
    Ok(Json(json!({
        "configured": app.secrets.is_some(),
        "bots": bots,
        "channels": channels,
        "autopublish": autopublish,
    })))
}

/// The bot's number from a token `123456:secret`, if it looks like one.
fn bot_number(token: &str) -> Option<i64> {
    let (number, secret) = token.split_once(':')?;
    let ok = secret.len() >= 30
        && secret
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    number.parse().ok().filter(|n| *n > 0 && ok)
}

#[derive(Deserialize)]
pub struct BotInput {
    token: String,
}

pub async fn bot_create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<BotInput>,
) -> R<(StatusCode, Json<Bot>)> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let secrets = app.secrets.as_ref().ok_or(OFF)?;
    let token = input.token.trim();
    let number = bot_number(token).ok_or(E::Bad(
        "This is not a bot token. @BotFather gives one that looks like 123456789:AA…",
    ))?;
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO telegram_bots (id, workspace_id, telegram_id, token, created_by)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(ws.id)
    .bind(number)
    .bind(secrets.seal(id, token))
    .bind(viewer.id)
    .execute(&app.pool)
    .await
    .map_err(|e| {
        unique(
            e,
            "This bot is already connected, here or in another workspace.",
        )
    })?;
    Ok((StatusCode::CREATED, Json(bot(&app.pool, ws.id, id).await?)))
}

pub async fn bot_check(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Bot>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    sqlx::query("UPDATE telegram_bots SET state = 'checking' WHERE workspace_id = $1 AND id = $2")
        .bind(ws.id)
        .bind(id)
        .execute(&app.pool)
        .await?;
    Ok(Json(bot(&app.pool, ws.id, id).await?))
}

pub async fn bot_delete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let done = sqlx::query("DELETE FROM telegram_bots WHERE workspace_id = $1 AND id = $2")
        .bind(ws.id)
        .bind(id)
        .execute(&app.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(BOT_MISSING));
    }
    Ok(StatusCode::NO_CONTENT)
}

/// `@name`, `name`, `t.me/name`, `https://t.me/name` or a chat number, as `getChat` takes it.
fn handle(value: &str) -> Option<String> {
    let value = value.trim();
    if let Ok(number) = value.parse::<i64>() {
        return Some(number.to_string());
    }
    let name = value
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("t.me/")
        .trim_start_matches("telegram.me/")
        .trim_start_matches('@')
        .trim_end_matches('/');
    let ok = (4..=32).contains(&name.len())
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        && name.starts_with(|c: char| c.is_ascii_alphabetic());
    ok.then(|| format!("@{name}"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelInput {
    bot_id: Uuid,
    handle: String,
}

pub async fn channel_create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<ChannelInput>,
) -> R<(StatusCode, Json<Channel>)> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    bot(&app.pool, ws.id, input.bot_id).await?;
    let handle = handle(&input.handle).ok_or(E::Bad(
        "Enter the channel as @name, a t.me/name link or a chat ID.",
    ))?;
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO telegram_channels (id, workspace_id, bot_id, handle) VALUES ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(ws.id)
    .bind(input.bot_id)
    .bind(handle)
    .execute(&app.pool)
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(channel(&app.pool, ws.id, id).await?),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelPatch {
    project_id: Option<Uuid>,
}

pub async fn channel_patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<ChannelPatch>,
) -> R<Json<Channel>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    channel(&app.pool, ws.id, id).await?;
    if let Some(project) = input.project_id {
        let (found,): (bool,) = sqlx::query_as(
            "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2)",
        )
        .bind(project)
        .bind(ws.id)
        .fetch_one(&app.pool)
        .await?;
        if !found {
            return Err(E::NotFound("Project not found."));
        }
    }
    sqlx::query("UPDATE telegram_channels SET project_id = $3 WHERE workspace_id = $1 AND id = $2")
        .bind(ws.id)
        .bind(id)
        .bind(input.project_id)
        .execute(&app.pool)
        .await?;
    Ok(Json(channel(&app.pool, ws.id, id).await?))
}

pub async fn channel_check(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Channel>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    sqlx::query(
        "UPDATE telegram_channels SET state = 'checking', error = '' WHERE workspace_id = $1 AND id = $2",
    )
    .bind(ws.id)
    .bind(id)
    .execute(&app.pool)
    .await?;
    Ok(Json(channel(&app.pool, ws.id, id).await?))
}

pub async fn channel_delete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let done = sqlx::query("DELETE FROM telegram_channels WHERE workspace_id = $1 AND id = $2")
        .bind(ws.id)
        .bind(id)
        .execute(&app.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(CHANNEL_MISSING));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct MembersQuery {
    days: Option<i64>,
}

/// Subscribers of a channel by day, oldest first: the last `days` (30 by default, up to 365).
pub async fn members_by_day(pool: &PgPool, workspace: Uuid, id: Uuid, days: i64) -> R<Vec<Value>> {
    channel(pool, workspace, id).await?;
    let rows: Vec<(chrono::NaiveDate, i32)> = sqlx::query_as(
        "SELECT day, members FROM telegram_channel_members
         WHERE channel_id = $1 AND day > current_date - $2::integer ORDER BY day",
    )
    .bind(id)
    .bind(days.clamp(1, 365) as i32)
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(day, members)| json!({"day": day, "members": members}))
        .collect())
}

pub async fn members(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    crate::Q(query): crate::Q<MembersQuery>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    Ok(Json(
        json!({"days": members_by_day(&app.pool, ws.id, id, query.days.unwrap_or(30)).await?}),
    ))
}

#[derive(Deserialize)]
pub struct AutopublishInput {
    autopublish: bool,
}

pub async fn autopublish(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<AutopublishInput>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let (found,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2)",
    )
    .bind(project)
    .bind(ws.id)
    .fetch_one(&app.pool)
    .await?;
    if !found {
        return Err(E::NotFound("Project not found."));
    }
    let query = if input.autopublish {
        "INSERT INTO telegram_autopublish (project_id) VALUES ($1) ON CONFLICT DO NOTHING"
    } else {
        "DELETE FROM telegram_autopublish WHERE project_id = $1"
    };
    sqlx::query(query).bind(project).execute(&app.pool).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_bot_number_from_a_token() {
        assert_eq!(
            bot_number("123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw"),
            Some(123456789)
        );
        assert_eq!(bot_number("123456789"), None);
        assert_eq!(bot_number("abc:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw"), None);
        assert_eq!(bot_number("1:short"), None);
    }

    #[test]
    fn reads_a_channel_the_ways_people_write_it() {
        assert_eq!(handle("@my_channel").as_deref(), Some("@my_channel"));
        assert_eq!(
            handle("https://t.me/my_channel/").as_deref(),
            Some("@my_channel")
        );
        assert_eq!(handle("t.me/my_channel").as_deref(), Some("@my_channel"));
        assert_eq!(handle("-1001234567890").as_deref(), Some("-1001234567890"));
        assert_eq!(handle("t.me/+invite"), None);
        assert_eq!(handle("@ab"), None);
    }
}
