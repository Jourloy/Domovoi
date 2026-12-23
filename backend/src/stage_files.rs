//! Files of the stages of videos and 3D models: what the work or a check has to take into account. People upload them
//! while they set up the workflow, and saving it puts them into the stages. Whoever works on the stage gets them with the
//! video or the model.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    billing, storage, text,
};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

/// Agents get every file of the stage on their computer before they start, so these are smaller than files of issues.
const MAX_SIZE: i64 = 100 * 1024 * 1024;
const MAX_FILES: usize = 20;

#[derive(Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct StageFile {
    id: Uuid,
    #[serde(skip)]
    pub project_id: Uuid,
    #[serde(skip)]
    pub stage: Option<String>,
    file_name: String,
    #[serde(skip)]
    file_key: String,
    size: i64,
    /// A signed link to save the file. Filled by `with_links`.
    #[sqlx(default)]
    download_url: Option<String>,
}

const SELECT: &str = "SELECT f.id, f.project_id, f.stage, f.file_name, f.file_key, f.size
    FROM video_stage_files f JOIN projects p ON p.id = f.project_id";

async fn with_links(app: &App, mut files: Vec<StageFile>) -> R<Vec<StageFile>> {
    if let Some(s3) = &app.s3 {
        for file in &mut files {
            file.download_url =
                Some(storage::link(s3, &file.file_key, Some(&file.file_name)).await?);
        }
    }
    Ok(files)
}

/// The files of all stages of the workspace, oldest first.
pub async fn of_workspace(app: &App, workspace: Uuid) -> R<Vec<StageFile>> {
    let files = sqlx::query_as(&format!(
        "{SELECT} WHERE p.workspace_id = $1 AND f.stage IS NOT NULL ORDER BY f.created_at, f.id"
    ))
    .bind(workspace)
    .fetch_all(&app.pool)
    .await?;
    with_links(app, files).await
}

/// The files of one stage, oldest first.
pub async fn of_stage(app: &App, project: Uuid, stage: &str) -> R<Vec<StageFile>> {
    let files = sqlx::query_as(&format!(
        "{SELECT} WHERE f.project_id = $1 AND f.stage = $2 ORDER BY f.created_at, f.id"
    ))
    .bind(project)
    .bind(stage)
    .fetch_all(&app.pool)
    .await?;
    with_links(app, files).await
}

/// Leaves the stage with these files and no others.
pub async fn set(conn: &mut PgConnection, project: Uuid, stage: &str, files: &[Uuid]) -> R<()> {
    if files.len() > MAX_FILES {
        return Err(E::Bad("A stage can have up to 20 files."));
    }
    sqlx::query(
        "DELETE FROM video_stage_files WHERE project_id = $1 AND stage = $2 AND id <> ALL($3)",
    )
    .bind(project)
    .bind(stage)
    .bind(files)
    .execute(&mut *conn)
    .await?;
    let (missing,): (bool,) = sqlx::query_as(
        "WITH kept AS (UPDATE video_stage_files SET stage = $2
                       WHERE project_id = $1 AND id = ANY($3) AND upload_id IS NULL RETURNING id)
         SELECT EXISTS (SELECT unnest($3::uuid[]) EXCEPT SELECT id FROM kept)",
    )
    .bind(project)
    .bind(stage)
    .bind(files)
    .fetch_one(conn)
    .await?;
    if missing {
        return Err(E::Conflict(
            "One of the stage's files was deleted. Attach it again.",
        ));
    }
    Ok(())
}

/* ---------- Handlers ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInput {
    file_name: String,
    size: i64,
}

/// Opens an upload: the parts go to the signed links, then `complete` makes them a file.
pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<FileInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let s3 = app.storage()?;
    let name = text(
        &input.file_name,
        255,
        "A file name takes 1 to 255 characters.",
    )?;
    if !(1..=MAX_SIZE).contains(&input.size) {
        return Err(E::Bad("The file must not be empty or larger than 100 MB."));
    }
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
    // Files of a workflow that was closed without saving.
    sqlx::query(
        "DELETE FROM video_stage_files WHERE project_id = $1 AND stage IS NULL
           AND created_at < now() - interval '2 days'",
    )
    .bind(project)
    .execute(&app.pool)
    .await?;
    let id = Uuid::new_v4();
    let key = format!("videos/{}/stages/{id}", ws.id);
    let mut tx = app.pool.begin().await?;
    billing::allow_file(&mut tx, ws.id, input.size).await?;
    let upload = storage::start(s3, &key, "application/octet-stream").await?;
    sqlx::query(
        "INSERT INTO video_stage_files (id, project_id, file_name, file_key, size, upload_id)
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(id)
    .bind(project)
    .bind(&name)
    .bind(&key)
    .bind(input.size)
    .bind(&upload)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"upload": {
        "id": id,
        "partSize": storage::PART_SIZE,
        "parts": storage::part_links(s3, &key, &upload, input.size).await?,
    }})))
}

/// Puts the uploaded parts together. The file belongs to no stage until the workflow is saved with it.
pub async fn complete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project, id)): P<(String, Uuid, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let s3 = app.storage()?;
    let mut tx = app.pool.begin().await?;
    let row: Option<(String, i64, String)> = sqlx::query_as(
        "SELECT f.file_key, f.size, f.upload_id FROM video_stage_files f JOIN projects p ON p.id = f.project_id
         WHERE f.id = $1 AND f.project_id = $2 AND p.workspace_id = $3 AND f.upload_id IS NOT NULL FOR UPDATE OF f",
    )
    .bind(id)
    .bind(project)
    .bind(ws.id)
    .fetch_optional(&mut *tx)
    .await?;
    let (key, size, upload) = row.ok_or(E::NotFound("Upload not found."))?;
    if !storage::finish(s3, &key, &upload, size).await? {
        return Err(E::Conflict("The file is not fully uploaded."));
    }
    sqlx::query("UPDATE video_stage_files SET upload_id = NULL WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let files = sqlx::query_as(&format!("{SELECT} WHERE f.id = $1"))
        .bind(id)
        .fetch_all(&app.pool)
        .await?;
    Ok(Json(
        json!({"file": with_links(&app, files).await?.into_iter().next()}),
    ))
}
