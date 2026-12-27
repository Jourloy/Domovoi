//! What a person gives agents to write articles from: files, links and notes of a project ("Knowledge" in `docs/api.md`).
//! Each says how it may be used, and what must stay inside never goes to a stage that works with the web.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    automation::announce,
    billing, storage, text,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use uuid::Uuid;

/// Agents get every file on their computer before they start.
const MAX_SIZE: i64 = 100 * 1024 * 1024;
const MAX_ITEMS: i64 = 100;
const MISSING: &str = "There is no such thing in the knowledge.";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    id: Uuid,
    /// `file`, `link` or `note`.
    kind: String,
    /// `cite` — may be named in an article, `context` — only to understand, `style` — how to write.
    #[serde(rename = "use")]
    usage: String,
    /// Of a file its name.
    title: String,
    /// The address of a link, the text of a note.
    body: String,
    #[serde(skip)]
    file_key: Option<String>,
    size: Option<i64>,
    created_at: DateTime<Utc>,
    #[sqlx(default)]
    download_url: Option<String>,
}

impl Item {
    pub(crate) fn is_inner(&self) -> bool {
        self.usage == "context"
    }
}

const SELECT: &str = "SELECT k.id, k.kind, k.use AS usage, k.title, k.body, k.file_key, k.size, k.created_at FROM knowledge k";

async fn with_links(app: &App, mut items: Vec<Item>) -> R<Vec<Item>> {
    if let Some(s3) = &app.s3 {
        for item in &mut items {
            if let Some(key) = &item.file_key {
                item.download_url = Some(storage::link(s3, key, Some(&item.title)).await?);
            }
        }
    }
    Ok(items)
}

pub(crate) async fn of_project(app: &App, project: Uuid) -> R<Vec<Item>> {
    let items = sqlx::query_as(&format!(
        "{SELECT} WHERE k.project_id = $1 AND k.upload_id IS NULL ORDER BY k.created_at, k.id"
    ))
    .bind(project)
    .fetch_all(&app.pool)
    .await?;
    with_links(app, items).await
}

/// The project of the workspace, for a person.
pub(crate) async fn project_of(
    app: &App,
    viewer: &Viewer,
    slug: &str,
    project: Uuid,
) -> R<crate::auth::Ws> {
    let ws = access(app, viewer, slug).await?;
    ws.human()?;
    let found: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL)",
    )
    .bind(project)
    .bind(ws.id)
    .fetch_one(&app.pool)
    .await?;
    if !found {
        return Err(E::NotFound("Project not found."));
    }
    Ok(ws)
}

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    project_of(&app, &viewer, &slug, project).await?;
    Ok(Json(json!({"items": of_project(&app, project).await?})))
}

#[derive(Deserialize)]
pub struct CreateInput {
    /// `link` or `note`; a file comes through `upload`.
    kind: String,
    #[serde(rename = "use")]
    usage: String,
    title: String,
    body: String,
}

fn usage(value: &str) -> R<&str> {
    if !["cite", "context", "style"].contains(&value) {
        return Err(E::Bad("Say how it may be used."));
    }
    Ok(value)
}

fn titled(value: &str) -> R<String> {
    text(value, 255, "The name takes 1 to 255 characters.")
}

fn written(kind: &str, body: &str) -> R<String> {
    if kind == "link" {
        let link = text(body, 2000, "Enter the address of the page.")?;
        if !link.starts_with("https://") && !link.starts_with("http://") {
            return Err(E::Bad("Enter the address of the page."));
        }
        return Ok(link);
    }
    text(body, 100_000, "The note takes 1 to 100,000 characters.")
}

async fn room(app: &App, project: Uuid) -> R<()> {
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM knowledge WHERE project_id = $1")
        .bind(project)
        .fetch_one(&app.pool)
        .await?;
    if count >= MAX_ITEMS {
        return Err(E::Conflict(
            "The knowledge of a project holds up to 100 things.",
        ));
    }
    Ok(())
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<CreateInput>,
) -> R<Json<Value>> {
    let ws = project_of(&app, &viewer, &slug, project).await?;
    if !["link", "note"].contains(&input.kind.as_str()) {
        return Err(E::Bad("Add a link or a note."));
    }
    room(&app, project).await?;
    let mut tx = app.pool.begin().await?;
    sqlx::query(
        "INSERT INTO knowledge (project_id, kind, use, title, body, created_by) VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(project)
    .bind(&input.kind)
    .bind(usage(&input.usage)?)
    .bind(titled(&input.title)?)
    .bind(written(&input.kind, &input.body)?)
    .bind(viewer.id)
    .execute(&mut *tx)
    .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(Json(json!({"items": of_project(&app, project).await?})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInput {
    file_name: String,
    size: i64,
    #[serde(rename = "use")]
    usage: String,
}

/// Opens an upload: the parts go to the signed links, then `complete` makes them a file.
pub async fn upload(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<FileInput>,
) -> R<Json<Value>> {
    let ws = project_of(&app, &viewer, &slug, project).await?;
    let s3 = app.storage()?;
    let name = text(
        &input.file_name,
        255,
        "A file name takes 1 to 255 characters.",
    )?;
    if !(1..=MAX_SIZE).contains(&input.size) {
        return Err(E::Bad("The file must not be empty or larger than 100 MB."));
    }
    room(&app, project).await?;
    let id = Uuid::new_v4();
    let key = format!("knowledge/{}/{id}", ws.id);
    let mut tx = app.pool.begin().await?;
    billing::allow_file(&mut tx, ws.id, input.size).await?;
    let upload = storage::start(s3, &key, "application/octet-stream").await?;
    sqlx::query(
        "INSERT INTO knowledge (id, project_id, kind, use, title, file_key, size, upload_id, created_by)
         VALUES ($1, $2, 'file', $3, $4, $5, $6, $7, $8)",
    )
    .bind(id)
    .bind(project)
    .bind(usage(&input.usage)?)
    .bind(&name)
    .bind(&key)
    .bind(input.size)
    .bind(&upload)
    .bind(viewer.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"upload": {
        "id": id,
        "partSize": storage::PART_SIZE,
        "parts": storage::part_links(s3, &key, &upload, input.size).await?,
    }})))
}

pub async fn complete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project, id)): P<(String, Uuid, Uuid)>,
) -> R<Json<Value>> {
    let ws = project_of(&app, &viewer, &slug, project).await?;
    let s3 = app.storage()?;
    let mut tx = app.pool.begin().await?;
    let row: Option<(String, i64, String)> = sqlx::query_as(
        "SELECT file_key, size, upload_id FROM knowledge
         WHERE id = $1 AND project_id = $2 AND upload_id IS NOT NULL FOR UPDATE",
    )
    .bind(id)
    .bind(project)
    .fetch_optional(&mut *tx)
    .await?;
    let (key, size, upload) = row.ok_or(E::NotFound("Upload not found."))?;
    if !storage::finish(s3, &key, &upload, size).await? {
        return Err(E::Conflict("The file is not fully uploaded."));
    }
    sqlx::query("UPDATE knowledge SET upload_id = NULL WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(Json(json!({"items": of_project(&app, project).await?})))
}

#[derive(Deserialize)]
pub struct PatchInput {
    #[serde(rename = "use")]
    usage: Option<String>,
    title: Option<String>,
    body: Option<String>,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project, id)): P<(String, Uuid, Uuid)>,
    J(input): J<PatchInput>,
) -> R<Json<Value>> {
    let ws = project_of(&app, &viewer, &slug, project).await?;
    let mut tx = app.pool.begin().await?;
    let kind: String = sqlx::query_scalar(
        "SELECT kind FROM knowledge WHERE id = $1 AND project_id = $2 FOR UPDATE",
    )
    .bind(id)
    .bind(project)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::NotFound(MISSING))?;
    let body = match &input.body {
        Some(body) if kind != "file" => Some(written(&kind, body)?),
        _ => None,
    };
    sqlx::query(
        "UPDATE knowledge SET use = COALESCE($2, use), title = COALESCE($3, title), body = COALESCE($4, body) WHERE id = $1",
    )
    .bind(id)
    .bind(input.usage.as_deref().map(usage).transpose()?)
    .bind(input.title.as_deref().map(titled).transpose()?)
    .bind(body)
    .execute(&mut *tx)
    .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(Json(json!({"items": of_project(&app, project).await?})))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project, id)): P<(String, Uuid, Uuid)>,
) -> R<StatusCode> {
    let ws = project_of(&app, &viewer, &slug, project).await?;
    let mut tx = app.pool.begin().await?;
    let gone = sqlx::query("DELETE FROM knowledge WHERE id = $1 AND project_id = $2")
        .bind(id)
        .bind(project)
        .execute(&mut *tx)
        .await?;
    if gone.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app.clone()));
    Ok(StatusCode::NO_CONTENT)
}
