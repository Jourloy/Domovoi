//! The service that talks to Telegram for the workspaces' own bots ("Telegram posts" in `docs/api.md`). The API
//! keeps the data and the rules in the shared database; this one checks bots and channels, listens to each bot for the
//! chats it is made an admin of, and publishes, edits and deletes posts. One instance works at a time: Telegram gives
//! a bot's updates to one listener only, and a post must not go out twice.

mod bot_api;
mod incoming;
mod messages;
mod work;

use bot_api::{BotApi, Fail, POLL};
use domovoi::secrets::Secrets;
use serde_json::json;
use sqlx::{Connection, PgConnection, postgres::PgListener};
use std::{collections::HashMap, env, sync::Arc, time::Duration};
use tokio::task::JoinHandle;
use uuid::Uuid;
use work::Ctx;

/// Any number of its own, so that it is not anyone else's.
const LOCK: i64 = 0x7e1e_6a4d;
/// How often the service looks for work without being woken: posts whose time came, retries.
const TICK: Duration = Duration::from_secs(5);
const TAKEN: &str = "Another program (a webhook or another service) receives this bot's updates, \
                     so add new channels by hand. Publishing still works.";

fn optional(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();
    let dsn = env::var("DATABASE_DSN")?;
    let secrets = Arc::new(Secrets::new(&env::var("SECRETS_KEY")?)?);
    let s3 = match optional("MINIO_ENDPOINT") {
        Some(endpoint) => Some(domovoi::storage::client(
            &endpoint,
            &env::var("MINIO_ACCESS_KEY")?,
            &env::var("MINIO_SECRET_KEY")?,
        )),
        None => None,
    };
    let api = BotApi::new(
        &optional("TELEGRAM_API").unwrap_or_else(|| "https://api.telegram.org".into()),
    )?;
    // Held for as long as the service runs; another instance waits here.
    let mut lock = PgConnection::connect(&dsn).await?;
    tracing::info!("waiting for the lock");
    sqlx::query("SELECT pg_advisory_lock($1)")
        .bind(LOCK)
        .execute(&mut lock)
        .await?;
    tracing::info!("working");
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(5)
        .connect(&dsn)
        .await?;
    let ctx = Ctx {
        pool,
        api,
        secrets,
        s3,
        http: reqwest::Client::builder()
            .timeout(Duration::from_secs(120))
            .build()?,
    };
    work::recover(&ctx).await?;
    let mut listener = PgListener::connect_with(&ctx.pool).await?;
    listener.listen("telegram").await?;
    let mut pollers: HashMap<Uuid, JoinHandle<()>> = HashMap::new();
    let mut ticks = tokio::time::interval(TICK);
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    // A stop comes between rounds, never in the middle of sending.
    loop {
        tokio::select! {
            _ = ticks.tick() => {}
            message = listener.recv() => { message?; }
            _ = tokio::signal::ctrl_c() => break,
            _ = terminate.recv() => break,
        }
        // A batch of changes wakes the service once.
        while let Ok(message) =
            tokio::time::timeout(Duration::from_millis(300), listener.recv()).await
        {
            message?;
        }
        // Without the lock another instance may be working: stop, the container starts again.
        sqlx::query("SELECT 1").execute(&mut lock).await?;
        if let Err(error) = round(&ctx, &mut pollers).await {
            tracing::error!(error = %error, "telegram round");
        }
    }
    Ok(())
}

async fn round(ctx: &Ctx, pollers: &mut HashMap<Uuid, JoinHandle<()>>) -> anyhow::Result<()> {
    work::check_bots(ctx).await?;
    let bots = work::listening(ctx).await?;
    pollers.retain(|bot, task| {
        let keep = bots.contains(bot) && !task.is_finished();
        if !keep {
            task.abort();
        }
        keep
    });
    for bot in bots {
        pollers
            .entry(bot)
            .or_insert_with(|| tokio::spawn(listen(ctx.clone(), bot)));
    }
    work::check_channels(ctx).await?;
    incoming::count_members(ctx).await?;
    work::publish_due(ctx).await?;
    work::edit_pending(ctx).await?;
    work::delete_pending(ctx).await?;
    Ok(())
}

/// What the service asks Telegram to tell: chats the bot is added to or removed from, reactions and edits in channels,
/// and messages of groups, where the comments on channels' posts are.
const UPDATES: [&str; 5] = [
    "my_chat_member",
    "message_reaction_count",
    "edited_channel_post",
    "message",
    "edited_message",
];

/// Listens to a bot for as long as the bot is there.
async fn listen(ctx: Ctx, bot: Uuid) {
    loop {
        let wait = match poll(&ctx, bot).await {
            Ok(()) => continue,
            Err(Some(Fail::Taken)) => {
                note(&ctx, bot, TAKEN).await;
                Duration::from_secs(5 * 60)
            }
            Err(Some(Fail::Token)) => {
                sqlx::query("UPDATE telegram_bots SET state = 'checking' WHERE id = $1")
                    .bind(bot)
                    .execute(&ctx.pool)
                    .await
                    .ok();
                return;
            }
            Err(Some(Fail::Later(wait))) => wait,
            Err(_) => Duration::from_secs(30),
        };
        tokio::time::sleep(wait).await;
    }
}

async fn note(ctx: &Ctx, bot: Uuid, error: &str) {
    if let Err(error) =
        sqlx::query("UPDATE telegram_bots SET error = $2 WHERE id = $1 AND error <> $2")
            .bind(bot)
            .bind(error)
            .execute(&ctx.pool)
            .await
    {
        tracing::warn!(%error, "noting a bot's error");
    }
}

/// One long request for updates. `None` in the error: not Telegram's.
async fn poll(ctx: &Ctx, bot: Uuid) -> Result<(), Option<Fail>> {
    let token = ctx.token(bot).await.map_err(|error| {
        tracing::error!(%error, "bot token");
        None
    })?;
    let offset: i64 = sqlx::query_scalar("SELECT update_offset FROM telegram_bots WHERE id = $1")
        .bind(bot)
        .fetch_one(&ctx.pool)
        .await
        .map_err(|_| None)?;
    let updates = ctx
        .api
        .call(
            &token,
            "getUpdates",
            &json!({"offset": offset, "timeout": POLL.as_secs(), "allowed_updates": UPDATES}),
        )
        .await
        .map_err(Some)?;
    note(ctx, bot, "").await;
    let mut next = offset;
    for update in updates.as_array().into_iter().flatten() {
        let saved = if let Some(change) = update.get("my_chat_member") {
            work::membership(ctx, bot, change).await
        } else if let Some(count) = update.get("message_reaction_count") {
            incoming::reactions(ctx, bot, count).await
        } else if let Some(post) = update.get("edited_channel_post") {
            incoming::channel_edit(ctx, bot, post).await
        } else if let Some(message) = update
            .get("message")
            .or_else(|| update.get("edited_message"))
        {
            incoming::group_message(ctx, bot, message).await
        } else {
            Ok(())
        };
        if let Err(error) = saved {
            tracing::error!(%error, "saving an update of a bot");
            return Err(None);
        }
        next = next.max(update["update_id"].as_i64().unwrap_or(0) + 1);
    }
    if next != offset {
        sqlx::query("UPDATE telegram_bots SET update_offset = $2 WHERE id = $1")
            .bind(bot)
            .bind(next)
            .execute(&ctx.pool)
            .await
            .map_err(|_| None)?;
    }
    Ok(())
}
