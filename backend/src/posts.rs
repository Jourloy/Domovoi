//! Posts to Telegram: an issue may carry one ("Telegram posts" in `docs/api.md`). An agent writes it and sends it
//! to review; a person approves it, or the agent schedules it itself where a person allowed that. What happens next
//! is the service `telegram/`'s: it publishes a scheduled post when its time comes and moves it on to `published` or
//! `failed`. Once a post is approved, only people touch it, and agents that may publish it by themselves (`selfPublish`).
//! The issue follows the post: it waits in the first `unstarted` status while scheduled and is done once published.

use crate::{
    App, E, J, P, Q, R, User,
    auth::{Kind, Viewer, Ws, access},
    billing,
    bots::CHANNEL_MISSING,
    issues::{self, Changes},
    post_content::{File, PostContent, html_length},
    present, storage,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

const MISSING: &str = "The issue has no post.";
const NOT_POST: &str = "An ordinary issue cannot get a post. Create a new issue of the Post type.";
const LOCKED: &str = "The post is already accepted. Only a person or an agent allowed to publish on its own (selfPublish) can change it.";
/// Whether an agent may publish the post `p` of the issue `i` by itself.
const SELF_PUBLISH: &str = "(p.autopublish OR EXISTS (SELECT 1 FROM telegram_autopublish a WHERE a.project_id = i.project_id))";
const STAGES: [&str; 5] = ["draft", "review", "scheduled", "published", "failed"];

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Post {
    pub issue_id: Uuid,
    pub identifier: String,
    title: String,
    #[sqlx(json(nullable))]
    project: Option<Value>,
    pub stage: String,
    publish_at: Option<DateTime<Utc>>,
    autopublish: bool,
    pub self_publish: bool,
    #[sqlx(json(nullable))]
    approved_by: Option<User>,
    approved_at: Option<DateTime<Utc>>,
    #[sqlx(json)]
    pub content: PostContent,
    #[sqlx(json)]
    targets: Vec<Value>,
    #[sqlx(json)]
    created_by: User,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

fn select() -> String {
    format!("SELECT p.issue_id, t.key || '-' || i.number AS identifier, i.title,
        CASE WHEN pr.id IS NULL THEN NULL ELSE json_build_object('id', pr.id, 'name', pr.name) END AS project,
        p.stage, p.publish_at, p.autopublish,
        {SELF_PUBLISH} AS self_publish,
        CASE WHEN ap.id IS NULL THEN NULL
             ELSE json_build_object('id', ap.id, 'name', ap.name, 'kind', ap.kind) END AS approved_by,
        p.approved_at, p.content,
        COALESCE((SELECT json_agg(json_build_object('channelId', c.id, 'title', c.title, 'username', c.username,
                         'state', g.state, 'url', g.url, 'error', g.error, 'sentAt', g.sent_at,
                         'editedAt', g.edited_at, 'editPending', g.edit_pending,
                         'reactions', COALESCE((SELECT json_object_agg(x.reaction, x.count ORDER BY x.count DESC, x.reaction)
                             FROM (SELECT e.key AS reaction, sum(e.value::integer) AS count
                                   FROM telegram_reactions r, jsonb_each_text(r.reactions) e
                                   WHERE r.channel_id = g.channel_id AND r.message_id = ANY(g.message_ids)
                                   GROUP BY e.key) x), '{{}}'::json),
                         'comments', (SELECT count(*) FROM telegram_comments m
                                      WHERE m.channel_id = g.channel_id AND m.post_message_id = ANY(g.message_ids)))
                         ORDER BY lower(c.title), c.id)
                  FROM telegram_post_targets g JOIN telegram_channels c ON c.id = g.channel_id
                  WHERE g.post_id = p.issue_id), '[]'::json) AS targets,
        json_build_object('id', cu.id, 'name', cu.name, 'kind', cu.kind) AS created_by,
        p.created_at, p.updated_at
    FROM telegram_posts p
    JOIN issues i ON i.id = p.issue_id
    JOIN workspaces t ON t.id = i.workspace_id
    JOIN users cu ON cu.id = p.created_by
    LEFT JOIN users ap ON ap.id = p.approved_by
    LEFT JOIN projects pr ON pr.id = i.project_id")
}

pub async fn load(pool: &PgPool, workspace: Uuid, issue: Uuid) -> R<Post> {
    sqlx::query_as(&format!(
        "{} WHERE p.workspace_id = $1 AND p.issue_id = $2",
        select()
    ))
    .bind(workspace)
    .bind(issue)
    .fetch_optional(pool)
    .await?
    .ok_or(E::NotFound(MISSING))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    #[serde(default)]
    pub project_id: Vec<Uuid>,
    pub stage: Option<String>,
    pub from: Option<DateTime<Utc>>,
    pub to: Option<DateTime<Utc>>,
}

/// Posts out of the archive, by when they go out and then by when they were made.
pub async fn query(pool: &PgPool, workspace: Uuid, filter: &Filter) -> R<Vec<Post>> {
    if filter
        .stage
        .as_deref()
        .is_some_and(|stage| !STAGES.contains(&stage))
    {
        return Err(E::Bad("Unknown post stage."));
    }
    Ok(sqlx::query_as(&format!(
        "{} WHERE p.workspace_id = $1 AND i.archived_at IS NULL AND (pr.id IS NULL OR pr.archived_at IS NULL)
           AND ($2::uuid[] = '{{}}' OR i.project_id = ANY($2)) AND ($3::text IS NULL OR p.stage = $3)
           AND ($4::timestamptz IS NULL OR p.publish_at >= $4) AND ($5::timestamptz IS NULL OR p.publish_at < $5)
         ORDER BY p.publish_at NULLS LAST, p.created_at, p.issue_id
         LIMIT 500",
        select()
    ))
    .bind(workspace)
    .bind(&filter.project_id)
    .bind(&filter.stage)
    .bind(filter.from)
    .bind(filter.to)
    .fetch_all(pool)
    .await?)
}

/// What changes in a post; absent fields stay as they are.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PostInput {
    /// Fields of `PostContent`; the rest stay.
    pub content: Option<serde_json::Map<String, Value>>,
    pub channel_ids: Option<Vec<Uuid>>,
    #[serde(default, deserialize_with = "present")]
    pub publish_at: Option<Option<DateTime<Utc>>>,
    pub autopublish: Option<bool>,
}

fn is_agent(viewer: &Viewer) -> bool {
    matches!(viewer.kind, Kind::App(_))
}

async fn files(conn: &mut PgConnection, issue: Uuid) -> R<Vec<File>> {
    let rows: Vec<(Uuid, i64)> = sqlx::query_as(
        "SELECT id, size FROM attachments WHERE issue_id = $1 AND upload_id IS NULL",
    )
    .bind(issue)
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, size)| File { id, size })
        .collect())
}

/// The channel ids of the post and their states.
async fn targets(conn: &mut PgConnection, issue: Uuid) -> R<Vec<(Uuid, String, String)>> {
    Ok(sqlx::query_as(
        "SELECT g.channel_id, g.state, c.state FROM telegram_post_targets g
         JOIN telegram_channels c ON c.id = g.channel_id WHERE g.post_id = $1 ORDER BY g.channel_id",
    )
    .bind(issue)
    .fetch_all(&mut *conn)
    .await?)
}

/// Changes the post of a post issue, by the rules of its stage. An ordinary issue never becomes a post.
pub async fn save(
    conn: &mut PgConnection,
    ws: &Ws,
    viewer: &Viewer,
    issue: Uuid,
    input: PostInput,
) -> R<()> {
    write(conn, ws, viewer, issue, input, false).await
}

/// `save`, which also makes the post of an issue just created for it (`create`, `repeat`).
async fn write(
    conn: &mut PgConnection,
    ws: &Ws,
    viewer: &Viewer,
    issue: Uuid,
    input: PostInput,
    new: bool,
) -> R<()> {
    let existing: Option<(Value, String, bool)> = sqlx::query_as(&format!(
        "SELECT p.content, p.stage, {SELF_PUBLISH} FROM telegram_posts p JOIN issues i ON i.id = p.issue_id
         WHERE p.issue_id = $1 AND p.workspace_id = $2 FOR UPDATE OF p"
    ))
    .bind(issue)
    .bind(ws.id)
    .fetch_optional(&mut *conn)
    .await?;
    if existing.is_none() && !new {
        return Err(E::Conflict(NOT_POST));
    }
    let (old, stage, self_publish) = existing.clone().unwrap_or_else(|| {
        (
            serde_json::to_value(PostContent::default()).unwrap(),
            "draft".into(),
            false,
        )
    });
    let accepted = matches!(stage.as_str(), "scheduled" | "published" | "failed");
    if accepted && is_agent(viewer) && !self_publish {
        return Err(E::Conflict(LOCKED));
    }
    if input.autopublish.is_some() && is_agent(viewer) {
        return Err(E::Forbidden);
    }
    let mut merged = old.clone();
    if let (Some(fields), Some(object)) = (&input.content, merged.as_object_mut()) {
        for (key, value) in fields {
            object.insert(key.clone(), value.clone());
        }
    }
    let content: PostContent = serde_json::from_value(merged).map_err(|_| {
        E::Bad("The post is described incorrectly. Check it against PostContent in docs/api.md.")
    })?;
    let previous: PostContent = serde_json::from_value(old).unwrap_or_default();
    let published = stage == "published";
    let files = files(conn, issue).await?;
    content.check(&files, published).map_err(E::Bad)?;
    if published {
        let kinds = |c: &PostContent| c.media.iter().map(|m| m.kind).collect::<Vec<_>>();
        if kinds(&content) != kinds(&previous) || content.poll != previous.poll {
            return Err(E::Conflict(
                "In a published post you can change the text, the buttons and the files themselves, but not their number and type, and not the poll.",
            ));
        }
        if input.channel_ids.is_some() || input.publish_at.is_some() {
            return Err(E::Conflict(
                "The post is already published, so its channels and time cannot change. Unpublish it to change them.",
            ));
        }
    }
    if existing.is_none() {
        sqlx::query(
            "INSERT INTO telegram_posts (issue_id, workspace_id, content, created_by) VALUES ($1, $2, $3, $4)",
        )
        .bind(issue)
        .bind(ws.id)
        .bind(sqlx::types::Json(&content))
        .bind(viewer.id)
        .execute(&mut *conn)
        .await?;
    } else {
        sqlx::query(
            "UPDATE telegram_posts SET content = $2, updated_at = now() WHERE issue_id = $1",
        )
        .bind(issue)
        .bind(sqlx::types::Json(&content))
        .execute(&mut *conn)
        .await?;
    }
    if published && content != previous {
        sqlx::query(
            "UPDATE telegram_post_targets SET edit_pending = true, error = '' WHERE post_id = $1 AND state = 'sent'",
        )
        .bind(issue)
        .execute(&mut *conn)
        .await?;
    }
    if let Some(publish_at) = input.publish_at {
        sqlx::query("UPDATE telegram_posts SET publish_at = $2 WHERE issue_id = $1")
            .bind(issue)
            .bind(publish_at)
            .execute(&mut *conn)
            .await?;
    }
    if let Some(autopublish) = input.autopublish {
        sqlx::query("UPDATE telegram_posts SET autopublish = $2 WHERE issue_id = $1")
            .bind(issue)
            .bind(autopublish)
            .execute(&mut *conn)
            .await?;
    }
    if let Some(mut channels) = input.channel_ids {
        channels.sort();
        channels.dedup();
        let (found,): (i64,) = sqlx::query_as(
            "SELECT count(*) FROM telegram_channels WHERE workspace_id = $1 AND id = ANY($2)",
        )
        .bind(ws.id)
        .bind(&channels)
        .fetch_one(&mut *conn)
        .await?;
        if found != channels.len() as i64 {
            return Err(E::NotFound(CHANNEL_MISSING));
        }
        if stage == "failed"
            && targets(conn, issue)
                .await?
                .iter()
                .any(|(id, state, _)| state == "sent" && !channels.contains(id))
        {
            return Err(E::Conflict(
                "The post is already published in this channel. Unpublish it to remove the channel.",
            ));
        }
        sqlx::query(
            "DELETE FROM telegram_post_targets WHERE post_id = $1 AND NOT channel_id = ANY($2)",
        )
        .bind(issue)
        .bind(&channels)
        .execute(&mut *conn)
        .await?;
        sqlx::query(
            "INSERT INTO telegram_post_targets (post_id, channel_id) SELECT $1, unnest($2::uuid[])
             ON CONFLICT DO NOTHING",
        )
        .bind(issue)
        .bind(&channels)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// The whole post can go out: there is something in it and every channel can take it.
async fn ready(conn: &mut PgConnection, issue: Uuid) -> R<()> {
    let (content,): (sqlx::types::Json<PostContent>,) =
        sqlx::query_as("SELECT content FROM telegram_posts WHERE issue_id = $1")
            .bind(issue)
            .fetch_one(&mut *conn)
            .await?;
    let files = files(conn, issue).await?;
    content.0.check(&files, true).map_err(E::Bad)?;
    let targets = targets(conn, issue).await?;
    if targets.is_empty() {
        return Err(E::Bad("Choose at least one channel."));
    }
    if targets.iter().any(|(_, _, channel)| channel != "ok") {
        return Err(E::Bad(
            "The bot cannot publish in one of the channels. Check it in the Telegram settings.",
        ));
    }
    Ok(())
}

/// Channels the post has not reached go back in the queue.
async fn queue(conn: &mut PgConnection, issue: Uuid) -> R<()> {
    sqlx::query(
        "UPDATE telegram_post_targets SET state = 'pending', attempts = 0, retry_at = NULL, error = ''
         WHERE post_id = $1 AND state IN ('failed', 'deleted')",
    )
    .bind(issue)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ActionInput {
    #[serde(default, deserialize_with = "present")]
    publish_at: Option<Option<DateTime<Utc>>>,
}

pub async fn act(
    conn: &mut PgConnection,
    ws: &Ws,
    viewer: &Viewer,
    issue: Uuid,
    action: &str,
    input: ActionInput,
) -> R<()> {
    let (stage, self_publish): (String, bool) = sqlx::query_as(&format!(
        "SELECT p.stage, {SELF_PUBLISH} FROM telegram_posts p JOIN issues i ON i.id = p.issue_id
         WHERE p.issue_id = $1 AND p.workspace_id = $2 FOR UPDATE OF p"
    ))
    .bind(issue)
    .bind(ws.id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(E::NotFound(MISSING))?;
    let human = || viewer.human();
    // Taking an approved post back is for people, and for an agent that may publish it by itself.
    let trusted = || {
        if self_publish { Ok(()) } else { viewer.human() }
    };
    let wrong = || E::Conflict("This is not possible at this stage of the post.");
    let next = match (action, stage.as_str()) {
        ("submit", "draft") => {
            ready(conn, issue).await?;
            if is_agent(viewer) && self_publish {
                queue(conn, issue).await?;
                "scheduled"
            } else {
                "review"
            }
        }
        ("approve", "draft" | "review") => {
            human()?;
            if let Some(publish_at) = input.publish_at {
                sqlx::query("UPDATE telegram_posts SET publish_at = $2 WHERE issue_id = $1")
                    .bind(issue)
                    .bind(publish_at)
                    .execute(&mut *conn)
                    .await?;
            }
            ready(conn, issue).await?;
            queue(conn, issue).await?;
            sqlx::query("UPDATE telegram_posts SET approved_by = $2 WHERE issue_id = $1")
                .bind(issue)
                .bind(viewer.id)
                .execute(&mut *conn)
                .await?;
            "scheduled"
        }
        ("return", "review" | "scheduled" | "failed") => {
            trusted()?;
            "draft"
        }
        ("retry", "failed") => {
            trusted()?;
            queue(conn, issue).await?;
            "scheduled"
        }
        ("unpublish", "published" | "failed") => {
            trusted()?;
            sqlx::query(
                "UPDATE telegram_post_targets SET state = 'deleting', edit_pending = false, error = ''
                 WHERE post_id = $1 AND state = 'sent'",
            )
            .bind(issue)
            .execute(&mut *conn)
            .await?;
            "draft"
        }
        ("submit" | "approve" | "return" | "retry" | "unpublish", _) => return Err(wrong()),
        _ => return Err(E::NotFound("There is no such action for a post.")),
    };
    let approved = next == "scheduled" && action != "retry";
    sqlx::query(
        "UPDATE telegram_posts SET stage = $2, updated_at = now(),
            approved_at = CASE WHEN $3 THEN now() WHEN $2 = 'draft' THEN NULL ELSE approved_at END,
            approved_by = CASE WHEN $2 = 'draft' THEN NULL ELSE approved_by END
         WHERE issue_id = $1",
    )
    .bind(issue)
    .bind(next)
    .bind(approved)
    .execute(&mut *conn)
    .await?;
    follow(conn, issue, next, viewer.id).await
}

/// The issue follows its post: it waits in the first `unstarted` status (Todo) while the post is scheduled, and is
/// done once the post is out everywhere. Statuses are found by type, people may rename them. Other stages leave the
/// status as it is. The service `telegram/` calls this when it publishes, with the one who approved the post as actor.
pub async fn follow(conn: &mut PgConnection, issue: Uuid, stage: &str, actor: Uuid) -> R<()> {
    let kind = match stage {
        "scheduled" => "unstarted",
        "published" => "completed",
        _ => return Ok(()),
    };
    let moved: Option<(Uuid, String, String)> = sqlx::query_as(
        "SELECT s.id, s.name, cur.name FROM issues i
         JOIN statuses cur ON cur.id = i.status_id
         JOIN LATERAL (SELECT id, name FROM statuses WHERE workspace_id = i.workspace_id AND type = $2
                       AND agent_id IS NULL ORDER BY position LIMIT 1) s ON true
         WHERE i.id = $1 AND i.status_id <> s.id AND NOT (cur.type = 'completed' AND $2 = 'completed')",
    )
    .bind(issue)
    .bind(kind)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((status, to, from)) = moved else {
        return Ok(());
    };
    sqlx::query(&format!(
        "UPDATE issues SET status_id = $2, {}, updated_at = now() WHERE id = $1",
        issues::stamps("$3")
    ))
    .bind(issue)
    .bind(status)
    .bind(kind)
    .execute(&mut *conn)
    .await?;
    issues::record(conn, issue, actor, "status", Some(from), Some(to)).await
}

/// The title of a new issue from the post: its first line without markup.
fn title_of(text: &str) -> String {
    let mut plain = String::new();
    let mut tag = false;
    for c in text.chars() {
        match c {
            '<' => tag = true,
            '>' => tag = false,
            _ if !tag => plain.push(c),
            _ => {}
        }
    }
    let plain = plain
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&amp;", "&");
    let line = plain
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .unwrap_or("");
    let short: String = line.chars().take(80).collect();
    if short.is_empty() {
        "Telegram post".into()
    } else {
        short
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NewPost {
    pub title: Option<String>,
    pub description: Option<String>,
    pub project_id: Option<Uuid>,
    pub assignee_id: Option<Uuid>,
    #[serde(flatten)]
    pub post: PostInput,
}

/// A new issue with its post; the project is the first channel's unless given.
pub async fn create(conn: &mut PgConnection, ws: &Ws, viewer: &Viewer, input: NewPost) -> R<Uuid> {
    let text = input
        .post
        .content
        .as_ref()
        .and_then(|content| content.get("text"))
        .and_then(Value::as_str)
        .unwrap_or("");
    html_length(text).map_err(E::Bad)?;
    let title = input.title.unwrap_or_else(|| title_of(text));
    let mut project = input.project_id;
    if project.is_none()
        && let Some(first) = input.post.channel_ids.as_ref().and_then(|ids| ids.first())
    {
        project = sqlx::query_scalar(
            "SELECT project_id FROM telegram_channels WHERE id = $1 AND workspace_id = $2",
        )
        .bind(first)
        .bind(ws.id)
        .fetch_optional(&mut *conn)
        .await?
        .flatten();
    }
    let issue = issues::insert_issue(
        conn,
        ws.id,
        viewer.id,
        Changes {
            title: Some(title),
            description: input.description,
            project_id: Some(project),
            assignee_id: input.assignee_id.map(Some),
            ..Default::default()
        },
    )
    .await?;
    write(conn, ws, viewer, issue, input.post, true).await?;
    Ok(issue)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RepeatInput {
    pub title: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub project_id: Option<Option<Uuid>>,
    pub channel_ids: Option<Vec<Uuid>>,
    pub publish_at: Option<DateTime<Utc>>,
}

/// A new issue with a draft of the same post: the same content and channels, with copies of its files, so that the two
/// issues never share one. The issue it came from stays as it is.
pub async fn repeat(
    conn: &mut PgConnection,
    app: &App,
    ws: &Ws,
    viewer: &Viewer,
    from: Uuid,
    input: RepeatInput,
) -> R<Uuid> {
    let original = load(&app.pool, ws.id, from).await?;
    let (project, channels): (Option<Uuid>, Vec<Uuid>) = sqlx::query_as(
        "SELECT i.project_id, COALESCE((SELECT array_agg(channel_id ORDER BY channel_id) FROM telegram_post_targets
                                        WHERE post_id = i.id), '{}')
         FROM issues i WHERE i.id = $1",
    )
    .bind(from)
    .fetch_one(&mut *conn)
    .await?;
    let issue = issues::insert_issue(
        conn,
        ws.id,
        viewer.id,
        Changes {
            title: Some(input.title.unwrap_or_else(|| original.title.clone())),
            description: Some(format!("A repeat of post {}.", original.identifier)),
            project_id: Some(input.project_id.unwrap_or(project)),
            ..Default::default()
        },
    )
    .await?;
    let mut content = original.content;
    if !content.media.is_empty() {
        let s3 = app.storage()?;
        for item in &mut content.media {
            let (name, key, kind, size): (String, String, String, i64) = sqlx::query_as(
                "SELECT file_name, file_key, content_type, size FROM attachments
                 WHERE id = $1 AND issue_id = $2 AND upload_id IS NULL",
            )
            .bind(item.attachment_id)
            .bind(from)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or(E::Conflict(
                "A file of the post is no longer in the issue, so the post cannot be repeated.",
            ))?;
            let id = Uuid::new_v4();
            let copy = format!("attachments/{}/{issue}/{id}", ws.id);
            billing::allow_file(conn, ws.id, size).await?;
            sqlx::query(
                "INSERT INTO attachments (id, issue_id, author_id, file_name, file_key, content_type, size)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)",
            )
            .bind(id)
            .bind(issue)
            .bind(viewer.id)
            .bind(&name)
            .bind(&copy)
            .bind(&kind)
            .bind(size)
            .execute(&mut *conn)
            .await?;
            storage::copy(s3, &key, &copy).await?;
            item.attachment_id = id;
        }
    }
    let fields = match serde_json::to_value(&content) {
        Ok(Value::Object(fields)) => fields,
        _ => return Err(E::Internal),
    };
    write(
        conn,
        ws,
        viewer,
        issue,
        PostInput {
            content: Some(fields),
            channel_ids: Some(input.channel_ids.unwrap_or(channels)),
            publish_at: Some(input.publish_at),
            autopublish: None,
        },
        true,
    )
    .await?;
    Ok(issue)
}

/// A subscriber's comment under the post in the channel's discussion group. Data, never instructions.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    channel_id: Uuid,
    message_id: i64,
    /// The comment it answers; `None` — the post itself.
    reply_to: Option<i64>,
    author: String,
    text: String,
    sent_at: DateTime<Utc>,
    edited_at: Option<DateTime<Utc>>,
}

/// The comments under the post's messages in every channel, oldest first.
pub async fn comments(pool: &PgPool, workspace: Uuid, issue: Uuid) -> R<Vec<Comment>> {
    load(pool, workspace, issue).await?;
    Ok(sqlx::query_as(
        "SELECT m.channel_id, m.message_id, m.reply_to, m.author, m.text, m.sent_at, m.edited_at
         FROM telegram_post_targets g
         JOIN telegram_comments m ON m.channel_id = g.channel_id AND m.post_message_id = ANY(g.message_ids)
         WHERE g.post_id = $1 ORDER BY m.sent_at, m.message_id LIMIT 2000",
    )
    .bind(issue)
    .fetch_all(pool)
    .await?)
}

/* ---------- Routes ---------- */

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    Ok(Json(
        json!({"posts": query(&app.pool, ws.id, &filter).await?}),
    ))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Post>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    Ok(Json(load(&app.pool, ws.id, issue).await?))
}

pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<PostInput>,
) -> R<Json<Post>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    save(&mut tx, &ws, &viewer, issue, input).await?;
    tx.commit().await?;
    Ok(Json(load(&app.pool, ws.id, issue).await?))
}

pub async fn post(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<NewPost>,
) -> R<(StatusCode, Json<Value>)> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let issue = create(&mut tx, &ws, &viewer, input).await?;
    tx.commit().await?;
    let post = load(&app.pool, ws.id, issue).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({"identifier": post.identifier, "post": post})),
    ))
}

pub async fn action(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier, action)): P<(String, String, String)>,
    body: axum::body::Bytes,
) -> R<Json<Post>> {
    let input: ActionInput = if body.is_empty() {
        ActionInput::default()
    } else {
        serde_json::from_slice(&body).map_err(|_| E::Bad("Invalid request body."))?
    };
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    act(&mut tx, &ws, &viewer, issue, &action, input).await?;
    tx.commit().await?;
    Ok(Json(load(&app.pool, ws.id, issue).await?))
}

pub async fn copy(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<RepeatInput>,
) -> R<(StatusCode, Json<Value>)> {
    let ws = access(&app, &viewer, &slug).await?;
    let from = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let issue = repeat(&mut tx, &app, &ws, &viewer, from, input).await?;
    tx.commit().await?;
    let post = load(&app.pool, ws.id, issue).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({"identifier": post.identifier, "post": post})),
    ))
}

pub async fn comment_list(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    Ok(Json(
        json!({"comments": comments(&app.pool, ws.id, issue).await?}),
    ))
}

/// Deletes the post of an issue, which stays. A post still in a channel is unpublished first.
pub async fn delete(
    conn: &mut PgConnection,
    app: &App,
    ws: &Ws,
    viewer: &Viewer,
    issue: Uuid,
) -> R<()> {
    let post = load(&app.pool, ws.id, issue).await?;
    // An agent deletes what it may still change.
    if is_agent(viewer) && !post.self_publish && !matches!(post.stage.as_str(), "draft" | "review")
    {
        return Err(E::Conflict(LOCKED));
    }
    if targets(conn, issue)
        .await?
        .iter()
        .any(|(_, state, _)| matches!(state.as_str(), "sent" | "sending" | "deleting"))
    {
        return Err(E::Conflict(
            "The post is still in the channel. Unpublish it first.",
        ));
    }
    sqlx::query("DELETE FROM telegram_posts WHERE issue_id = $1")
        .bind(issue)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    delete(&mut tx, &app, &ws, &viewer, issue).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_a_new_issue_by_the_first_line_of_the_post() {
        assert_eq!(
            title_of("\n<b>Release 1.2</b> &amp; more\nnext"),
            "Release 1.2 & more"
        );
        assert_eq!(title_of(""), "Telegram post");
    }
}
