//! The correspondence with contacts: what was sent to whom and when, and what they answered. People and agents write it
//! down; the API itself sends nothing and receives nothing.

use crate::{
    App, E, J, P, Q, R, User,
    attachments::{self, Attachment},
    auth::{Viewer, access},
    contacts::{self, CHANNELS, PAGE},
    deals, present, storage,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

const STATUSES: [&str; 5] = ["draft", "sent", "delivered", "read", "failed"];
const RESULTS: [&str; 3] = ["agreed", "declined", "no_reply"];
const MISSING: &str = "Conversation not found.";
const MISSING_MESSAGE: &str = "Message not found.";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    id: Uuid,
    /// `{id, name}`.
    contact: Value,
    /// `{id, name}` or null.
    project: Option<Value>,
    /// The deal it is about: `{id, identifier, title}` or null.
    deal: Option<Value>,
    channel: String,
    subject: String,
    /// The result, or what the messages say: `draft`, `waiting`, `failed` or `answered`.
    state: String,
    #[sqlx(json)]
    creator: User,
    message_count: i64,
    /// The last message, its text cut: `{direction, status, text}`.
    last_message: Option<Value>,
    /// When the contact was last written to.
    sent_at: Option<DateTime<Utc>>,
    /// When the contact last answered; null until it has.
    replied_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

/// With `$1` for the workspace. A draft is not a part of what was said, so the state does not look at it.
const SELECT: &str = "SELECT * FROM (
    SELECT c.id, c.contact_id, c.project_id, c.deal_id, k.name AS contact_name,
        jsonb_build_object('id', k.id, 'name', k.name) AS contact,
        CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object('id', p.id, 'name', p.name) END AS project,
        (SELECT jsonb_build_object('id', i.id, 'identifier', w.key || '-' || i.number, 'title', i.title)
         FROM issues i JOIN workspaces w ON w.id = i.workspace_id WHERE i.id = c.deal_id) AS deal,
        c.channel, c.subject,
        COALESCE(c.result, CASE WHEN said.direction IS NULL THEN 'draft'
                                WHEN said.direction = 'in' THEN 'answered'
                                WHEN said.status = 'failed' THEN 'failed'
                                ELSE 'waiting' END) AS state,
        json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS creator,
        (SELECT count(*) FROM messages WHERE conversation_id = c.id) AS message_count,
        last.message AS last_message, COALESCE(last.at, c.created_at) AS last_at,
        (SELECT max(sent_at) FROM messages WHERE conversation_id = c.id AND direction = 'out') AS sent_at,
        (SELECT max(sent_at) FROM messages WHERE conversation_id = c.id AND direction = 'in') AS replied_at,
        c.created_at, c.updated_at
    FROM conversations c
    JOIN contacts k ON k.id = c.contact_id
    JOIN users u ON u.id = c.creator_id
    LEFT JOIN projects p ON p.id = c.project_id
    LEFT JOIN LATERAL (
        SELECT direction, status FROM messages WHERE conversation_id = c.id AND sent_at IS NOT NULL
        ORDER BY sent_at DESC, created_at DESC LIMIT 1) said ON true
    LEFT JOIN LATERAL (
        SELECT jsonb_build_object('direction', direction, 'status', status, 'text', left(body, 300)) AS message,
               COALESCE(sent_at, created_at) AS at
        FROM messages WHERE conversation_id = c.id ORDER BY at DESC, created_at DESC LIMIT 1) last ON true
    WHERE c.workspace_id = $1) c";

async fn one(pool: &PgPool, workspace: Uuid, id: Uuid) -> R<Conversation> {
    sqlx::query_as(&format!("{SELECT} WHERE id = $2"))
        .bind(workspace)
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or(E::NotFound(MISSING))
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    id: Uuid,
    conversation_id: Uuid,
    /// `out` — to the contact, `in` — from the contact.
    direction: String,
    /// Only a message to the contact has one.
    status: Option<String>,
    body: String,
    /// When it was sent or received; a draft has none.
    sent_at: Option<DateTime<Utc>>,
    /// Who wrote it down here.
    #[sqlx(json)]
    author: User,
    created_at: DateTime<Utc>,
    edited_at: Option<DateTime<Utc>>,
    #[sqlx(skip)]
    files: Vec<Attachment>,
}

const MESSAGE_SELECT: &str = "SELECT m.id, m.conversation_id, m.direction, m.status, m.body, m.sent_at,
        json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS author, m.created_at, m.edited_at
    FROM messages m JOIN users u ON u.id = m.author_id";

async fn message(app: &App, id: Uuid) -> R<Message> {
    let mut message: Message = sqlx::query_as(&format!("{MESSAGE_SELECT} WHERE m.id = $1"))
        .bind(id)
        .fetch_optional(&app.pool)
        .await?
        .ok_or(E::NotFound(MISSING_MESSAGE))?;
    message.files = attachments::of_messages(app, &[id]).await?;
    Ok(message)
}

#[derive(Deserialize)]
pub struct Filter {
    contact: Option<Uuid>,
    deal: Option<Uuid>,
    #[serde(default)]
    project: Vec<String>,
    #[serde(default)]
    channel: Vec<String>,
    #[serde(default)]
    state: Vec<String>,
    #[serde(default)]
    q: String,
    #[serde(default)]
    offset: u32,
}

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let q = contacts::search(&filter.q)?;
    let found = format!(
        "{SELECT} WHERE ($2::uuid IS NULL OR contact_id = $2)
            AND ($7::uuid IS NULL OR deal_id = $7)
            AND ($3 = '{{}}' OR COALESCE(project_id::text, 'none') = ANY($3))
            AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = c.project_id AND p.archived_at IS NOT NULL)
            AND ($4 = '{{}}' OR channel = ANY($4)) AND ($5 = '{{}}' OR state = ANY($5))
            AND ($6 = '' OR position($6 IN lower(subject)) > 0 OR position($6 IN lower(contact_name)) > 0
                 OR EXISTS (SELECT 1 FROM messages m
                            WHERE m.conversation_id = c.id AND position($6 IN lower(m.body)) > 0))"
    );
    let (total,): (i64,) = sqlx::query_as(&format!("SELECT count(*) FROM ({found}) f"))
        .bind(ws.id)
        .bind(filter.contact)
        .bind(&filter.project)
        .bind(&filter.channel)
        .bind(&filter.state)
        .bind(&q)
        .bind(filter.deal)
        .fetch_one(&app.pool)
        .await?;
    let conversations: Vec<Conversation> = sqlx::query_as(&format!(
        "{found} ORDER BY last_at DESC, id LIMIT {PAGE} OFFSET $8"
    ))
    .bind(ws.id)
    .bind(filter.contact)
    .bind(&filter.project)
    .bind(&filter.channel)
    .bind(&filter.state)
    .bind(&q)
    .bind(filter.deal)
    .bind(i64::from(filter.offset))
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(
        json!({"conversations": conversations, "total": total}),
    ))
}

/// The messages go as they were said, the drafts after them.
pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let conversation = one(&app.pool, ws.id, id).await?;
    let mut messages: Vec<Message> = sqlx::query_as(&format!(
        "{MESSAGE_SELECT} WHERE m.conversation_id = $1 ORDER BY m.sent_at NULLS LAST, m.created_at, m.id"
    ))
    .bind(id)
    .fetch_all(&app.pool)
    .await?;
    let ids: Vec<Uuid> = messages.iter().map(|message| message.id).collect();
    for file in attachments::of_messages(&app, &ids).await? {
        if let Some(message) = messages.iter_mut().find(|m| Some(m.id) == file.message_id) {
            message.files.push(file);
        }
    }
    Ok(Json(
        json!({"conversation": conversation, "messages": messages}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageInput {
    direction: String,
    status: Option<String>,
    body: String,
    sent_at: Option<DateTime<Utc>>,
    /// Files the author has uploaded for it, and files of issues.
    #[serde(default)]
    files: Vec<Uuid>,
}

fn clean_body(body: &str) -> R<String> {
    crate::text(body, 50_000, "A message takes 1 to 50,000 characters.")
}

/// The status and the time that go together: an answer has no status, a draft has no time, the rest has got one by now.
fn sending(
    direction: &str,
    status: Option<String>,
    sent_at: Option<DateTime<Utc>>,
) -> R<(Option<String>, Option<DateTime<Utc>>)> {
    let now = || sent_at.or_else(|| Some(Utc::now()));
    match direction {
        "in" if status.is_some() => Err(E::Bad("Only an outgoing message has a status.")),
        "in" => Ok((None, now())),
        "out" => {
            let status = status.unwrap_or_else(|| "sent".into());
            if !STATUSES.contains(&status.as_str()) {
                return Err(E::Bad("Unknown message status."));
            }
            let sent_at = if status == "draft" { None } else { now() };
            Ok((Some(status), sent_at))
        }
        _ => Err(E::Bad("Say who wrote it: out for us, in for the contact.")),
    }
}

/// An answer reopens a conversation that was closed for want of one.
async fn insert_message(
    app: &App,
    conn: &mut PgConnection,
    workspace: Uuid,
    conversation: Uuid,
    author: Uuid,
    input: MessageInput,
) -> R<Uuid> {
    let body = clean_body(&input.body)?;
    let (status, sent_at) = sending(&input.direction, input.status, input.sent_at)?;
    let found = sqlx::query(
        "UPDATE conversations SET updated_at = now(),
                result = CASE WHEN $3 = 'in' AND result = 'no_reply' THEN NULL ELSE result END
         WHERE id = $1 AND workspace_id = $2",
    )
    .bind(conversation)
    .bind(workspace)
    .bind(&input.direction)
    .execute(&mut *conn)
    .await?;
    if found.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    let (id,): (Uuid,) = sqlx::query_as(
        "INSERT INTO messages (conversation_id, direction, status, body, sent_at, author_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(conversation)
    .bind(&input.direction)
    .bind(status)
    .bind(body)
    .bind(sent_at)
    .bind(author)
    .fetch_one(&mut *conn)
    .await?;
    attachments::set_message_files(app, conn, workspace, id, author, &input.files).await?;
    deals::written(conn, id).await?;
    Ok(id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationInput {
    contact_id: Uuid,
    channel: String,
    subject: Option<String>,
    project_id: Option<Uuid>,
    /// The deal it is about: the contact has to be its own, the project is taken from it.
    deal_id: Option<Uuid>,
    /// What the conversation starts with.
    message: MessageInput,
}

fn clean_subject(subject: &str) -> R<String> {
    let subject = subject.trim();
    if subject.chars().count() > 255 {
        return Err(E::Bad("The subject takes up to 255 characters."));
    }
    Ok(subject.to_owned())
}

async fn own_project(conn: &mut PgConnection, workspace: Uuid, id: Option<Uuid>) -> R<()> {
    let Some(id) = id else {
        return Ok(());
    };
    let (found,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2)",
    )
    .bind(id)
    .bind(workspace)
    .fetch_one(conn)
    .await?;
    if found {
        Ok(())
    } else {
        Err(E::Bad("Project not found in this workspace."))
    }
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<ConversationInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if !CHANNELS.contains(&input.channel.as_str()) {
        return Err(E::Bad("Unknown channel."));
    }
    let subject = clean_subject(&input.subject.unwrap_or_default())?;
    let mut tx = app.pool.begin().await?;
    let project = match input.deal_id {
        Some(deal) => sqlx::query_scalar(
            "SELECT i.project_id FROM deals d JOIN issues i ON i.id = d.issue_id
             WHERE d.issue_id = $1 AND i.workspace_id = $2 AND d.contact_id = $3",
        )
        .bind(deal)
        .bind(ws.id)
        .bind(input.contact_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(E::Bad("This deal has another contact."))?,
        None => input.project_id,
    };
    own_project(&mut tx, ws.id, project).await?;
    let row: Option<(Uuid,)> = sqlx::query_as(
        "INSERT INTO conversations (workspace_id, contact_id, project_id, channel, subject, creator_id, deal_id)
         SELECT workspace_id, id, $3, $4, $5, $6, $7 FROM contacts WHERE id = $1 AND workspace_id = $2
         RETURNING id",
    )
    .bind(input.contact_id)
    .bind(ws.id)
    .bind(project)
    .bind(&input.channel)
    .bind(subject)
    .bind(viewer.id)
    .bind(input.deal_id)
    .fetch_optional(&mut *tx)
    .await?;
    let (id,) = row.ok_or(E::NotFound(contacts::MISSING))?;
    insert_message(&app, &mut tx, ws.id, id, viewer.id, input.message).await?;
    tx.commit().await?;
    Ok(Json(
        json!({"conversation": one(&app.pool, ws.id, id).await?}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationPatch {
    subject: Option<String>,
    #[serde(default, deserialize_with = "present")]
    project_id: Option<Option<Uuid>>,
    /// `null` takes the result back: the state follows the messages again.
    #[serde(default, deserialize_with = "present")]
    result: Option<Option<String>>,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<ConversationPatch>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let subject = input.subject.as_deref().map(clean_subject).transpose()?;
    let result = input.result.clone().flatten();
    if result.as_deref().is_some_and(|r| !RESULTS.contains(&r)) {
        return Err(E::Bad("Unknown conversation result."));
    }
    let mut tx = app.pool.begin().await?;
    own_project(&mut tx, ws.id, input.project_id.flatten()).await?;
    sqlx::query(
        "UPDATE conversations SET subject = COALESCE($3, subject),
                project_id = CASE WHEN $4 THEN $5 ELSE project_id END,
                result = CASE WHEN $6 THEN $7 ELSE result END, updated_at = now()
         WHERE id = $1 AND workspace_id = $2",
    )
    .bind(id)
    .bind(ws.id)
    .bind(subject)
    .bind(input.project_id.is_some())
    .bind(input.project_id.flatten())
    .bind(input.result.is_some())
    .bind(result)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(
        json!({"conversation": one(&app.pool, ws.id, id).await?}),
    ))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    let done = sqlx::query("DELETE FROM conversations WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(ws.id)
        .execute(&app.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    tokio::spawn(storage::sweep(app));
    Ok(StatusCode::NO_CONTENT)
}

pub async fn message_create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<MessageInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let id = insert_message(&app, &mut tx, ws.id, id, viewer.id, input).await?;
    tx.commit().await?;
    Ok(Json(json!({"message": message(&app, id).await?})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessagePatch {
    status: Option<String>,
    body: Option<String>,
    sent_at: Option<DateTime<Utc>>,
    /// Replaces the whole list; the files the message keeps are named by their ids.
    files: Option<Vec<Uuid>>,
}

/// Locks the conversation of the message, which changes with it.
async fn touch(conn: &mut PgConnection, workspace: Uuid, message: Uuid) -> R<()> {
    let done = sqlx::query(
        "UPDATE conversations SET updated_at = now()
         WHERE workspace_id = $1 AND id = (SELECT conversation_id FROM messages WHERE id = $2)",
    )
    .bind(workspace)
    .bind(message)
    .execute(conn)
    .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING_MESSAGE));
    }
    Ok(())
}

/// Anyone may change a message: an agent leaves a draft, a person sends it and marks it as sent.
pub async fn message_patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<MessagePatch>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let body = input.body.as_deref().map(clean_body).transpose()?;
    let mut tx = app.pool.begin().await?;
    touch(&mut tx, ws.id, id).await?;
    let (direction, status, sent_at): (String, Option<String>, Option<DateTime<Utc>>) =
        sqlx::query_as("SELECT direction, status, sent_at FROM messages WHERE id = $1")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    let (status, sent_at) = sending(
        &direction,
        input.status.or(status),
        input.sent_at.or(sent_at),
    )?;
    let other_files = match &input.files {
        Some(files) => {
            attachments::set_message_files(&app, &mut tx, ws.id, id, viewer.id, files).await?
        }
        None => false,
    };
    sqlx::query(
        "UPDATE messages SET status = $2, sent_at = $3, body = COALESCE($4, body),
                edited_at = CASE WHEN $4 <> body OR $5 THEN now() ELSE edited_at END
         WHERE id = $1",
    )
    .bind(id)
    .bind(status)
    .bind(sent_at)
    .bind(body)
    .bind(other_files)
    .execute(&mut *tx)
    .await?;
    deals::written(&mut tx, id).await?;
    tx.commit().await?;
    if other_files {
        tokio::spawn(storage::sweep(app.clone())); // the files taken off
    }
    Ok(Json(json!({"message": message(&app, id).await?})))
}

pub async fn message_remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    touch(&mut tx, ws.id, id).await?;
    sqlx::query("DELETE FROM messages WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app));
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_sent_messages_have_both_a_status_and_a_time() {
        let at = Utc::now();
        let of = |direction, status: Option<&str>, sent_at| {
            sending(direction, status.map(str::to_owned), sent_at).ok()
        };
        assert_eq!(of("in", None, Some(at)), Some((None, Some(at))));
        assert_eq!(of("in", Some("sent"), None), None);
        assert_eq!(
            of("out", Some("read"), Some(at)),
            Some((Some("read".into()), Some(at)))
        );
        assert_eq!(
            of("out", Some("draft"), Some(at)),
            Some((Some("draft".into()), None))
        );
        let (status, sent_at) = of("out", None, None).unwrap();
        assert_eq!(status.as_deref(), Some("sent"));
        assert!(sent_at.is_some());
        assert_eq!(of("out", Some("lost"), None), None);
        assert_eq!(of("both", None, None), None);
    }
}
