//! What the bots hear back from Telegram about published posts ("Statistics and comments" in `docs/api.md`): reactions
//! on the channels' messages, comments in their discussion groups and edits people make right in Telegram. The Bot API
//! gives no views and no history: everything counts from the moment the service hears it.

use crate::{
    bot_api::Fail,
    work::{Ctx, reason},
};
use chrono::{DateTime, Utc};
use domovoi::post_content::{Button, PostContent};
use serde_json::{Value, json};
use sqlx::types::Json;
use uuid::Uuid;

/* ---------- Telegram's entities as the post's HTML ---------- */

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// The opening and closing tag of an entity; `None` for those the post's HTML does not mark (links, tags, mentions).
fn tags(entity: &Value) -> Option<(String, String)> {
    let simple = |tag: &str| Some((format!("<{tag}>"), format!("</{tag}>")));
    match entity["type"].as_str()? {
        "bold" => simple("b"),
        "italic" => simple("i"),
        "underline" => simple("u"),
        "strikethrough" => simple("s"),
        "spoiler" => simple("tg-spoiler"),
        "code" => simple("code"),
        "blockquote" => simple("blockquote"),
        "expandable_blockquote" => Some(("<blockquote expandable>".into(), "</blockquote>".into())),
        "pre" => match entity["language"].as_str().filter(|l| !l.is_empty()) {
            Some(language) => Some((
                format!(
                    r#"<pre><code class="language-{}">"#,
                    escape(language).replace('"', "&quot;")
                ),
                "</code></pre>".into(),
            )),
            None => simple("pre"),
        },
        "text_link" => Some((
            format!(
                r#"<a href="{}">"#,
                escape(entity["url"].as_str()?).replace('"', "&quot;")
            ),
            "</a>".into(),
        )),
        "text_mention" => Some((
            format!(
                r#"<a href="tg://user?id={}">"#,
                entity["user"]["id"].as_i64()?
            ),
            "</a>".into(),
        )),
        "custom_emoji" => Some((
            format!(
                r#"<tg-emoji emoji-id="{}">"#,
                entity["custom_emoji_id"].as_str()?
            ),
            "</tg-emoji>".into(),
        )),
        _ => None,
    }
}

/// A message's text with its entities as the post's HTML. Offsets count UTF-16 units, as Telegram counts them.
pub fn html(text: &str, entities: &[Value]) -> String {
    struct Span {
        start: usize,
        end: usize,
        open: String,
        close: String,
    }
    let mut spans: Vec<Span> = entities
        .iter()
        .filter_map(|entity| {
            let start = entity["offset"].as_u64()? as usize;
            let end = start + entity["length"].as_u64()? as usize;
            let (open, close) = tags(entity)?;
            (end > start).then_some(Span {
                start,
                end,
                open,
                close,
            })
        })
        .collect();
    // The outer one first where two start together.
    spans.sort_by(|a, b| a.start.cmp(&b.start).then(b.end.cmp(&a.end)));
    let mut out = String::new();
    let mut stack: Vec<usize> = Vec::new();
    let mut next = 0;
    let mut at = 0;
    let mut chars = text.chars().peekable();
    loop {
        // Close what ends here; one that overlaps instead of nesting is closed and opened again.
        if let Some(lowest) = stack.iter().position(|&i| spans[i].end <= at) {
            let above: Vec<usize> = stack.drain(lowest..).collect();
            for &i in above.iter().rev() {
                out.push_str(&spans[i].close);
            }
            for i in above.into_iter().filter(|&i| spans[i].end > at) {
                out.push_str(&spans[i].open);
                stack.push(i);
            }
        }
        while next < spans.len() && spans[next].start <= at {
            out.push_str(&spans[next].open);
            stack.push(next);
            next += 1;
        }
        let Some(c) = chars.next() else { break };
        out.push_str(&escape(&c.to_string()));
        at += c.len_utf16();
        if chars.peek().is_none() {
            // The end: whatever is open closes now.
            for &i in stack.iter().rev() {
                out.push_str(&spans[i].close);
            }
            stack.clear();
        }
    }
    out
}

/// The text without markup, to tell an edit of the words from the same words written another way.
fn plain(html: &str) -> String {
    let mut text = String::new();
    let mut tag = false;
    for c in html.chars() {
        match c {
            '<' => tag = true,
            '>' => tag = false,
            _ if !tag => text.push(c),
            _ => {}
        }
    }
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
}

/// The message's link buttons; `None` if it has others, which a post cannot carry.
fn buttons(message: &Value) -> Option<Vec<Vec<Button>>> {
    let Some(rows) = message["reply_markup"]["inline_keyboard"].as_array() else {
        return Some(Vec::new());
    };
    rows.iter()
        .map(|row| {
            row.as_array()?
                .iter()
                .map(|button| {
                    Some(Button {
                        text: button["text"].as_str()?.to_owned(),
                        url: button["url"].as_str()?.to_owned(),
                    })
                })
                .collect()
        })
        .collect()
}

/// The post after an edit made in Telegram to its first message, or `None` if nothing the post keeps has changed.
/// Media, the poll and the options stay: the API alone changes them.
pub fn edited(content: &PostContent, message: &Value) -> Option<PostContent> {
    if message.get("poll").is_some() {
        return None;
    }
    let (text, entities) = match message.get("text") {
        Some(text) => (text, &message["entities"]),
        None => (&message["caption"], &message["caption_entities"]),
    };
    let text = html(
        text.as_str().unwrap_or_default(),
        entities.as_array().map(Vec::as_slice).unwrap_or_default(),
    );
    let mut now = content.clone();
    now.text = text;
    // Buttons ride on the first message only when there is no album.
    if content.media.len() <= 1
        && let Some(buttons) = buttons(message)
    {
        now.buttons = buttons;
    }
    (now != *content).then_some(now)
}

/* ---------- Updates ---------- */

/// The channel of a bot by Telegram's chat id.
async fn channel(ctx: &Ctx, bot: Uuid, chat: Option<i64>) -> anyhow::Result<Option<Uuid>> {
    let Some(chat) = chat else { return Ok(None) };
    Ok(
        sqlx::query_scalar("SELECT id FROM telegram_channels WHERE bot_id = $1 AND chat_id = $2")
            .bind(bot)
            .bind(chat)
            .fetch_optional(&ctx.pool)
            .await?,
    )
}

fn time(seconds: Option<i64>) -> Option<DateTime<Utc>> {
    DateTime::from_timestamp(seconds?, 0)
}

/// Telegram's counts of the reactions on a channel's message, by emoji; a custom one is `custom:<id>`.
pub async fn reactions(ctx: &Ctx, bot: Uuid, update: &Value) -> anyhow::Result<()> {
    let Some(channel) = channel(ctx, bot, update["chat"]["id"].as_i64()).await? else {
        return Ok(());
    };
    let mut counts = serde_json::Map::new();
    for reaction in update["reactions"].as_array().into_iter().flatten() {
        let kind = &reaction["type"];
        let name = match kind["type"].as_str() {
            Some("emoji") => kind["emoji"].as_str().map(str::to_owned),
            Some("custom_emoji") => kind["custom_emoji_id"]
                .as_str()
                .map(|id| format!("custom:{id}")),
            Some("paid") => Some("paid".to_owned()),
            _ => None,
        };
        if let (Some(name), Some(count)) = (name, reaction["total_count"].as_i64()) {
            counts.insert(name, json!(count));
        }
    }
    sqlx::query(
        "INSERT INTO telegram_reactions (channel_id, message_id, reactions) VALUES ($1, $2, $3)
         ON CONFLICT (channel_id, message_id) DO UPDATE SET reactions = $3, updated_at = now()",
    )
    .bind(channel)
    .bind(update["message_id"].as_i64())
    .bind(Value::Object(counts))
    .execute(&ctx.pool)
    .await?;
    Ok(())
}

/// The copy of a channel's message that opens its thread in the discussion group.
async fn thread(ctx: &Ctx, bot: Uuid, message: &Value) -> anyhow::Result<()> {
    let origin = &message["forward_origin"];
    if message["is_automatic_forward"] != true || origin["type"] != "channel" {
        return Ok(());
    }
    let Some(channel) = channel(ctx, bot, origin["chat"]["id"].as_i64()).await? else {
        return Ok(());
    };
    sqlx::query(
        "INSERT INTO telegram_threads (channel_id, message_id, chat_id, thread_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING",
    )
    .bind(channel)
    .bind(origin["message_id"].as_i64())
    .bind(message["chat"]["id"].as_i64())
    .bind(message["message_id"].as_i64())
    .execute(&ctx.pool)
    .await?;
    Ok(())
}

/// Who wrote a message: a person by name, or the chat it was sent on behalf of.
fn author(message: &Value) -> String {
    if let Some(title) = message["sender_chat"]["title"].as_str() {
        return title.to_owned();
    }
    let from = &message["from"];
    let first = from["first_name"].as_str().unwrap_or_default();
    match from["last_name"].as_str() {
        Some(last) => format!("{first} {last}"),
        None => first.to_owned(),
    }
}

/// A message in a group: the start of a post's thread, or a comment in one. A message outside the threads of the
/// workspace's channels is not kept.
pub async fn group_message(ctx: &Ctx, bot: Uuid, message: &Value) -> anyhow::Result<()> {
    if message["is_automatic_forward"] == true {
        return thread(ctx, bot, message).await;
    }
    let reply = &message["reply_to_message"];
    if reply["is_automatic_forward"] == true {
        thread(ctx, bot, reply).await?;
    }
    let chat = message["chat"]["id"].as_i64();
    let Some(root) = message["message_thread_id"]
        .as_i64()
        .or_else(|| reply["message_id"].as_i64())
    else {
        return Ok(());
    };
    let found: Option<(Uuid, i64)> = sqlx::query_as(
        "SELECT channel_id, message_id FROM telegram_threads WHERE chat_id = $1 AND thread_id = $2",
    )
    .bind(chat)
    .bind(root)
    .fetch_optional(&ctx.pool)
    .await?;
    let Some((channel, post_message)) = found else {
        return Ok(());
    };
    let text = message["text"]
        .as_str()
        .or_else(|| message["caption"].as_str())
        .unwrap_or_default();
    let reply_to = reply["message_id"].as_i64().filter(|id| *id != root);
    let edited = time(message["edit_date"].as_i64());
    sqlx::query(
        "INSERT INTO telegram_comments (chat_id, message_id, channel_id, post_message_id, reply_to, author, text,
                                        sent_at, edited_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, now()), $9)
         ON CONFLICT (chat_id, message_id) DO UPDATE SET author = $6, text = $7, edited_at = $9",
    )
    .bind(chat)
    .bind(message["message_id"].as_i64())
    .bind(channel)
    .bind(post_message)
    .bind(reply_to)
    .bind(author(message))
    .bind(text)
    .bind(time(message["date"].as_i64()))
    .bind(edited)
    .execute(&ctx.pool)
    .await?;
    Ok(())
}

/// A person edited the first message of a published post right in Telegram: the post takes the edit, so that the next
/// change from Domovoi does not undo it, and the post's other channels get it too.
pub async fn channel_edit(ctx: &Ctx, bot: Uuid, message: &Value) -> anyhow::Result<()> {
    let Some(channel) = channel(ctx, bot, message["chat"]["id"].as_i64()).await? else {
        return Ok(());
    };
    let found: Option<(Uuid, Json<PostContent>, Option<DateTime<Utc>>)> = sqlx::query_as(
        "SELECT p.issue_id, p.content, g.edited_at FROM telegram_post_targets g
         JOIN telegram_posts p ON p.issue_id = g.post_id
         WHERE g.channel_id = $1 AND g.state = 'sent' AND g.message_ids[1] = $2",
    )
    .bind(channel)
    .bind(message["message_id"].as_i64())
    .fetch_optional(&ctx.pool)
    .await?;
    let Some((post, content, our_edit)) = found else {
        return Ok(());
    };
    let Some(now) = edited(&content.0, message) else {
        return Ok(());
    };
    // Telegram may tell of the service's own edit: the same words, a moment after it.
    let echo = plain(&now.text) == plain(&content.0.text)
        && now.buttons == content.0.buttons
        && match (our_edit, time(message["edit_date"].as_i64())) {
            (Some(ours), Some(theirs)) => (theirs - ours).num_seconds().abs() < 60,
            _ => false,
        };
    if echo {
        return Ok(());
    }
    let mut tx = ctx.pool.begin().await?;
    sqlx::query("UPDATE telegram_posts SET content = $2, updated_at = now() WHERE issue_id = $1")
        .bind(post)
        .bind(Json(&now))
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE telegram_post_targets SET sent = $3, edited_at = now(), edit_pending = false, error = ''
         WHERE post_id = $1 AND channel_id = $2",
    )
    .bind(post)
    .bind(channel)
    .bind(Json(&now))
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE telegram_post_targets SET edit_pending = true WHERE post_id = $1 AND channel_id <> $2 AND state = 'sent'",
    )
    .bind(post)
    .bind(channel)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/* ---------- Subscribers ---------- */

/// Counts the subscribers of every working channel once a day, and finds its discussion group.
pub async fn count_members(ctx: &Ctx) -> anyhow::Result<()> {
    let channels: Vec<(Uuid, Uuid, i64)> = sqlx::query_as(
        "SELECT c.id, c.bot_id, c.chat_id FROM telegram_channels c JOIN telegram_bots b ON b.id = c.bot_id
         WHERE c.state = 'ok' AND b.state = 'ok' AND c.chat_id IS NOT NULL
           AND (c.members_at IS NULL OR c.members_at::date < current_date)",
    )
    .fetch_all(&ctx.pool)
    .await?;
    for (id, bot, chat) in channels {
        let token = ctx.token(bot).await?;
        let count = ctx
            .api
            .call(&token, "getChatMemberCount", &json!({"chat_id": chat}))
            .await;
        let members = match count {
            Ok(count) => count.as_i64(),
            Err(Fail::Later(_)) => continue,
            Err(fail) => {
                tracing::warn!(channel = %id, error = %reason(&fail), "counting subscribers");
                None
            }
        };
        let discussion = match ctx
            .api
            .call(&token, "getChat", &json!({"chat_id": chat}))
            .await
        {
            Ok(chat) => Some(chat["linked_chat_id"].as_i64()),
            Err(_) => None,
        };
        sqlx::query(
            "UPDATE telegram_channels SET members_at = now(), members = COALESCE($2, members),
                discussion_chat_id = CASE WHEN $3 THEN $4 ELSE discussion_chat_id END WHERE id = $1",
        )
        .bind(id)
        .bind(members.map(|m| m as i32))
        .bind(discussion.is_some())
        .bind(discussion.flatten())
        .execute(&ctx.pool)
        .await?;
        if let Some(members) = members {
            sqlx::query(
                "INSERT INTO telegram_channel_members (channel_id, day, members) VALUES ($1, current_date, $2)
                 ON CONFLICT (channel_id, day) DO UPDATE SET members = $2",
            )
            .bind(id)
            .bind(members as i32)
            .execute(&ctx.pool)
            .await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entity(kind: &str, offset: usize, length: usize) -> Value {
        json!({"type": kind, "offset": offset, "length": length})
    }

    #[test]
    fn writes_entities_as_the_posts_html() {
        assert_eq!(
            html("Hi <you> & me", &[entity("bold", 0, 2)]),
            "<b>Hi</b> &lt;you&gt; &amp; me"
        );
        // 👋 is two UTF-16 units.
        assert_eq!(
            html(
                "👋 bold italic",
                &[entity("bold", 3, 11), entity("italic", 8, 6)]
            ),
            "👋 <b>bold <i>italic</i></b>"
        );
        let link = json!({"type": "text_link", "offset": 0, "length": 4, "url": "https://x.y/?a=1&b=\"2\""});
        assert_eq!(
            html("site", &[link]),
            r#"<a href="https://x.y/?a=1&amp;b=&quot;2&quot;">site</a>"#
        );
        let pre = json!({"type": "pre", "offset": 0, "length": 2, "language": "rust"});
        assert_eq!(
            html("fn", &[pre]),
            r#"<pre><code class="language-rust">fn</code></pre>"#
        );
        assert_eq!(
            html(
                "quote",
                &[
                    entity("expandable_blockquote", 0, 5),
                    entity("hashtag", 0, 5)
                ]
            ),
            "<blockquote expandable>quote</blockquote>"
        );
    }

    #[test]
    fn closes_and_reopens_entities_that_overlap() {
        let out = html("abcd", &[entity("bold", 0, 3), entity("italic", 1, 3)]);
        assert_eq!(out, "<b>a<i>bc</i></b><i>d</i>");
        assert!(domovoi::post_content::html_length(&out).is_ok());
    }

    #[test]
    fn takes_an_edit_of_words_and_buttons_but_not_the_same_words_written_otherwise() {
        let content = PostContent {
            text: "<strong>Hi</strong>".into(),
            ..Default::default()
        };
        let same = json!({"text": "Hi", "entities": [entity("bold", 0, 2)]});
        assert_eq!(
            edited(&content, &same).map(|c| c.text),
            Some("<b>Hi</b>".into())
        );
        let words = json!({"text": "Hello", "entities": [entity("bold", 0, 5)],
                           "reply_markup": {"inline_keyboard": [[{"text": "Go", "url": "https://x.y"}]]}});
        let now = edited(&content, &words).unwrap();
        assert_eq!(now.text, "<b>Hello</b>");
        assert_eq!(now.buttons[0][0].url, "https://x.y");
        let unchanged = PostContent {
            text: "<b>Hi</b>".into(),
            ..Default::default()
        };
        assert!(edited(&unchanged, &same).is_none());
        assert!(edited(&unchanged, &json!({"poll": {}})).is_none());
    }

    /// Updates against a real database. Runs only when `DATABASE_DSN_TEST` is set, like the API's journey.
    #[tokio::test]
    async fn keeps_reactions_comments_and_edits_made_in_telegram() {
        let Ok(dsn) = std::env::var("DATABASE_DSN_TEST") else {
            return;
        };
        let pool = sqlx::PgPool::connect(&dsn).await.unwrap();
        domovoi::migrate(&pool).await.unwrap();
        let ctx = Ctx {
            pool: pool.clone(),
            api: crate::bot_api::BotApi::new("http://127.0.0.1:9").unwrap(),
            secrets: std::sync::Arc::new(
                domovoi::secrets::Secrets::new("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
                    .unwrap(),
            ),
            s3: None,
            http: reqwest::Client::new(),
        };
        let id = Uuid::new_v4();
        let n = (id.as_u128() % 1_000_000_000) as i64 + 1;
        let (user, ws, status, issue, bot) = (
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
            Uuid::new_v4(),
        );
        let (news, chat) = (Uuid::new_v4(), Uuid::new_v4());
        let (news_chat, chat_chat, group) = (-n, -n - 1_000_000_000, -n - 2_000_000_000);
        let seed = [
            format!(
                "INSERT INTO users (id, kind, name, account_id) VALUES ('{user}', 'human', 'Ann', '{}')",
                Uuid::new_v4()
            ),
            format!(
                "INSERT INTO workspaces (id, slug, name, key) VALUES ('{ws}', 'tg{}', 'T', 'TG')",
                &id.simple().to_string()[..12]
            ),
            format!(
                "INSERT INTO statuses (id, workspace_id, name, type, position) VALUES ('{status}', '{ws}', 'Done', 'completed', 0)"
            ),
            format!(
                "INSERT INTO issues (id, workspace_id, number, title, creator_id, status_id) VALUES ('{issue}', '{ws}', 1, 'Hi', '{user}', '{status}')"
            ),
            format!(
                "INSERT INTO telegram_bots (id, workspace_id, telegram_id, token, created_by, state) VALUES ('{bot}', '{ws}', {n}, '\\x00', '{user}', 'ok')"
            ),
            format!(
                "INSERT INTO telegram_channels (id, workspace_id, bot_id, chat_id, state) VALUES ('{news}', '{ws}', '{bot}', {news_chat}, 'ok'), ('{chat}', '{ws}', '{bot}', {chat_chat}, 'ok')"
            ),
            format!(
                r#"INSERT INTO telegram_posts (issue_id, workspace_id, content, stage, created_by) VALUES ('{issue}', '{ws}', '{{"text": "<b>Hi</b>"}}', 'published', '{user}')"#
            ),
            format!(
                r#"INSERT INTO telegram_post_targets (post_id, channel_id, state, message_ids, sent, edited_at) VALUES ('{issue}', '{news}', 'sent', '{{7}}', '{{"text": "<b>Hi</b>"}}', now() - interval '1 hour'), ('{issue}', '{chat}', 'sent', '{{3}}', '{{"text": "<b>Hi</b>"}}', NULL)"#
            ),
        ];
        for statement in seed {
            sqlx::query(&statement).execute(&pool).await.unwrap();
        }

        reactions(
            &ctx,
            bot,
            &json!({"chat": {"id": news_chat}, "message_id": 7, "reactions": [
                {"type": {"type": "emoji", "emoji": "👍"}, "total_count": 3},
                {"type": {"type": "custom_emoji", "custom_emoji_id": "55"}, "total_count": 1}]}),
        )
        .await
        .unwrap();
        let (counts,): (Value,) = sqlx::query_as(
            "SELECT reactions FROM telegram_reactions WHERE channel_id = $1 AND message_id = 7",
        )
        .bind(news)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(counts, json!({"👍": 3, "custom:55": 1}));

        // The channel's post comes to its group, then a comment, a reply to it and an edit of the reply.
        let root = json!({"message_id": 40, "chat": {"id": group}, "is_automatic_forward": true,
                          "forward_origin": {"type": "channel", "chat": {"id": news_chat}, "message_id": 7}});
        group_message(&ctx, bot, &root).await.unwrap();
        let comment = json!({"message_id": 41, "chat": {"id": group}, "date": 1_766_000_000, "text": "Nice",
                             "from": {"first_name": "Bo"}, "reply_to_message": root});
        group_message(&ctx, bot, &comment).await.unwrap();
        let reply = json!({"message_id": 42, "chat": {"id": group}, "date": 1_766_000_100, "text": "Yes",
                           "message_thread_id": 40, "from": {"first_name": "Cy"},
                           "reply_to_message": {"message_id": 41}});
        group_message(&ctx, bot, &reply).await.unwrap();
        let mut edited_reply = reply.clone();
        edited_reply["text"] = json!("Yes!");
        edited_reply["edit_date"] = json!(1_766_000_200);
        group_message(&ctx, bot, &edited_reply).await.unwrap();
        let stranger = json!({"message_id": 9, "chat": {"id": group}, "date": 1_766_000_000, "text": "Off topic"});
        group_message(&ctx, bot, &stranger).await.unwrap();
        let comments: Vec<(i64, Option<i64>, String, String)> = sqlx::query_as(
            "SELECT message_id, reply_to, author, text FROM telegram_comments WHERE channel_id = $1
             AND post_message_id = 7 ORDER BY message_id",
        )
        .bind(news)
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(
            comments,
            [
                (41, None, "Bo".into(), "Nice".into()),
                (42, Some(41), "Cy".into(), "Yes!".into())
            ]
        );

        // A person edits the post in the channel: the post takes it and the other channel gets it.
        let edit = json!({"message_id": 7, "chat": {"id": news_chat}, "edit_date": 1_766_000_300,
                          "text": "Hello", "entities": [{"type": "italic", "offset": 0, "length": 5}]});
        channel_edit(&ctx, bot, &edit).await.unwrap();
        let (content,): (Json<PostContent>,) =
            sqlx::query_as("SELECT content FROM telegram_posts WHERE issue_id = $1")
                .bind(issue)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(content.0.text, "<i>Hello</i>");
        let targets: Vec<(Uuid, bool, Json<PostContent>)> = sqlx::query_as(
            "SELECT channel_id, edit_pending, sent FROM telegram_post_targets WHERE post_id = $1",
        )
        .bind(issue)
        .fetch_all(&pool)
        .await
        .unwrap();
        for (channel, pending, sent) in targets {
            assert_eq!(pending, channel == chat);
            assert_eq!(sent.0.text == "<i>Hello</i>", channel == news);
        }
        sqlx::query("DELETE FROM workspaces WHERE id = $1")
            .bind(ws)
            .execute(&pool)
            .await
            .unwrap();
    }

    #[test]
    fn names_the_author_of_a_comment() {
        assert_eq!(
            author(&json!({"from": {"first_name": "Ann", "last_name": "Lee"}})),
            "Ann Lee"
        );
        assert_eq!(
            author(&json!({"sender_chat": {"title": "Rugs"}, "from": {"first_name": "G"}})),
            "Rugs"
        );
    }
}
