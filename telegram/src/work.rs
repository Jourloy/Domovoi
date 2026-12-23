//! What the service does with the database's rows: checks bots and channels left in `checking`, publishes posts whose
//! time came, edits and deletes published messages, and writes back what came of each.

use crate::{
    bot_api::{BotApi, Fail, Upload, unchanged},
    messages::{self, Request},
};
use chrono::{DateTime, Utc};
use domovoi::{post_content::PostContent, secrets::Secrets};
use serde_json::{Value, json};
use sqlx::{PgPool, types::Json};
use std::{sync::Arc, time::Duration};
use uuid::Uuid;

/// Network failures a publication survives before it is given up.
const ATTEMPTS: i32 = 5;
pub const UNKNOWN: &str = "The service stopped while sending, so it is unknown whether the post was published. Check the channel and send it again.";

#[derive(Clone)]
pub struct Ctx {
    pub pool: PgPool,
    pub api: BotApi,
    pub secrets: Arc<Secrets>,
    pub s3: Option<aws_sdk_s3::Client>,
    pub http: reqwest::Client,
}

impl Ctx {
    /// The bot's token, opened with the key the API sealed it with.
    pub async fn token(&self, bot: Uuid) -> anyhow::Result<String> {
        let (sealed,): (Vec<u8>,) = sqlx::query_as("SELECT token FROM telegram_bots WHERE id = $1")
            .bind(bot)
            .fetch_one(&self.pool)
            .await?;
        self.secrets
            .open(bot, &sealed)
            .ok_or_else(|| anyhow::anyhow!("the token of bot {bot} does not open with SECRETS_KEY"))
    }
}

/// Words for people from Telegram's.
pub fn reason(fail: &Fail) -> String {
    match fail {
        Fail::Token => {
            "Telegram does not accept the bot's token. It may have been revoked in @BotFather."
                .into()
        }
        Fail::Taken => "Telegram does not respond to this bot.".into(),
        Fail::Later(_) => "Telegram is unavailable.".into(),
        Fail::Refused(words) => {
            let lower = words.to_lowercase();
            if lower.contains("chat not found") {
                "Chat not found. Check the name. Add a private channel by its number, or make the bot an admin there and it appears on its own.".into()
            } else if lower.contains("not enough rights")
                || lower.contains("not a member")
                || lower.contains("kicked")
                || lower.contains("forbidden")
            {
                format!("The bot has no permission in this chat. Telegram: {words}")
            } else {
                format!("Telegram refused: {words}")
            }
        }
    }
}

/* ---------- Bots and channels ---------- */

pub async fn check_bots(ctx: &Ctx) -> anyhow::Result<()> {
    let bots: Vec<(Uuid,)> =
        sqlx::query_as("SELECT id FROM telegram_bots WHERE state = 'checking'")
            .fetch_all(&ctx.pool)
            .await?;
    for (bot,) in bots {
        let token = ctx.token(bot).await?;
        match ctx.api.call(&token, "getMe", &json!({})).await {
            Ok(me) => {
                sqlx::query(
                    "UPDATE telegram_bots SET state = 'ok', error = '', username = $2, name = $3 WHERE id = $1",
                )
                .bind(bot)
                .bind(me["username"].as_str().unwrap_or_default())
                .bind(me["first_name"].as_str().unwrap_or_default())
                .execute(&ctx.pool)
                .await?;
            }
            Err(Fail::Later(_)) => {}
            Err(fail) => {
                sqlx::query("UPDATE telegram_bots SET state = 'invalid', error = $2 WHERE id = $1")
                    .bind(bot)
                    .bind(reason(&fail))
                    .execute(&ctx.pool)
                    .await?;
            }
        }
    }
    Ok(())
}

/// What a bot may do in a chat, by its `ChatMember`.
pub fn rights(kind: &str, member: &Value) -> Value {
    let status = member["status"].as_str().unwrap_or_default();
    let flag = |name: &str| status == "creator" || member[name] == true;
    let admin = matches!(status, "creator" | "administrator");
    if kind == "channel" {
        json!({
            "post": flag("can_post_messages"),
            "edit": flag("can_edit_messages"),
            "delete": flag("can_delete_messages"),
            "pin": flag("can_edit_messages"),
        })
    } else {
        let member = admin
            || status == "member"
            || (status == "restricted" && member["can_send_messages"] == true);
        json!({
            "post": member,
            "edit": member,
            "delete": flag("can_delete_messages"),
            "pin": flag("can_pin_messages"),
        })
    }
}

fn chat_kind(chat: &Value) -> Option<&'static str> {
    match chat["type"].as_str()? {
        "channel" => Some("channel"),
        "supergroup" => Some("supergroup"),
        "group" => Some("group"),
        _ => None,
    }
}

fn state_of(rights: &Value) -> &'static str {
    if rights["post"] == true {
        "ok"
    } else {
        "no_rights"
    }
}

pub async fn check_channels(ctx: &Ctx) -> anyhow::Result<()> {
    let channels: Vec<(Uuid, Uuid, i64, Option<i64>, String)> = sqlx::query_as(
        "SELECT c.id, c.bot_id, b.telegram_id, c.chat_id, c.handle FROM telegram_channels c
         JOIN telegram_bots b ON b.id = c.bot_id WHERE c.state = 'checking' AND b.state = 'ok'",
    )
    .fetch_all(&ctx.pool)
    .await?;
    for (id, bot, bot_user, chat_id, handle) in channels {
        let token = ctx.token(bot).await?;
        let wanted = chat_id.map_or(json!(handle), |chat| json!(chat));
        let chat = match ctx
            .api
            .call(&token, "getChat", &json!({"chat_id": wanted}))
            .await
        {
            Ok(chat) => chat,
            Err(Fail::Later(_)) => continue,
            Err(fail) => {
                missing(ctx, id, &reason(&fail)).await?;
                continue;
            }
        };
        let Some(kind) = chat_kind(&chat) else {
            missing(ctx, id, "This is not a channel or a group.").await?;
            continue;
        };
        let chat_id = chat["id"].as_i64().unwrap_or_default();
        let member = match ctx
            .api
            .call(
                &token,
                "getChatMember",
                &json!({"chat_id": chat_id, "user_id": bot_user}),
            )
            .await
        {
            Ok(member) => member,
            Err(Fail::Later(_)) => continue,
            Err(fail) => {
                missing(ctx, id, &reason(&fail)).await?;
                continue;
            }
        };
        let rights = rights(kind, &member);
        let gone = matches!(member["status"].as_str(), Some("left" | "kicked"));
        let state = if gone { "missing" } else { state_of(&rights) };
        let error = if gone {
            "The bot is not in this chat."
        } else {
            ""
        };
        let saved = sqlx::query(
            "UPDATE telegram_channels SET chat_id = $2, kind = $3, title = $4, username = $5, rights = $6,
                state = $7, error = $8, checked_at = now(), discussion_chat_id = $9 WHERE id = $1",
        )
        .bind(id)
        .bind(chat_id)
        .bind(kind)
        .bind(chat["title"].as_str().unwrap_or_default())
        .bind(chat["username"].as_str().unwrap_or_default())
        .bind(&rights)
        .bind(state)
        .bind(error)
        .bind(chat["linked_chat_id"].as_i64())
        .execute(&ctx.pool)
        .await;
        match saved {
            Err(error)
                if error
                    .as_database_error()
                    .is_some_and(|e| e.is_unique_violation()) =>
            {
                // The bot found this chat itself before: the row typed by hand repeats it.
                sqlx::query("DELETE FROM telegram_channels WHERE id = $1")
                    .bind(id)
                    .execute(&ctx.pool)
                    .await?;
            }
            other => {
                other?;
            }
        }
    }
    Ok(())
}

async fn missing(ctx: &Ctx, id: Uuid, error: &str) -> anyhow::Result<()> {
    sqlx::query(
        "UPDATE telegram_channels SET state = 'missing', error = $2, checked_at = now() WHERE id = $1",
    )
    .bind(id)
    .bind(error)
    .execute(&ctx.pool)
    .await?;
    Ok(())
}

/// A bot was made an admin of a chat, or removed from it.
pub async fn membership(ctx: &Ctx, bot: Uuid, update: &Value) -> anyhow::Result<()> {
    let chat = &update["chat"];
    let Some(kind) = chat_kind(chat) else {
        return Ok(());
    };
    let member = &update["new_chat_member"];
    let rights = rights(kind, member);
    let state = match member["status"].as_str() {
        Some("left" | "kicked") => "left",
        _ => state_of(&rights),
    };
    sqlx::query(
        "INSERT INTO telegram_channels (id, workspace_id, bot_id, chat_id, kind, title, username, rights, state, checked_at)
         SELECT $1, workspace_id, id, $3, $4, $5, $6, $7, $8, now() FROM telegram_bots WHERE id = $2
         ON CONFLICT (bot_id, chat_id) DO UPDATE SET kind = $4, title = $5, username = $6, rights = $7, state = $8,
             error = '', checked_at = now()",
    )
    .bind(Uuid::new_v4())
    .bind(bot)
    .bind(chat["id"].as_i64())
    .bind(kind)
    .bind(chat["title"].as_str().unwrap_or_default())
    .bind(chat["username"].as_str().unwrap_or_default())
    .bind(&rights)
    .bind(state)
    .execute(&ctx.pool)
    .await?;
    Ok(())
}

/* ---------- Posts ---------- */

/// A target the service works on: the post's channel and what it needs to send there.
#[derive(sqlx::FromRow)]
struct Target {
    post_id: Uuid,
    channel_id: Uuid,
    bot_id: Uuid,
    chat_id: i64,
    username: String,
    content: Json<PostContent>,
    sent: Option<Json<PostContent>>,
    message_ids: Vec<i64>,
    attempts: i32,
}

const TARGET: &str =
    "SELECT g.post_id, g.channel_id, c.bot_id, c.chat_id, c.username, p.content, g.sent,
        g.message_ids, g.attempts
    FROM telegram_post_targets g
    JOIN telegram_posts p ON p.issue_id = g.post_id
    JOIN telegram_channels c ON c.id = g.channel_id";

/// The files of the post, read from the storage, by their place in `media`.
async fn files(
    ctx: &Ctx,
    content: &PostContent,
    wanted: &[(String, usize)],
) -> Result<Vec<Upload>, Fail> {
    let s3 = ctx
        .s3
        .as_ref()
        .ok_or_else(|| Fail::Refused("File storage is not connected to the service.".into()))?;
    let mut uploads = Vec::new();
    for (field, index) in wanted {
        let media = &content.media[*index];
        let row: Option<(String, String, String)> = sqlx::query_as(
            "SELECT file_key, file_name, content_type FROM attachments WHERE id = $1 AND upload_id IS NULL",
        )
        .bind(media.attachment_id)
        .fetch_optional(&ctx.pool)
        .await
        .map_err(|_| Fail::Later(Duration::from_secs(5)))?;
        let (key, name, content_type) = row.ok_or_else(|| {
            Fail::Refused("A file of the post was deleted from the issue.".into())
        })?;
        let url = domovoi::storage::link(s3, &key, None)
            .await
            .map_err(|_| Fail::Later(Duration::from_secs(5)))?;
        let bytes = ctx
            .http
            .get(url)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|_| Fail::Later(Duration::from_secs(5)))?
            .bytes()
            .await
            .map_err(|_| Fail::Later(Duration::from_secs(5)))?;
        uploads.push(Upload {
            field: field.clone(),
            name,
            content_type,
            bytes: bytes.to_vec(),
        });
    }
    Ok(uploads)
}

async fn run(
    ctx: &Ctx,
    token: &str,
    content: &PostContent,
    request: &Request,
    ids: &[i64],
) -> Result<Value, Fail> {
    let mut body = request.body.clone();
    if let Some(index) = request.message {
        let id = ids
            .get(index)
            .ok_or_else(|| Fail::Refused("The post's message was not found.".into()))?;
        body["message_id"] = json!(id);
    }
    let uploads = files(ctx, content, &request.files).await?;
    ctx.api.upload(token, request.method, &body, uploads).await
}

/// Ids of the messages a request sent: one, or one per item of an album.
fn sent_ids(result: &Value) -> Vec<i64> {
    match result {
        Value::Array(items) => items
            .iter()
            .filter_map(|m| m["message_id"].as_i64())
            .collect(),
        message => message["message_id"].as_i64().into_iter().collect(),
    }
}

/// Puts the failure on the target: a later try, or a stop.
async fn failed(ctx: &Ctx, target: &Target, fail: Fail, ids: &[i64]) -> anyhow::Result<()> {
    let (state, retry, error) = match &fail {
        Fail::Later(wait) if target.attempts + 1 < ATTEMPTS && ids.is_empty() => (
            "pending",
            Some(Utc::now() + chrono::Duration::from_std(*wait).unwrap_or_default()),
            String::new(),
        ),
        _ if !ids.is_empty() => (
            "failed",
            None,
            format!("Only a part of the post was published: {}", reason(&fail)),
        ),
        _ => ("failed", None, reason(&fail)),
    };
    sqlx::query(
        "UPDATE telegram_post_targets SET state = $3, retry_at = $4, error = $5, attempts = attempts + 1,
            message_ids = $6 WHERE post_id = $1 AND channel_id = $2",
    )
    .bind(target.post_id)
    .bind(target.channel_id)
    .bind(state)
    .bind(retry)
    .bind(error)
    .bind(ids)
    .execute(&ctx.pool)
    .await?;
    Ok(())
}

pub async fn publish_due(ctx: &Ctx) -> anyhow::Result<()> {
    // One at a time: a claimed target is `sending` before Telegram hears of it.
    loop {
        let claimed: Option<(Uuid, Uuid)> = sqlx::query_as(
            "UPDATE telegram_post_targets SET state = 'sending' WHERE (post_id, channel_id) = (
                SELECT g.post_id, g.channel_id FROM telegram_post_targets g
                JOIN telegram_posts p ON p.issue_id = g.post_id
                JOIN telegram_channels c ON c.id = g.channel_id
                WHERE p.stage = 'scheduled' AND g.state = 'pending' AND c.chat_id IS NOT NULL
                  AND COALESCE(p.publish_at, p.approved_at, now()) <= now()
                  AND (g.retry_at IS NULL OR g.retry_at <= now())
                ORDER BY COALESCE(p.publish_at, p.approved_at), g.post_id, g.channel_id LIMIT 1
                FOR UPDATE SKIP LOCKED)
             RETURNING post_id, channel_id",
        )
        .fetch_optional(&ctx.pool)
        .await?;
        let Some((post, channel)) = claimed else {
            break;
        };
        let target: Target = sqlx::query_as(&format!(
            "{TARGET} WHERE g.post_id = $1 AND g.channel_id = $2"
        ))
        .bind(post)
        .bind(channel)
        .fetch_one(&ctx.pool)
        .await?;
        let token = ctx.token(target.bot_id).await?;
        let content = &target.content.0;
        let mut ids = Vec::new();
        let mut outcome = Ok(());
        for request in messages::publish(content, target.chat_id) {
            match run(ctx, &token, content, &request, &[]).await {
                Ok(result) => ids.extend(sent_ids(&result)),
                Err(fail) => {
                    outcome = Err(fail);
                    break;
                }
            }
        }
        if let Err(fail) = outcome {
            failed(ctx, &target, fail, &ids).await?;
            continue;
        }
        let mut error = String::new();
        if content.pin
            && let Some(first) = ids.first()
            && let Err(fail) = ctx
                .api
                .call(
                    &token,
                    "pinChatMessage",
                    &json!({"chat_id": target.chat_id,
                    "message_id": first, "disable_notification": content.silent}),
                )
                .await
        {
            error = format!("The post was published but not pinned. {}", reason(&fail));
        }
        let url = ids
            .first()
            .map(|id| messages::link(&target.username, target.chat_id, *id))
            .unwrap_or_default();
        sqlx::query(
            "UPDATE telegram_post_targets SET state = 'sent', message_ids = $3, sent = $4, url = $5, error = $6,
                sent_at = now(), retry_at = NULL, edit_pending = false WHERE post_id = $1 AND channel_id = $2",
        )
        .bind(post)
        .bind(channel)
        .bind(&ids)
        .bind(Json(content))
        .bind(url)
        .bind(error)
        .execute(&ctx.pool)
        .await?;
    }
    // A scheduled post with nothing left to send is done, and so is its issue once the post is out everywhere.
    let mut tx = ctx.pool.begin().await?;
    let settled: Vec<(Uuid, String, Uuid)> = sqlx::query_as(
        "UPDATE telegram_posts p SET updated_at = now(), stage = CASE WHEN EXISTS (
                SELECT 1 FROM telegram_post_targets g WHERE g.post_id = p.issue_id AND g.state = 'failed')
             THEN 'failed' ELSE 'published' END
         WHERE p.stage = 'scheduled' AND COALESCE(p.publish_at, p.approved_at, now()) <= now()
           AND NOT EXISTS (SELECT 1 FROM telegram_post_targets g
                           WHERE g.post_id = p.issue_id AND g.state IN ('pending', 'sending'))
         RETURNING p.issue_id, p.stage, COALESCE(p.approved_by, p.created_by)",
    )
    .fetch_all(&mut *tx)
    .await?;
    for (issue, stage, actor) in settled {
        domovoi::posts::follow(&mut tx, issue, &stage, actor)
            .await
            .map_err(|error| anyhow::anyhow!("moving the issue of a published post: {error:?}"))?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn edit_pending(ctx: &Ctx) -> anyhow::Result<()> {
    let targets: Vec<Target> = sqlx::query_as(&format!(
        "{TARGET} WHERE g.edit_pending AND g.state = 'sent' AND (g.retry_at IS NULL OR g.retry_at <= now())"
    ))
    .fetch_all(&ctx.pool)
    .await?;
    for target in targets {
        let token = ctx.token(target.bot_id).await?;
        let content = &target.content.0;
        let sent = target
            .sent
            .as_ref()
            .map(|s| s.0.clone())
            .unwrap_or_default();
        let mut outcome: Result<(), Fail> = Ok(());
        for request in messages::edits(&sent, content, target.chat_id) {
            match run(ctx, &token, content, &request, &target.message_ids).await {
                Ok(_) => {}
                Err(fail) if unchanged(&fail) => {}
                Err(fail) => {
                    outcome = Err(fail);
                    break;
                }
            }
        }
        let (retry, error, done): (Option<DateTime<Utc>>, String, bool) = match outcome {
            Ok(()) => (None, String::new(), true),
            Err(Fail::Later(wait)) => (
                Some(Utc::now() + chrono::Duration::from_std(wait).unwrap_or_default()),
                String::new(),
                false,
            ),
            Err(fail) => (
                None,
                format!("The edit did not go through: {}", reason(&fail)),
                true,
            ),
        };
        // An edit made meanwhile keeps the flag: the content read here may already be old.
        sqlx::query(
            "UPDATE telegram_post_targets g SET retry_at = $3, error = $4,
                edit_pending = NOT $5 OR p.content IS DISTINCT FROM $6,
                sent = CASE WHEN $5 AND $4 = '' THEN $6 ELSE g.sent END,
                edited_at = CASE WHEN $5 AND $4 = '' THEN now() ELSE g.edited_at END
             FROM telegram_posts p WHERE p.issue_id = g.post_id AND g.post_id = $1 AND g.channel_id = $2",
        )
        .bind(target.post_id)
        .bind(target.channel_id)
        .bind(retry)
        .bind(error)
        .bind(done)
        .bind(Json(content))
        .execute(&ctx.pool)
        .await?;
    }
    Ok(())
}

pub async fn delete_pending(ctx: &Ctx) -> anyhow::Result<()> {
    let targets: Vec<Target> = sqlx::query_as(&format!("{TARGET} WHERE g.state = 'deleting'"))
        .fetch_all(&ctx.pool)
        .await?;
    for target in targets {
        let token = ctx.token(target.bot_id).await?;
        let result = ctx
            .api
            .call(
                &token,
                "deleteMessages",
                &json!({"chat_id": target.chat_id, "message_ids": target.message_ids}),
            )
            .await;
        let (state, error) = match result {
            Ok(_) => ("deleted", String::new()),
            Err(Fail::Later(_)) => continue,
            // The messages stay in the channel, and the post says so.
            Err(fail) => ("sent", format!("Could not delete: {}", reason(&fail))),
        };
        sqlx::query(
            "UPDATE telegram_post_targets SET state = $3, error = $4,
                message_ids = CASE WHEN $3 = 'deleted' THEN '{}' ELSE message_ids END,
                url = CASE WHEN $3 = 'deleted' THEN '' ELSE url END
             WHERE post_id = $1 AND channel_id = $2 AND state = 'deleting'",
        )
        .bind(target.post_id)
        .bind(target.channel_id)
        .bind(state)
        .bind(error)
        .execute(&ctx.pool)
        .await?;
    }
    Ok(())
}

/// After a restart: what was being sent may or may not have gone out, so it is not sent again.
pub async fn recover(ctx: &Ctx) -> anyhow::Result<()> {
    sqlx::query(
        "UPDATE telegram_post_targets SET state = 'failed', error = $1 WHERE state = 'sending'",
    )
    .bind(UNKNOWN)
    .execute(&ctx.pool)
    .await?;
    Ok(())
}

/// The bots whose updates the service listens to: every bot in `ok`.
pub async fn listening(ctx: &Ctx) -> anyhow::Result<Vec<Uuid>> {
    Ok(
        sqlx::query_scalar("SELECT id FROM telegram_bots WHERE state = 'ok'")
            .fetch_all(&ctx.pool)
            .await?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_bots_rights_in_a_channel_and_a_group() {
        let admin = json!({"status": "administrator", "can_post_messages": true, "can_edit_messages": false,
                           "can_delete_messages": true});
        assert_eq!(
            rights("channel", &admin),
            json!({"post": true, "edit": false, "delete": true, "pin": false})
        );
        let creator = json!({"status": "creator"});
        assert_eq!(rights("channel", &creator)["pin"], true);
        let member = json!({"status": "member"});
        assert_eq!(rights("supergroup", &member)["post"], true);
        assert_eq!(rights("channel", &member)["post"], false);
        assert_eq!(state_of(&rights("channel", &member)), "no_rights");
    }

    #[test]
    fn takes_message_ids_of_one_message_and_of_an_album() {
        assert_eq!(sent_ids(&json!({"message_id": 7})), vec![7]);
        assert_eq!(
            sent_ids(&json!([{"message_id": 7}, {"message_id": 8}])),
            vec![7, 8]
        );
    }
}
