//! Files of issues. A file belongs to the issue, and the description or a comment shows it where its Markdown says
//! `attachment:<id>`. It goes straight to the storage in parts, like a version of a video, and leaves it with the issue.
//! People add files while they write a new issue: such a draft has no issue until `take_drafts` gives it one.
//! A message of a conversation has files of its own, see `set_message_files`.

use crate::{
    App, E, J, P, R, User,
    auth::{Viewer, access},
    billing, issues, storage, text,
};
use axum::{Json, extract::State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::collections::BTreeSet;
use uuid::Uuid;

pub const MAX_SIZE: i64 = 500 * 1024 * 1024;
const MESSAGE_FILES: usize = 20;
/// A file that pages only offer to save.
const OTHER: &str = "application/octet-stream";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: Uuid,
    pub file_name: String,
    #[serde(skip)]
    file_key: String,
    #[serde(skip)]
    pub message_id: Option<Uuid>,
    pub content_type: String,
    pub size: i64,
    #[sqlx(json)]
    author: User,
    created_at: DateTime<Utc>,
    /// What to put into a text to show the file there. This and the links are filled by `with_links`.
    #[sqlx(default)]
    markdown: String,
    /// Signed links: to show, only for a picture, a video or a sound, and to save.
    #[sqlx(default)]
    url: Option<String>,
    #[sqlx(default)]
    pub download_url: Option<String>,
}

const SELECT: &str =
    "SELECT a.id, a.file_name, a.file_key, a.message_id, a.content_type, a.size, a.created_at,
        json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS author
    FROM attachments a JOIN users u ON u.id = a.author_id";

/// The type of a file that browsers show by themselves and that cannot run scripts: so no SVG and no HTML.
fn content_type(name: &str) -> &'static str {
    let extension = name.rsplit_once('.').map_or("", |(_, extension)| extension);
    match extension.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        _ => OTHER,
    }
}

fn markdown(id: Uuid, name: &str, content_type: &str) -> String {
    let mut label = String::new();
    for c in name.chars() {
        if "\\[]*`<".contains(c) {
            label.push('\\');
        }
        label.push(if c.is_control() { ' ' } else { c });
    }
    let mark = if content_type == OTHER { "" } else { "!" };
    format!("{mark}[{label}](attachment:{id})")
}

async fn with_links(app: &App, mut file: Attachment) -> R<Attachment> {
    file.markdown = markdown(file.id, &file.file_name, &file.content_type);
    if let Some(s3) = &app.s3 {
        if file.content_type != OTHER {
            file.url = Some(storage::link(s3, &file.file_key, None).await?);
        }
        file.download_url = Some(storage::link(s3, &file.file_key, Some(&file.file_name)).await?);
    }
    Ok(file)
}

/// The uploaded files of an issue, oldest first.
pub async fn of_issue(app: &App, issue: Uuid) -> R<Vec<Attachment>> {
    let files: Vec<Attachment> = sqlx::query_as(&format!(
        "{SELECT} WHERE a.upload_id IS NULL AND (a.issue_id = $1 OR
            (a.issue_id = (SELECT set_id FROM models WHERE issue_id = $1)
             AND strpos((SELECT v.body FROM model_versions v WHERE v.issue_id = a.issue_id
                         AND v.stage = 'references' ORDER BY v.number DESC LIMIT 1), 'attachment:' || a.id) > 0))
         ORDER BY a.created_at, a.id"
    ))
    .bind(issue)
    .fetch_all(&app.pool)
    .await?;
    linked(app, files).await
}

pub async fn of_analysis(app: &App, analysis: Uuid) -> R<Vec<Attachment>> {
    let files = sqlx::query_as(&format!(
        "{SELECT} WHERE a.analysis_id = $1 ORDER BY a.created_at, a.id"
    ))
    .bind(analysis)
    .fetch_all(&app.pool)
    .await?;
    linked(app, files).await
}

/// The files of the messages, each with its `message_id`.
pub async fn of_messages(app: &App, messages: &[Uuid]) -> R<Vec<Attachment>> {
    let files = sqlx::query_as(&format!(
        "{SELECT} WHERE a.message_id = ANY($1) ORDER BY a.created_at, a.id"
    ))
    .bind(messages)
    .fetch_all(&app.pool)
    .await?;
    linked(app, files).await
}

async fn linked(app: &App, files: Vec<Attachment>) -> R<Vec<Attachment>> {
    let mut linked = Vec::with_capacity(files.len());
    for file in files {
        linked.push(with_links(app, file).await?);
    }
    Ok(linked)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInput {
    file_name: String,
    size: i64,
}

/// Opens an upload: the parts go to the signed links, then `finish` makes them a file of the issue, or a draft without one.
pub async fn open(
    app: &App,
    workspace: Uuid,
    issue: Option<Uuid>,
    author: Uuid,
    file: &FileInput,
) -> R<Value> {
    let s3 = app.storage()?;
    let name = text(
        &file.file_name,
        255,
        "A file name takes 1 to 255 characters.",
    )?;
    if !(1..=MAX_SIZE).contains(&file.size) {
        return Err(E::Bad("The file must not be empty or larger than 500 MB."));
    }
    let id = Uuid::new_v4();
    let folder = issue.map_or("drafts".into(), |issue| issue.to_string());
    let key = format!("attachments/{workspace}/{folder}/{id}");
    let content_type = content_type(&name);
    let mut tx = app.pool.begin().await?;
    billing::allow_file(&mut tx, workspace, file.size).await?;
    let upload = storage::start(s3, &key, content_type).await?;
    sqlx::query(
        "INSERT INTO attachments (id, issue_id, author_id, file_name, file_key, content_type, size, upload_id,
                                  workspace_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $2 IS NULL THEN $9 END)",
    )
    .bind(id)
    .bind(issue)
    .bind(author)
    .bind(&name)
    .bind(&key)
    .bind(content_type)
    .bind(file.size)
    .bind(&upload)
    .bind(workspace)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(json!({
        "id": id,
        "partSize": storage::PART_SIZE,
        "parts": storage::part_links(s3, &key, &upload, file.size).await?,
    }))
}

/// Keeps a small file that came in the request itself as a draft of `author` and returns its id and its Markdown:
/// `take_drafts` gives it to the issue whose description has that text. If the storage fails, the row is swept like any draft.
pub async fn put_draft(
    app: &App,
    workspace: Uuid,
    author: Uuid,
    name: &str,
    bytes: Vec<u8>,
) -> R<(Uuid, String)> {
    let s3 = app.storage()?;
    let id = Uuid::new_v4();
    let key = format!("attachments/{workspace}/drafts/{id}");
    let content_type = content_type(name);
    let mut tx = app.pool.begin().await?;
    billing::allow_file(&mut tx, workspace, bytes.len() as i64).await?;
    sqlx::query(
        "INSERT INTO attachments (id, author_id, file_name, file_key, content_type, size, workspace_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(id)
    .bind(author)
    .bind(name)
    .bind(&key)
    .bind(content_type)
    .bind(bytes.len() as i64)
    .bind(workspace)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    storage::put(s3, &key, content_type, bytes).await?;
    Ok((id, markdown(id, name, content_type)))
}

/// Puts the uploaded parts together. Only who opened the upload ends it.
pub async fn finish(app: &App, issue: Option<Uuid>, author: Uuid, id: Uuid) -> R<Attachment> {
    let s3 = app.storage()?;
    let mut tx = app.pool.begin().await?;
    let row: Option<(String, i64, String)> = sqlx::query_as(
        "SELECT file_key, size, upload_id FROM attachments
         WHERE id = $1 AND issue_id IS NOT DISTINCT FROM $2 AND author_id = $3 AND upload_id IS NOT NULL FOR UPDATE",
    )
    .bind(id)
    .bind(issue)
    .bind(author)
    .fetch_optional(&mut *tx)
    .await?;
    let (key, size, upload) = row.ok_or(E::NotFound("Upload not found."))?;
    if !storage::finish(s3, &key, &upload, size).await? {
        return Err(E::Conflict("The file is not fully uploaded."));
    }
    sqlx::query("UPDATE attachments SET upload_id = NULL, created_at = now() WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let file = sqlx::query_as(&format!("{SELECT} WHERE a.id = $1"))
        .bind(id)
        .fetch_one(&app.pool)
        .await?;
    with_links(app, file).await
}

/// Gives a new issue the files its author sent while writing it: the ones the description names.
pub async fn take_drafts(
    conn: &mut PgConnection,
    workspace: Uuid,
    issue: Uuid,
    author: Uuid,
    description: &str,
) -> R<()> {
    sqlx::query(
        "UPDATE attachments SET issue_id = $1, workspace_id = NULL
         WHERE issue_id IS NULL AND workspace_id = $2 AND author_id = $3 AND upload_id IS NULL
           AND strpos($4, 'attachment:' || id) > 0",
    )
    .bind(issue)
    .bind(workspace)
    .bind(author)
    .bind(description)
    .execute(conn)
    .await?;
    Ok(())
}

/// Makes `files` the files of a message and says whether they have changed. A draft of the author becomes the message's, a
/// file of an issue is copied, so that what was sent stays when the issue goes, and one the message has stays with it.
pub async fn set_message_files(
    app: &App,
    conn: &mut PgConnection,
    workspace: Uuid,
    message: Uuid,
    author: Uuid,
    files: &[Uuid],
) -> R<bool> {
    let files: BTreeSet<Uuid> = files.iter().copied().collect();
    if files.len() > MESSAGE_FILES {
        return Err(E::Bad("A message takes up to 20 files."));
    }
    let removed = sqlx::query("DELETE FROM attachments WHERE message_id = $1 AND id <> ALL($2)")
        .bind(message)
        .bind(files.iter().copied().collect::<Vec<_>>())
        .execute(&mut *conn)
        .await?;
    let mut changed = removed.rows_affected() > 0;
    for id in files {
        let source: Option<Source> = sqlx::query_as(
            "SELECT a.message_id IS NOT NULL AS own, a.issue_id IS NOT NULL AS of_issue, a.file_name, a.file_key,
                    a.content_type, a.size
             FROM attachments a LEFT JOIN issues i ON i.id = a.issue_id
             WHERE a.id = $1 AND a.upload_id IS NULL
               AND (a.message_id = $2 OR i.workspace_id = $3 OR (a.workspace_id = $3 AND a.author_id = $4))",
        )
        .bind(id)
        .bind(message)
        .bind(workspace)
        .bind(author)
        .fetch_optional(&mut *conn)
        .await?;
        let source = source.ok_or(E::NotFound("File not found."))?;
        if source.own {
            continue;
        }
        changed = true;
        if !source.of_issue {
            sqlx::query(
                "UPDATE attachments SET message_id = $2, workspace_id = NULL WHERE id = $1",
            )
            .bind(id)
            .bind(message)
            .execute(&mut *conn)
            .await?;
            continue;
        }
        let s3 = app.storage()?;
        let id = Uuid::new_v4();
        let key = format!("attachments/{workspace}/messages/{id}");
        billing::allow_file(conn, workspace, source.size).await?;
        sqlx::query(
            "INSERT INTO attachments (id, message_id, author_id, file_name, file_key, content_type, size)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(id)
        .bind(message)
        .bind(author)
        .bind(&source.file_name)
        .bind(&key)
        .bind(&source.content_type)
        .bind(source.size)
        .execute(&mut *conn)
        .await?;
        storage::copy(s3, &source.file_key, &key).await?;
    }
    Ok(changed)
}

#[derive(FromRow)]
struct Source {
    /// The message has it already.
    own: bool,
    of_issue: bool,
    file_name: String,
    file_key: String,
    content_type: String,
    size: i64,
}

/* ---------- Handlers ---------- */

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    Ok(Json(json!({"attachments": of_issue(&app, issue).await?})))
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<FileInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let upload = open(&app, ws.id, Some(issue), viewer.id, &input).await?;
    Ok(Json(json!({"upload": upload})))
}

pub async fn complete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier, id)): P<(String, String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let attachment = finish(&app, Some(issue), viewer.id, id).await?;
    Ok(Json(json!({"attachment": attachment})))
}

/// `create` for an issue that is still being written.
pub async fn draft_create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<FileInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let upload = open(&app, ws.id, None, viewer.id, &input).await?;
    Ok(Json(json!({"upload": upload})))
}

pub async fn draft_complete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    access(&app, &viewer, &slug).await?;
    let attachment = finish(&app, None, viewer.id, id).await?;
    Ok(Json(json!({"attachment": attachment})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_media_is_shown_and_nothing_that_runs_scripts() {
        assert_eq!(content_type("Before.PNG"), "image/png");
        assert_eq!(content_type("run.webm"), "video/webm");
        for name in [
            "icon.svg",
            "page.html",
            "a.png.html",
            "build.log",
            "png",
            "",
        ] {
            assert_eq!(content_type(name), OTHER, "{name}");
        }
    }

    #[test]
    fn a_name_cannot_break_out_of_the_markdown() {
        let id = Uuid::nil();
        assert_eq!(
            markdown(id, "shot 1.png", "image/png"),
            format!("![shot 1.png](attachment:{id})")
        );
        assert_eq!(
            markdown(id, "a](http://x)[b\n.log", OTHER),
            format!("[a\\](http://x)\\[b .log](attachment:{id})")
        );
    }
}
