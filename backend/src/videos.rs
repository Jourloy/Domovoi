//! Videos: issues that go through the stages of their project's workflow instead of statuses. A stage moves only by
//! the actions here, so an agent cannot accept its own video: videos are accepted and published by people, and a brief
//! by a person or by the agent the project trusts with checking briefs.

use crate::{
    App, E, J, P, Q, R, User, assistants,
    auth::{Role, Viewer, Ws, access},
    billing,
    comments::{self, Ask},
    issues::{self, Changes, ProjectRef, choice, record, stamps},
    present,
    stage_files::{self, StageFile},
    storage, text, workspaces,
};
use axum::{Json, extract::State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::collections::HashMap;
use uuid::Uuid;

const MISSING: &str = "Video not found.";
const PLATFORMS: [&str; 3] = ["youtube", "tiktok", "instagram"];
/// The stages somebody answers for, in their order, and whether an agent can.
const WORK: [(&str, bool); 7] = [
    ("brief", true),
    ("brief_review", true),
    ("production", true),
    ("video_check", true),
    ("review", false),
    ("localization", true),
    ("publication", false),
];
/// A check has nothing to look at without the work it checks, and a video is translated from its publication.
const CHECKS: [(&str, &str); 5] = [
    ("brief_review", "brief"),
    ("video_check", "production"),
    ("video_check", "review"),
    ("review", "production"),
    ("localization", "publication"),
];
/// Consecutive corrections per check before a person has to step in.
const AGENT_RETURNS: i64 = 3;
const MAX_SIZE: i64 = 2 * 1024 * 1024 * 1024;
const LIST_LIMIT: i64 = 500;

/// Where a video is, as the issue `i` of a query shows it.
pub(crate) const VIDEO_JSON: &str =
    "(SELECT json_build_object('stage', v.stage, 'stageAt', v.stage_at, 'assignee',
        (SELECT json_build_object('id', vu.id, 'name', vu.name, 'kind', vu.kind)
         FROM video_stages vs JOIN users vu ON vu.id = vs.assignee_id
         WHERE vs.project_id = i.project_id AND vs.stage = v.stage AND NOT v.imported))
     FROM videos v WHERE v.issue_id = i.id)";

/// Where an issue with a workflow of its own (a video or a 3D model) is, and who answers for that.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageMark {
    pub stage: String,
    pub stage_at: DateTime<Utc>,
    pub assignee: Option<User>,
}

/* ---------- Workflows ---------- */

#[derive(Serialize, Deserialize)]
pub struct Stage {
    stage: String,
    enabled: bool,
    assignee: Option<User>,
    instructions: String,
    /// Filled by `load_workflows`.
    #[serde(default)]
    files: Vec<StageFile>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Workflow {
    project_id: Uuid,
    platforms: Vec<String>,
    channel_ids: Vec<Uuid>,
    #[sqlx(json)]
    stages: Vec<Stage>,
}

async fn load_workflows(app: &App, workspace: Uuid) -> R<Vec<Workflow>> {
    let mut workflows: Vec<Workflow> = sqlx::query_as(
        "SELECT w.project_id, w.platforms,
                ARRAY(SELECT channel_id FROM video_channel_defaults
                      WHERE project_id = w.project_id ORDER BY channel_id) AS channel_ids,
                (SELECT json_agg(json_build_object('stage', s.stage, 'enabled', s.enabled,
                        'instructions', s.instructions, 'assignee',
                        CASE WHEN u.id IS NULL THEN NULL
                             ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END)
                        ORDER BY array_position($2::text[], s.stage))
                 FROM video_stages s LEFT JOIN users u ON u.id = s.assignee_id
                 WHERE s.project_id = w.project_id) AS stages
         FROM video_workflows w JOIN projects p ON p.id = w.project_id
         WHERE p.workspace_id = $1 AND p.archived_at IS NULL ORDER BY lower(p.name)",
    )
    .bind(workspace)
    .bind(WORK.map(|(stage, _)| stage))
    .fetch_all(&app.pool)
    .await?;
    for file in stage_files::of_workspace(app, workspace).await? {
        let stage = workflows
            .iter_mut()
            .filter(|w| Some(w.project_id) == file.project_id)
            .flat_map(|w| &mut w.stages)
            .find(|s| file.stage.as_ref() == Some(&s.stage));
        if let Some(stage) = stage {
            stage.files.push(file);
        }
    }
    Ok(workflows)
}

pub async fn workflows(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    Ok(Json(
        json!({"workflows": load_workflows(&app, ws.id).await?}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StageInput {
    stage: String,
    enabled: bool,
    assignee_id: Option<Uuid>,
    #[serde(default)]
    instructions: String,
    #[serde(default)]
    files: Vec<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowInput {
    platforms: Vec<String>,
    channel_ids: Option<Vec<Uuid>>,
    stages: Vec<StageInput>,
}

/// At least one known platform, each once, in the common order.
fn clean_platforms(input: &[String]) -> R<Vec<String>> {
    if input.is_empty() {
        return Err(E::Bad("Choose at least one platform."));
    }
    if input.iter().any(|p| !PLATFORMS.contains(&p.as_str())) {
        return Err(E::Bad("Unknown platform."));
    }
    Ok(PLATFORMS
        .iter()
        .filter(|known| input.iter().any(|p| p == *known))
        .map(|p| p.to_string())
        .collect())
}

/// A channel can be connected before the project has any videos. Leave existing workflows intact.
pub(crate) async fn ensure_workflow(
    conn: &mut PgConnection,
    project: Uuid,
    channel: Uuid,
) -> R<()> {
    sqlx::query(
        "WITH added AS (
            INSERT INTO video_workflows(project_id,platforms) VALUES ($1,'{youtube}')
            ON CONFLICT DO NOTHING RETURNING project_id
         ), defaults AS (
            INSERT INTO video_channel_defaults(project_id,channel_id) SELECT project_id,$3 FROM added
         )
         INSERT INTO video_stages(project_id,stage,enabled)
         SELECT project_id,stage,stage <> 'video_check' FROM added CROSS JOIN unnest($2::text[]) stage",
    )
    .bind(project)
    .bind(WORK.map(|(stage, _)| stage))
    .bind(channel)
    .execute(conn)
    .await?;
    Ok(())
}

/// Sets the whole workflow of a project. A stage that is not given is switched off and has nothing.
pub async fn workflow_put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<WorkflowInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let platforms = clean_platforms(&input.platforms)?;
    if input
        .stages
        .iter()
        .any(|s| !WORK.iter().any(|(stage, _)| *stage == s.stage))
    {
        return Err(E::Bad("Unknown stage."));
    }
    let chosen = |stage: &str| input.stages.iter().any(|s| s.stage == stage && s.enabled);
    let enabled = |stage: &str| {
        chosen(stage)
            && CHECKS
                .iter()
                .all(|(check, work)| *check != stage || chosen(work))
    };
    if !WORK.iter().any(|(stage, _)| enabled(stage)) {
        return Err(E::Bad("Leave at least one stage on."));
    }
    let mut tx = app.pool.begin().await?;
    let project_found: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $2 AND workspace_id = $1)",
    )
    .bind(ws.id)
    .bind(project)
    .fetch_one(&mut *tx)
    .await?;
    if !project_found {
        return Err(E::NotFound("Project not found."));
    }
    sqlx::query(
        "INSERT INTO video_workflows (project_id, platforms) VALUES ($1, $2)
         ON CONFLICT (project_id) DO UPDATE SET platforms = $2",
    )
    .bind(project)
    .bind(&platforms)
    .execute(&mut *tx)
    .await?;
    if input.channel_ids.is_some() || !platforms.iter().any(|p| p == "youtube") {
        sqlx::query("DELETE FROM video_channel_defaults WHERE project_id=$1")
            .bind(project)
            .execute(&mut *tx)
            .await?;
        if platforms.iter().any(|p| p == "youtube") {
            let ids = input.channel_ids.unwrap_or_default();
            let saved = sqlx::query(
                "INSERT INTO video_channel_defaults(project_id,channel_id)
                 SELECT $1,id FROM youtube_channels WHERE workspace_id=$2 AND id=ANY($3)",
            )
            .bind(project)
            .bind(ws.id)
            .bind(&ids)
            .execute(&mut *tx)
            .await?;
            if saved.rows_affected() != ids.len() as u64 {
                return Err(E::Bad("Check the chosen channels."));
            }
        }
    }
    let before: Vec<(String, Option<Uuid>)> =
        sqlx::query_as("SELECT stage, assignee_id FROM video_stages WHERE project_id = $1")
            .bind(project)
            .fetch_all(&mut *tx)
            .await?;
    for (stage, agents) in WORK {
        let given = input.stages.iter().find(|s| s.stage == stage);
        let assignee = given.and_then(|s| s.assignee_id);
        let instructions = given.map_or("", |s| s.instructions.trim());
        if instructions.chars().count() > 10_000 {
            return Err(E::Bad(
                "The instructions for a stage take up to 10,000 characters.",
            ));
        }
        if stage == "video_check" && enabled(stage) && assignee.is_none() {
            return Err(E::Bad("Assign an agent to analyze the video."));
        }
        let mut agent = None;
        if let Some(user) = assignee {
            if !workspaces::participant(&mut tx, ws.id, user).await? {
                return Err(E::Bad(
                    "The assignee must be a member or an agent of the workspace.",
                ));
            }
            let (kind,): (String,) = sqlx::query_as("SELECT kind FROM users WHERE id = $1")
                .bind(user)
                .fetch_one(&mut *tx)
                .await?;
            if stage == "video_check" && kind != "app" {
                return Err(E::Bad("Only an agent can analyze a video."));
            }
            if kind == "app" && !agents {
                return Err(E::Bad("Only a person can accept and publish videos."));
            }
            agent = (kind == "app").then_some(user);
        }
        sqlx::query(
            "INSERT INTO video_stages (project_id, stage, enabled, assignee_id, instructions) VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (project_id, stage) DO UPDATE SET enabled = $3, assignee_id = $4, instructions = $5",
        )
        .bind(project)
        .bind(stage)
        .bind(enabled(stage))
        .bind(assignee)
        .bind(instructions)
        .execute(&mut *tx)
        .await?;
        stage_files::set(&mut tx, project, stage, given.map_or(&[], |s| &s.files)).await?;
        let old = before
            .iter()
            .find(|(name, _)| name == stage)
            .and_then(|(_, user)| *user);
        if let Some(agent) = agent
            && old != Some(agent)
        {
            let started: Vec<Uuid> = sqlx::query_scalar(
                "UPDATE videos v SET stage_at = now() FROM issues i
                 WHERE i.id = v.issue_id AND i.project_id = $1 AND NOT v.imported AND v.stage = $2
                 RETURNING v.issue_id",
            )
            .bind(project)
            .bind(stage)
            .fetch_all(&mut *tx)
            .await?;
            for video in started {
                issues::reassigned(&mut tx, video, viewer.id, old, agent).await?;
            }
        }
    }
    // Who answers for a stage has changed: the tray app and open pages read the videos again.
    sqlx::query("SELECT pg_notify('changes', $1)")
        .bind(ws.id.to_string())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app.clone())); // the files taken off the stages
    let workflow = load_workflows(&app, ws.id)
        .await?
        .into_iter()
        .find(|w| w.project_id == project);
    Ok(Json(json!({"workflow": workflow})))
}

/* ---------- Reading ---------- */

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Post {
    id: Uuid,
    channel_id: Option<Uuid>,
    channel: Option<String>,
    /// What its texts are written in, if that is known.
    language: Option<String>,
    /// Which translation is published here; the video itself when absent.
    translation: Option<String>,
    youtube_id: Option<String>,
    platform: String,
    title: String,
    text: String,
    url: Option<String>,
    published_at: Option<DateTime<Utc>>,
    scheduled_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    id: Uuid,
    number: i32,
    /// Only of a translation.
    language: Option<String>,
    #[sqlx(json)]
    author: User,
    file_name: String,
    #[serde(skip)]
    file_key: String,
    content_type: String,
    size: i64,
    created_at: DateTime<Utc>,
    /// Signed links: to watch and to save. Filled by `fetch`.
    #[sqlx(default)]
    url: Option<String>,
    #[sqlx(default)]
    download_url: Option<String>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Video {
    id: Uuid,
    identifier: String,
    title: String,
    idea: String,
    format: String,
    brief: String,
    #[sqlx(json)]
    project: ProjectRef,
    imported: bool,
    stage: String,
    stage_at: DateTime<Utc>,
    #[sqlx(json(nullable))]
    assignee: Option<User>,
    instructions: String,
    #[sqlx(json)]
    creator: User,
    publish_at: Option<DateTime<Utc>>,
    #[sqlx(json)]
    posts: Vec<Post>,
    version_count: i64,
    accepted_version_id: Option<Uuid>,
    language: Option<String>,
    languages: Vec<String>,
    question_id: Option<Uuid>,
    comment_count: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    #[sqlx(skip)]
    versions: Vec<Version>,
    /// Of the current stage, from the workflow, like the instructions.
    #[sqlx(skip)]
    files: Vec<StageFile>,
}

fn select(full: bool) -> String {
    let long = |column: &'static str| if full { column } else { "''::text" };
    format!(
        "SELECT i.id, t.key || '-' || i.number AS identifier, i.title, {} AS idea, {} AS brief,
                json_build_object('id', p.id, 'name', p.name) AS project, v.imported, v.stage, v.stage_at,
                COALESCE(v.format, (SELECT COALESCE(u.reported_format,u.format) FROM video_posts b
                    JOIN youtube_uploads u ON u.channel_id=b.channel_id AND u.video_id=b.youtube_id
                    WHERE b.issue_id=i.id ORDER BY b.language IS NOT NULL,b.id LIMIT 1), 'video') AS format,
                CASE WHEN a.id IS NULL THEN NULL
                     ELSE json_build_object('id', a.id, 'name', a.name, 'kind', a.kind) END AS assignee,
                {} AS instructions,
                json_build_object('id', c.id, 'name', c.name, 'kind', c.kind) AS creator,
                COALESCE((SELECT min(u.scheduled_at) FROM video_posts b JOIN youtube_uploads u
                          ON u.channel_id=b.channel_id AND u.video_id=b.youtube_id WHERE b.issue_id=i.id),
                          v.publish_at) AS publish_at,
                COALESCE((SELECT json_agg(json_build_object('id',b.id,'channelId',c1.id,'channel',c1.name,'language',COALESCE(b.language,NULLIF(c1.language,''),v.language),
                                 'translation',b.language,
                                 'youtubeId',CASE WHEN c1.id IS NOT NULL AND (b.published_at IS NOT NULL OR u.scheduled_at IS NOT NULL)
                                                  THEN b.youtube_id END,'platform', b.platform, 'title', b.title, 'text', {},
                                 'url', CASE WHEN b.published_at IS NOT NULL OR u.scheduled_at IS NOT NULL THEN b.url END,
                                 'publishedAt', b.published_at, 'scheduledAt', u.scheduled_at)
                                 ORDER BY array_position($2::text[], b.platform),c1.name,b.id)
                          FROM video_posts b LEFT JOIN youtube_channels c1 ON c1.id=b.channel_id
                          LEFT JOIN youtube_uploads u ON u.channel_id=b.channel_id AND u.video_id=b.youtube_id
                          WHERE b.issue_id = i.id), '[]'::json) AS posts,
                (SELECT count(*) FROM video_versions x WHERE x.issue_id = i.id AND x.number IS NOT NULL
                   AND x.language IS NULL) AS version_count,
                v.accepted_version_id, v.language, v.languages, i.question_id,
                (SELECT count(*) FROM comments m WHERE m.issue_id = i.id) AS comment_count,
                i.created_at, i.updated_at
         FROM videos v
         JOIN issues i ON i.id = v.issue_id
         JOIN workspaces t ON t.id = i.workspace_id
         JOIN projects p ON p.id = i.project_id
         JOIN users c ON c.id = i.creator_id
         LEFT JOIN video_stages s ON s.project_id = p.id AND s.stage = v.stage AND NOT v.imported
         LEFT JOIN users a ON a.id = s.assignee_id
         WHERE i.workspace_id = $1",
        long("i.description"),
        long("v.brief"),
        if full {
            "COALESCE(s.instructions, '')"
        } else {
            "''::text"
        },
        long("b.body"),
    )
}

async fn fetch(app: &App, workspace: Uuid, id: Uuid) -> R<Video> {
    let mut video: Video = sqlx::query_as(&format!("{} AND i.id = $3", select(true)))
        .bind(workspace)
        .bind(PLATFORMS)
        .bind(id)
        .fetch_optional(&app.pool)
        .await?
        .ok_or(E::NotFound(MISSING))?;
    video.versions = sqlx::query_as(
        "SELECT x.id, x.number, x.language, json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS author,
                x.file_name, x.file_key, x.content_type, x.size, x.created_at
         FROM video_versions x JOIN users u ON u.id = x.author_id
         WHERE x.issue_id = $1 AND x.number IS NOT NULL ORDER BY x.number DESC",
    )
    .bind(id)
    .fetch_all(&app.pool)
    .await?;
    if let Some(s3) = &app.s3 {
        for version in &mut video.versions {
            let extension = version.file_key.rsplit('.').next().unwrap_or("mp4");
            let language = version.language.as_ref().map(|l| format!("-{l}"));
            let name = format!(
                "{}-v{}{}.{extension}",
                video.identifier,
                version.number,
                language.unwrap_or_default()
            );
            version.url = Some(storage::link(s3, &version.file_key, None).await?);
            version.download_url = Some(storage::link(s3, &version.file_key, Some(&name)).await?);
        }
    }
    if !video.imported {
        video.files = stage_files::of_stage(app, video.project.id, &video.stage).await?;
    }
    Ok(video)
}

async fn answer(app: &App, ws: &Ws, id: Uuid) -> R<Json<Value>> {
    Ok(Json(json!({"video": fetch(app, ws.id, id).await?})))
}

#[derive(Deserialize)]
pub struct Filter {
    #[serde(default)]
    project: Vec<String>,
    #[serde(default)]
    stage: Vec<String>,
    #[serde(default)]
    offset: u32,
}

/// Without ideas, briefs, texts, versions and files. The planned ones come first, by their date.
pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let project = choice(&filter.project, false);
    // Stable page boundaries, with work in progress ahead of the published archive.
    let videos: Vec<Video> = sqlx::query_as(&format!(
        "SELECT * FROM ({} AND p.archived_at IS NULL
           AND (NOT $3 OR p.id = ANY($4) OR lower(p.name) IN (SELECT lower(x) FROM unnest($5::text[]) x))
           AND (cardinality($6::text[]) = 0 OR v.stage = ANY($6))
         ORDER BY v.stage = 'published', CASE WHEN v.stage = 'published' THEN v.publish_at END DESC, i.created_at, i.id
         LIMIT {LIST_LIMIT} OFFSET $7) found
         ORDER BY publish_at NULLS LAST, created_at, id",
        select(false)
    ))
    .bind(ws.id)
    .bind(PLATFORMS)
    .bind(project.on)
    .bind(&project.ids)
    .bind(&project.names)
    .bind(&filter.stage)
    .bind(i64::from(filter.offset))
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"videos": videos})))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = video_id(&app, &ws, &identifier).await?;
    answer(&app, &ws, id).await
}

async fn video_id(app: &App, ws: &Ws, identifier: &str) -> R<Uuid> {
    issues::find_id(&app.pool, ws.id, identifier)
        .await?
        .ok_or(E::NotFound(MISSING))
}

/* ---------- Writing ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInput {
    project_id: Uuid,
    youtube: Option<Uploaded>,
    format: Option<String>,
    title: String,
    #[serde(default)]
    idea: String,
    publish_at: Option<DateTime<Utc>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Uploaded {
    channel_id: Uuid,
    youtube_id: String,
}

fn check_format(format: &str) -> R<&str> {
    match format {
        "video" | "short" | "stream" => Ok(format),
        _ => Err(E::Bad("Choose a video format.")),
    }
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<CreateInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if !viewer.assistant() {
        ws.human()?;
    }
    let mut tx = app.pool.begin().await?;
    let workflow: Option<Vec<String>> = sqlx::query_scalar(
        "SELECT w.platforms FROM video_workflows w JOIN projects p ON p.id = w.project_id
         WHERE p.id = $1 AND p.workspace_id = $2",
    )
    .bind(input.project_id)
    .bind(ws.id)
    .fetch_optional(&mut *tx)
    .await?;
    let platforms = workflow.ok_or(E::Conflict("Set up the video stages in the project first."))?;
    // An existing public upload never goes through production a second time.
    let mut title = input.title;
    let mut at = input.publish_at;
    if let Some(upload) = &input.youtube {
        let (name, published): (String, DateTime<Utc>) = sqlx::query_as(
            "SELECT u.title,u.published_at FROM youtube_uploads u JOIN youtube_channels c
             ON c.id=u.channel_id
             WHERE c.id=$1 AND c.workspace_id=$2 AND c.user_id=$3 AND u.video_id=$4 AND u.published_at IS NOT NULL",
        )
        .bind(upload.channel_id)
        .bind(ws.id)
        .bind(viewer.id)
        .bind(&upload.youtube_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(E::Bad("Choose a video of a connected channel."))?;
        title = name;
        at = Some(published);
    }
    let changes = Changes {
        title: Some(title.clone()),
        description: Some(input.idea),
        project_id: Some(Some(input.project_id)),
        ..Changes::default()
    };
    let id = if input.youtube.is_some() {
        issues::insert_imported(&mut tx, ws.id, viewer.id, changes).await?
    } else {
        let author = assistants::author(&mut tx, &viewer).await?;
        issues::insert_issue(&mut tx, ws.id, author, changes).await?
    };
    sqlx::query(
        "INSERT INTO videos (issue_id, publish_at, format, imported) VALUES ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(at)
    .bind(input.format.as_deref().map(check_format).transpose()?)
    .bind(input.youtube.is_some())
    .execute(&mut *tx)
    .await?;
    if let Some(upload) = input.youtube {
        add_upload(
            &mut tx,
            id,
            viewer.id,
            upload.channel_id,
            &upload.youtube_id,
            &title,
            at,
        )
        .await?;
        sqlx::query("UPDATE youtube_channels SET attempted_at=NULL WHERE id=$1")
            .bind(upload.channel_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        crate::youtube::enqueue(app.clone(), upload.channel_id);
        return answer(&app, &ws, id).await;
    }
    sqlx::query(
        "INSERT INTO video_posts (issue_id, platform,channel_id)
         SELECT $1,f.platform,d.channel_id FROM unnest($2::text[]) f(platform)
         LEFT JOIN video_channel_defaults d ON f.platform='youtube' AND d.project_id=$3",
    )
    .bind(id)
    .bind(&platforms)
    .bind(input.project_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// Only an actual release closes the task. Until then YouTube owns the schedule.
async fn add_upload(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    channel: Uuid,
    youtube_id: &str,
    title: &str,
    published: Option<DateTime<Utc>>,
) -> R<()> {
    sqlx::query(
        "INSERT INTO video_posts (issue_id,platform,channel_id,youtube_id,title,url,published_at)
         VALUES($1,'youtube',$2,$3,$4,$5,$6)",
    )
    .bind(id)
    .bind(channel)
    .bind(youtube_id)
    .bind(title)
    .bind(format!("https://www.youtube.com/watch?v={youtube_id}"))
    .bind(published)
    .execute(&mut *conn)
    .await
    .map_err(|e| crate::unique(e, "This video is already linked."))?;
    let video = lock(conn, id).await?;
    let stage = if published.is_some() {
        "published"
    } else {
        "publication"
    };
    move_to(conn, id, actor, &video, stage, None).await
}

/// Keep a deleted issue out of the next automatic sync, even after its posts cascade away.
pub(crate) async fn exclude_uploads(conn: &mut PgConnection, ids: &[Uuid]) -> R<()> {
    sqlx::query(
        "INSERT INTO youtube_exclusions(project_id,video_id)
         SELECT i.project_id,b.youtube_id FROM issues i JOIN video_posts b ON b.issue_id=i.id
         WHERE i.id=ANY($1) AND b.youtube_id IS NOT NULL ON CONFLICT DO NOTHING",
    )
    .bind(ids)
    .execute(conn)
    .await?;
    Ok(())
}

#[derive(FromRow)]
pub(crate) struct Upload {
    pub video_id: String,
    pub title: String,
    pub published_at: Option<DateTime<Utc>>,
    pub scheduled_at: Option<DateTime<Utc>>,
}

/// Reuse the post on rescheduling and release, including a post left by a disconnected channel.
pub(crate) async fn sync_upload(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    project: Option<Uuid>,
    channel: Uuid,
    upload: &Upload,
) -> R<()> {
    let at = upload.published_at.or(upload.scheduled_at);
    let mut linked: Option<(Uuid, Uuid, String)> = sqlx::query_as(
        "SELECT b.issue_id,b.id,b.title FROM video_posts b JOIN issues i ON i.id=b.issue_id
         WHERE i.workspace_id=$1 AND b.platform='youtube' AND
         ((b.channel_id=$2 AND b.youtube_id=$3) OR (b.channel_id IS NULL AND b.youtube_id=$3)
          OR (i.project_id=$4 AND b.youtube_id IS NULL AND (b.channel_id IS NULL OR b.channel_id=$2)
              AND b.url=ANY($5)))
         ORDER BY b.youtube_id IS NOT NULL DESC, b.channel_id=$2 DESC NULLS LAST LIMIT 1",
    )
    .bind(workspace)
    .bind(channel)
    .bind(&upload.video_id)
    .bind(project)
    .bind(
        [
            "https://www.youtube.com/watch?v=",
            "https://youtu.be/",
            "https://www.youtube.com/shorts/",
            "https://www.youtube.com/live/",
        ]
        .map(|prefix| format!("{prefix}{}", upload.video_id)),
    )
    .fetch_optional(&mut *conn)
    .await?;
    if linked.is_none()
        && let Some(project) = project
    {
        // A publication can have a translated title different from the issue title.
        let mut candidates: Vec<(Uuid, Uuid, String)> = sqlx::query_as(
            "SELECT b.issue_id,b.id,b.title FROM video_posts b JOIN issues i ON i.id=b.issue_id
             JOIN videos v ON v.issue_id=i.id
             WHERE i.project_id=$1 AND v.stage='publication' AND b.channel_id=$2
               AND b.youtube_id IS NULL AND b.url IS NULL AND b.published_at IS NULL
               AND COALESCE(NULLIF(b.title,''), i.title)=$3 LIMIT 2",
        )
        .bind(project)
        .bind(channel)
        .bind(&upload.title)
        .fetch_all(&mut *conn)
        .await?;
        if candidates.len() == 1 {
            linked = candidates.pop();
        }
    }
    if let Some((id, post, old_title)) = linked {
        let video = lock(conn, id).await?;
        sqlx::query(
            "UPDATE video_posts SET channel_id=$2,youtube_id=$3,title=$4,published_at=$5,
                url=COALESCE(url,$6) WHERE id=$1",
        )
        .bind(post)
        .bind(channel)
        .bind(&upload.video_id)
        .bind(&upload.title)
        .bind(upload.published_at)
        .bind(format!(
            "https://www.youtube.com/watch?v={}",
            upload.video_id
        ))
        .execute(&mut *conn)
        .await?;
        sqlx::query(
            "UPDATE issues SET title=CASE WHEN title=$2 THEN $3 ELSE title END, updated_at=now() WHERE id=$1",
        )
        .bind(id).bind(old_title).bind(&upload.title).execute(&mut *conn).await?;
        sqlx::query(
            "UPDATE videos SET publish_at=$2 WHERE issue_id=$1
             AND NOT EXISTS (SELECT FROM video_posts WHERE issue_id=$1 AND id<>$3)",
        )
        .bind(id)
        .bind(at)
        .bind(post)
        .execute(&mut *conn)
        .await?;
        settle(conn, id, actor, &video).await?;
    } else if let Some(project) = project {
        import_upload(conn, workspace, actor, project, channel, upload).await?;
    }
    Ok(())
}

pub(crate) async fn import_upload(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    project: Uuid,
    channel: Uuid,
    upload: &Upload,
) -> R<()> {
    let at = upload.published_at.or(upload.scheduled_at);
    let changes = Changes {
        title: Some(upload.title.clone()),
        project_id: Some(Some(project)),
        ..Changes::default()
    };
    let id = issues::insert_imported(conn, workspace, actor, changes).await?;
    sqlx::query("INSERT INTO videos (issue_id,publish_at,imported) VALUES ($1,$2,true)")
        .bind(id)
        .bind(at)
        .execute(&mut *conn)
        .await?;
    add_upload(
        conn,
        id,
        actor,
        channel,
        &upload.video_id,
        &upload.title,
        upload.published_at,
    )
    .await
}

/// A video locked for a change, with what its rules need.
#[derive(FromRow)]
struct Locked {
    imported: bool,
    stage: String,
    brief: String,
    assignee_id: Option<Uuid>,
    /// The stages the project has.
    enabled: Vec<String>,
    accepted_version_id: Option<Uuid>,
    /// What it is translated into.
    languages: Vec<String>,
}

async fn lock(conn: &mut PgConnection, id: Uuid) -> R<Locked> {
    sqlx::query_as(
        "SELECT v.imported, v.stage, v.brief, v.accepted_version_id, v.languages, s.assignee_id,
                ARRAY(SELECT e.stage FROM video_stages e WHERE e.project_id = i.project_id AND e.enabled) AS enabled
         FROM videos v JOIN issues i ON i.id = v.issue_id
         LEFT JOIN video_stages s ON s.project_id = i.project_id AND s.stage = v.stage AND NOT v.imported
         WHERE v.issue_id = $1 FOR UPDATE OF v",
    )
    .bind(id)
    .fetch_optional(conn)
    .await?
    .ok_or(E::NotFound(MISSING))
}

impl Locked {
    fn workflow(&self) -> R<()> {
        if self.imported {
            return Err(E::Conflict(
                "A YouTube video counts only in the statistics.",
            ));
        }
        Ok(())
    }

    /// An agent works on a video only while the stage is its own; people are not held to that.
    fn worker(&self, ws: &Ws, viewer: &Viewer) -> R<()> {
        if ws.role == Role::App && self.assignee_id != Some(viewer.id) {
            return Err(E::Conflict(
                "Another assignee does this stage of the video.",
            ));
        }
        Ok(())
    }

    /// Only people can bypass the evaluator and take the cut to the human review.
    fn judge(&self, ws: &Ws, viewer: &Viewer) -> R<()> {
        if self.stage == "brief_review" {
            self.worker(ws, viewer)
        } else {
            ws.human()
        }
    }

    fn has(&self, stage: &str) -> bool {
        self.enabled.iter().any(|enabled| enabled == stage)
    }

    /// The next stage the project has. A video may stand at one that was switched off since: it goes on from there.
    /// To be translated it goes only when its owner sends it.
    fn next(&self) -> &'static str {
        // An evaluation in progress never substitutes for human approval.
        if self.stage == "video_check" {
            return "review";
        }
        let passed = WORK
            .iter()
            .position(|(stage, _)| *stage == self.stage)
            .map_or(0, |at| at + 1);
        WORK[passed..]
            .iter()
            .map(|(stage, _)| *stage)
            .find(|stage| *stage != "localization" && self.has(stage))
            .unwrap_or("published")
    }
}

pub(crate) async fn touch(conn: &mut PgConnection, id: Uuid) -> R<()> {
    sqlx::query("UPDATE issues SET updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(conn)
        .await?;
    Ok(())
}

/// Moves the video on: a moved one waits for no answer, and only an accepted one keeps its accepted version.
async fn move_to(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    video: &Locked,
    stage: &str,
    accepted: Option<Uuid>,
) -> R<()> {
    sqlx::query(
        "UPDATE videos SET stage = $2, stage_at = now(),
                accepted_version_id = CASE WHEN $2 IN ('localization', 'publication', 'published')
                                           THEN COALESCE($3, accepted_version_id) END,
                publish_at = CASE WHEN $2 = 'published' THEN COALESCE(publish_at, now()) ELSE publish_at END
         WHERE issue_id = $1",
    )
    .bind(id)
    .bind(stage)
    .bind(accepted)
    .execute(&mut *conn)
    .await?;
    let done = stage == "published";
    follow(conn, id, actor, (&video.stage, stage), done).await
}

/// What an issue with stages does when one gives way to another: its status follows by type, it waits for no answer,
/// and its history gets the change.
pub(crate) async fn follow(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    stages: (&str, &str),
    done: bool,
) -> R<()> {
    let types: &[&str] = if done {
        &["completed"]
    } else {
        &["started", "unstarted"] // a workspace may have no started status
    };
    follow_to(conn, id, actor, stages, types).await
}

/// `follow` with the types of the status to go to, the best first.
pub(crate) async fn follow_to(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    (from, to): (&str, &str),
    types: &[&str],
) -> R<()> {
    let (status, kind): (Uuid, String) = sqlx::query_as(
        "SELECT id, type FROM statuses
         WHERE workspace_id = (SELECT workspace_id FROM issues WHERE id = $1) AND type = ANY($2) AND agent_id IS NULL
         ORDER BY array_position($2::text[], type), position LIMIT 1",
    )
    .bind(id)
    .bind(types)
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query(&format!(
        "UPDATE issues SET status_id = $2, {}, updated_at = now() WHERE id = $1",
        stamps("$3")
    ))
    .bind(id)
    .bind(status)
    .bind(&kind)
    .execute(&mut *conn)
    .await?;
    sqlx::query("UPDATE issues SET question_id = NULL WHERE id = $1")
        .bind(id)
        .execute(&mut *conn)
        .await?;
    record(
        conn,
        id,
        actor,
        "stage",
        Some(from.to_owned()),
        Some(to.to_owned()),
    )
    .await
}

#[derive(Deserialize)]
pub struct PostInput {
    id: Option<Uuid>,
    platform: String,
    title: Option<String>,
    text: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchInput {
    format: Option<String>,
    title: Option<String>,
    idea: Option<String>,
    brief: Option<String>,
    #[serde(default, deserialize_with = "present")]
    publish_at: Option<Option<DateTime<Utc>>>,
    platforms: Option<Vec<String>>,
    add_channel_id: Option<Uuid>,
    /// Which translation the added channel is for.
    channel_language: Option<String>,
    remove_post_id: Option<Uuid>,
    #[serde(default)]
    posts: Vec<PostInput>,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<PatchInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = video_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    if input.platforms.is_some()
        || input.add_channel_id.is_some()
        || input.remove_post_id.is_some()
        || !input.posts.is_empty()
        || input.brief.is_some()
        || input.idea.is_some()
    {
        video.workflow()?;
    }
    if ws.role == Role::App {
        video.worker(&ws, &viewer)?;
        let allowed = input.title.is_none()
            && input.format.is_none()
            && input.idea.is_none()
            && input.publish_at.is_none()
            && input.platforms.is_none()
            && input.add_channel_id.is_none()
            && input.remove_post_id.is_none()
            && (input.brief.is_none() || video.stage == "brief")
            && (input.posts.is_empty() || video.stage == "localization");
        if !allowed {
            return Err(E::Conflict(
                "An agent cannot change these fields of the video at this stage.",
            ));
        }
    }
    if let Some(format) = input.format {
        sqlx::query("UPDATE videos SET format=$2 WHERE issue_id=$1")
            .bind(id)
            .bind(check_format(&format)?)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(title) = input.title {
        sqlx::query("UPDATE issues SET title = $2 WHERE id = $1")
            .bind(id)
            .bind(issues::clean_title(&title)?)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(idea) = input.idea {
        sqlx::query("UPDATE issues SET description = $2 WHERE id = $1")
            .bind(id)
            .bind(issues::clean_description(idea)?)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(brief) = input.brief {
        sqlx::query("UPDATE videos SET brief = $2 WHERE issue_id = $1")
            .bind(id)
            .bind(issues::clean_description(brief)?)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(publish_at) = input.publish_at {
        if sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS(SELECT FROM video_posts b
            JOIN youtube_uploads u ON u.channel_id=b.channel_id AND u.video_id=b.youtube_id
            WHERE b.issue_id=$1 AND u.scheduled_at IS NOT NULL)",
        )
        .bind(id)
        .fetch_one(&mut *tx)
        .await?
        {
            return Err(E::Conflict("Change the publication date on YouTube."));
        }
        sqlx::query("UPDATE videos SET publish_at = $2 WHERE issue_id = $1")
            .bind(id)
            .bind(publish_at)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(platforms) = input.platforms {
        let platforms = clean_platforms(&platforms)?;
        let published: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT FROM video_posts b LEFT JOIN youtube_uploads u
             ON u.channel_id=b.channel_id AND u.video_id=b.youtube_id
             WHERE b.issue_id=$1 AND b.platform<>ALL($2)
             AND (b.published_at IS NOT NULL OR u.scheduled_at IS NOT NULL))",
        )
        .bind(id)
        .bind(&platforms)
        .fetch_one(&mut *tx)
        .await?;
        if published {
            return Err(E::Conflict(
                "A platform with a published or synced video cannot be removed.",
            ));
        }
        sqlx::query("DELETE FROM video_posts WHERE issue_id = $1 AND platform <> ALL($2)")
            .bind(id)
            .bind(&platforms)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "INSERT INTO video_posts (issue_id, platform, language) SELECT $1,p,l
             FROM unnest($2::text[]) AS p, unnest(array_prepend(NULL, $3::text[])) AS l
             WHERE NOT EXISTS(SELECT FROM video_posts WHERE issue_id=$1 AND platform=p)",
        )
        .bind(id)
        .bind(&platforms)
        .bind(&video.languages)
        .execute(&mut *tx)
        .await?;
        settle(&mut tx, id, viewer.id, &video).await?;
    }
    if let Some(channel) = input.add_channel_id {
        let exists: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT FROM youtube_channels WHERE workspace_id=$1 AND id=$2)",
        )
        .bind(ws.id)
        .bind(channel)
        .fetch_one(&mut *tx)
        .await?;
        if !exists {
            return Err(E::Bad("Choose a channel of this workspace."));
        }
        let language = input.channel_language;
        if language
            .as_ref()
            .is_some_and(|l| !video.languages.contains(l))
        {
            return Err(E::Bad("The video is not translated into this language."));
        }
        let added = sqlx::query(
            "UPDATE video_posts SET channel_id=$2,youtube_id=NULL WHERE id=(
             SELECT id FROM video_posts WHERE issue_id=$1 AND platform='youtube'
             AND channel_id IS NULL AND published_at IS NULL AND language IS NOT DISTINCT FROM $3
             ORDER BY id LIMIT 1)",
        )
        .bind(id)
        .bind(channel)
        .bind(&language)
        .execute(&mut *tx)
        .await
        .map_err(|e| crate::unique(e, "The channel is already chosen."))?;
        if added.rows_affected() == 0 {
            sqlx::query(
                "INSERT INTO video_posts(issue_id,platform,channel_id,language) VALUES($1,'youtube',
                 $2,$3)",
            )
            .bind(id)
            .bind(channel)
            .bind(&language)
            .execute(&mut *tx)
            .await
            .map_err(|e| crate::unique(e, "The channel is already chosen."))?;
        }
        settle(&mut tx, id, viewer.id, &video).await?;
    }
    if let Some(post) = input.remove_post_id {
        let removed = sqlx::query(
            "DELETE FROM video_posts b WHERE issue_id=$1 AND id=$2 AND platform='youtube'
             AND published_at IS NULL AND NOT EXISTS(SELECT FROM youtube_uploads u
             WHERE u.channel_id=b.channel_id AND u.video_id=b.youtube_id AND u.scheduled_at IS NOT NULL)
             AND EXISTS(SELECT FROM video_posts o WHERE o.issue_id=$1
             AND o.platform='youtube' AND o.id<>$2 AND o.language IS NOT DISTINCT FROM b.language)",
        )
        .bind(id)
        .bind(post)
        .execute(&mut *tx)
        .await?;
        if removed.rows_affected() == 0 {
            sqlx::query(
                "UPDATE video_posts b SET channel_id=NULL,youtube_id=NULL,url=NULL WHERE issue_id=$1
                 AND id=$2 AND platform='youtube' AND published_at IS NULL
                 AND NOT EXISTS(SELECT FROM youtube_uploads u WHERE u.channel_id=b.channel_id
                     AND u.video_id=b.youtube_id AND u.scheduled_at IS NOT NULL) RETURNING id",
            )
            .bind(id)
            .bind(post)
            .fetch_one(&mut *tx)
            .await?;
        }
        settle(&mut tx, id, viewer.id, &video).await?;
    }
    for post in input.posts {
        if post.title.as_ref().is_some_and(|t| t.chars().count() > 100) {
            return Err(E::Bad("A platform title takes up to 100 characters."));
        }
        if post.text.as_ref().is_some_and(|t| t.chars().count() > 5000) {
            return Err(E::Bad(
                "A platform description takes up to 5,000 characters.",
            ));
        }
        let done = sqlx::query(
            "UPDATE video_posts SET title = COALESCE($3, title), body = COALESCE($4, body)
             WHERE issue_id = $1 AND platform = $2 AND ($5::uuid IS NULL OR id=$5)",
        )
        .bind(id)
        .bind(&post.platform)
        .bind(post.title.as_deref().map(str::trim))
        .bind(post.text.as_deref().map(str::trim))
        .bind(post.id)
        .execute(&mut *tx)
        .await?;
        if done.rows_affected() > 1 {
            return Err(E::Conflict("Choose the publication by its id."));
        }
        if done.rows_affected() == 0 {
            return Err(E::Bad("The video is not published on this platform."));
        }
    }
    touch(&mut tx, id).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Stages ---------- */

/// The newest uploaded version of the video itself.
async fn latest(conn: &mut PgConnection, id: Uuid) -> R<Option<Uuid>> {
    let row: Option<(Uuid,)> = sqlx::query_as(
        "SELECT id FROM video_versions WHERE issue_id = $1 AND number IS NOT NULL AND language IS NULL
         ORDER BY number DESC LIMIT 1",
    )
    .bind(id)
    .fetch_optional(conn)
    .await?;
    Ok(row.map(|(id,)| id))
}

/// The work of the stage is done: the video goes to the next one the project has.
pub async fn submit(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = video_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    video.worker(&ws, &viewer)?;
    let mut version = None;
    match video.stage.as_str() {
        "idea" => {}
        "brief" => {
            if video.brief.trim().is_empty() {
                return Err(E::Conflict("Write the brief first."));
            }
        }
        "production" => {
            version = latest(&mut tx, id).await?;
            if version.is_none() {
                return Err(E::Conflict("Upload the video first."));
            }
        }
        // A person may go on to the publication with what there is.
        "localization" if ws.role == Role::App => {
            let (untranslated, empty): (bool, bool) = sqlx::query_as(
                "SELECT EXISTS (SELECT 1 FROM unnest($2::text[]) l WHERE NOT EXISTS (
                            SELECT 1 FROM video_versions x WHERE x.issue_id = $1 AND x.language = l AND x.number >
                                (SELECT number FROM video_versions WHERE id = $3))),
                        EXISTS (SELECT 1 FROM video_posts WHERE issue_id = $1 AND published_at IS NULL
                                AND (body = '' OR (platform = 'youtube' AND title = '')))",
            )
            .bind(id)
            .bind(&video.languages)
            .bind(video.accepted_version_id)
            .fetch_one(&mut *tx)
            .await?;
            if untranslated {
                return Err(E::Conflict(
                    "Upload the video in each of the chosen languages.",
                ));
            }
            if empty {
                return Err(E::Conflict(
                    "Fill in the texts of all publications: a description and, for YouTube, a title too.",
                ));
            }
        }
        "localization" => {}
        _ => return Err(E::Conflict("There is nothing to submit at this stage.")),
    }
    // Without a check of the video its newest version is the one to publish.
    move_to(&mut tx, id, viewer.id, &video, video.next(), version).await?;
    if video.stage == "localization" {
        // It may have been out everywhere already.
        let video = lock(&mut tx, id).await?;
        settle(&mut tx, id, viewer.id, &video).await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptInput {
    version_id: Option<Uuid>,
}

/// The brief is accepted, or the version a person has watched.
pub async fn accept(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<AcceptInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = video_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    video.workflow()?;
    video.judge(&ws, &viewer)?;
    let version = match video.stage.as_str() {
        "brief_review" => None,
        "video_check" | "review" => {
            let version = latest(&mut tx, id).await?;
            if version.is_none() || version != input.version_id {
                return Err(E::Conflict(
                    "There is a new version of the video. Watch it before you accept.",
                ));
            }
            version
        }
        _ => return Err(E::Conflict("There is nothing to accept at this stage.")),
    };
    move_to(&mut tx, id, viewer.id, &video, video.next(), version).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
pub struct ReturnInput {
    comment: String,
}

/// Count the two checks separately, since the last human response.
async fn returns_spent(conn: &mut PgConnection, id: Uuid, stage: &str) -> R<bool> {
    let (returns,): (i64,) = sqlx::query_as(
        "SELECT count(*) FROM activity a JOIN users u ON u.id = a.actor_id
         WHERE a.issue_id = $1 AND u.kind = 'app' AND a.kind = 'stage'
           AND a.from_value = $2 AND a.to_value IN ('brief', 'production')
           AND a.created_at > (SELECT max(said.at) FROM (
                 SELECT h.created_at AS at, h.actor_id AS by FROM activity h WHERE h.issue_id = $1
                 UNION ALL SELECT c.created_at, c.author_id FROM comments c WHERE c.issue_id = $1) said
               JOIN users p ON p.id = said.by AND p.kind = 'human')",
    )
    .bind(id)
    .bind(stage)
    .fetch_one(conn)
    .await?;
    Ok(returns >= AGENT_RETURNS)
}

pub(crate) async fn evaluate(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    report: &crate::evaluations::Report,
    stage: &str,
) -> R<()> {
    let video = lock(conn, id).await?;
    if video.stage != stage || video.assignee_id != Some(actor) {
        return Err(E::Conflict(
            "The stage or the evaluator has already changed.",
        ));
    }
    let movie = stage == "video_check";
    if !report.passed && returns_spent(conn, id, stage).await? {
        return report
            .post(
                conn,
                id,
                actor,
                Some(if movie {
                    "The video has already been sent back three times. Watch the version and decide whether it needs more changes."
                } else {
                    "The brief has already been sent back three times. Accept it or say what else to change."
                }),
            )
            .await;
    }
    report.post(conn, id, actor, None).await?;
    let next = if report.passed {
        video.next()
    } else if movie {
        "production"
    } else {
        "brief"
    };
    move_to(conn, id, actor, &video, next, None).await
}

/// The brief or the video goes back with what to change.
pub async fn send_back(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<ReturnInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = video_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    video.workflow()?;
    video.judge(&ws, &viewer)?;
    let next = match video.stage.as_str() {
        "brief_review" => {
            if ws.role == Role::App && returns_spent(&mut tx, id, &video.stage).await? {
                return Err(E::Conflict(
                    "The brief has already been sent back three times without a person. Ask a person a question.",
                ));
            }
            "brief"
        }
        "video_check" | "review" => "production",
        "publication" => {
            let (published,): (bool,) = sqlx::query_as(
                "SELECT EXISTS (SELECT 1 FROM video_posts WHERE issue_id = $1 AND published_at IS NOT NULL)",
            )
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
            if published {
                return Err(E::Conflict(
                    "The video is already published on one of the platforms, so it cannot be sent back.",
                ));
            }
            ["production", "brief"]
                .into_iter()
                .find(|stage| video.has(stage))
                .ok_or(E::Conflict(
                    "The project has no stage to send the video back to.",
                ))?
        }
        _ => return Err(E::Conflict("There is nothing to send back at this stage.")),
    };
    // Of the same moment as the new stage: the tray app knows by that the run of the stage answers this comment.
    comments::insert(&mut tx, id, viewer.id, &input.comment, None, Ask::Nothing).await?;
    move_to(&mut tx, id, viewer.id, &video, next, None).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
pub struct LocalizeInput {
    /// What the video is made in.
    language: String,
    #[serde(default)]
    languages: Vec<String>,
    /// The publications there are that get a translation: those on a channel in its language.
    #[serde(default)]
    posts: HashMap<Uuid, String>,
    #[serde(default)]
    comment: String,
}

/// The owner sends an accepted video to be translated into the languages of their choice and to get its texts. Each
/// language has a publication of its own on every platform. It can be done again: for more languages or with remarks.
pub async fn localize(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<LocalizeInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = video_id(&app, &ws, &identifier).await?;
    let LocalizeInput {
        language,
        mut languages,
        posts,
        comment,
    } = input;
    languages.sort();
    languages.dedup();
    let known = |code: &String| code.len() == 2 && code.bytes().all(|b| b.is_ascii_lowercase());
    if !known(&language) || !languages.iter().all(known) {
        return Err(E::Bad("Unknown language."));
    }
    if languages.contains(&language) {
        return Err(E::Bad("The video is already in this language."));
    }
    if posts.values().any(|l| !languages.contains(l)) {
        return Err(E::Bad("The video is not translated into this language."));
    }
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    video.workflow()?;
    if !["publication", "published"].contains(&video.stage.as_str()) {
        return Err(E::Conflict("Accept the video first."));
    }
    if !video.has("localization") {
        return Err(E::Conflict(
            "The Translations and texts stage is off in the project.",
        ));
    }
    if !languages.is_empty() && video.accepted_version_id.is_none() {
        return Err(E::Conflict(
            "There is nothing to translate: the video has no accepted version.",
        ));
    }
    sqlx::query("UPDATE videos SET language = $2, languages = $3 WHERE issue_id = $1")
        .bind(id)
        .bind(&language)
        .bind(&languages)
        .execute(&mut *tx)
        .await?;
    // What is out stays as it is. A channel stays with the video, which is then published there untranslated.
    sqlx::query(
        "DELETE FROM video_posts WHERE issue_id = $1 AND language IS NOT NULL AND language <> ALL($2)
           AND channel_id IS NULL AND published_at IS NULL",
    )
    .bind(id)
    .bind(&languages)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE video_posts SET language = NULL WHERE issue_id = $1 AND language <> ALL($2)
           AND published_at IS NULL",
    )
    .bind(id)
    .bind(&languages)
    .execute(&mut *tx)
    .await?;
    for (post, language) in posts {
        sqlx::query(
            "UPDATE video_posts SET language = $3 WHERE issue_id = $1 AND id = $2 AND published_at IS NULL",
        )
        .bind(id)
        .bind(post)
        .bind(language)
        .execute(&mut *tx)
        .await?;
    }
    // The video itself is published too, even if a channel it had has gone to a translation.
    sqlx::query(
        "INSERT INTO video_posts (issue_id, platform, language)
         SELECT $1, p.platform, l
         FROM (SELECT DISTINCT platform FROM video_posts WHERE issue_id = $1) p,
              unnest(array_prepend(NULL, $2::text[])) l
         WHERE NOT EXISTS (SELECT 1 FROM video_posts b WHERE b.issue_id = $1 AND b.platform = p.platform
                             AND b.language IS NOT DISTINCT FROM l)",
    )
    .bind(id)
    .bind(&languages)
    .execute(&mut *tx)
    .await?;
    // Of the same moment as the new stage, like the remarks a video is sent back with.
    if !comment.trim().is_empty() {
        comments::insert(&mut tx, id, viewer.id, &comment, None, Ask::Nothing).await?;
    }
    move_to(&mut tx, id, viewer.id, &video, "localization", None).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Versions ---------- */

/// The extension and the type of a file browsers play.
fn file_type(name: &str) -> Option<(&'static str, &'static str)> {
    let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();
    [
        ("mp4", "video/mp4"),
        ("mov", "video/quicktime"),
        ("webm", "video/webm"),
    ]
    .into_iter()
    .find(|(known, _)| *known == extension)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionInput {
    file_name: String,
    size: i64,
    /// Of a translation.
    language: Option<String>,
}

impl Locked {
    /// Versions of the video come while it is made and checked, translations of the accepted one after that.
    fn takes(&self, language: Option<&String>, making: &[&str]) -> R<()> {
        let open = match language {
            None => making.contains(&self.stage.as_str()),
            Some(language) => {
                self.stage == "localization"
                    && self.accepted_version_id.is_some()
                    && self.languages.contains(language)
            }
        };
        if open {
            Ok(())
        } else if self.stage == "localization" {
            Err(E::Conflict(
                "Give a translation language from those chosen for the video.",
            ))
        } else {
            Err(E::Conflict("This stage does not take versions."))
        }
    }
}

/// Opens an upload: the file goes straight to the storage in parts, then `version_complete` makes it a version.
pub async fn version_create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<VersionInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = video_id(&app, &ws, &identifier).await?;
    let s3 = app.storage()?;
    let name = text(
        &input.file_name,
        255,
        "A file name takes 1 to 255 characters.",
    )?;
    let (extension, content_type) =
        file_type(&name).ok_or(E::Bad("Upload a video in MP4, MOV or WebM."))?;
    if !(1..=MAX_SIZE).contains(&input.size) {
        return Err(E::Bad("A video can be up to 2 GB."));
    }
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    video.worker(&ws, &viewer)?;
    let open: &[&str] = match ws.role {
        Role::App => &["production"],
        _ => &["production", "review"],
    };
    video.takes(input.language.as_ref(), open)?;
    let version = Uuid::new_v4();
    let key = format!("videos/{}/{version}.{extension}", ws.id);
    billing::allow_file(&mut tx, ws.id, input.size).await?;
    let upload = storage::start(s3, &key, content_type).await?;
    // Uploads given up long ago: the storage has dropped their parts.
    sqlx::query(
        "DELETE FROM video_versions WHERE issue_id = $1 AND number IS NULL
           AND created_at < now() - interval '2 days'",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO video_versions (id, issue_id, author_id, file_name, file_key, content_type, size, upload_id, language)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    )
    .bind(version)
    .bind(id)
    .bind(viewer.id)
    .bind(&name)
    .bind(&key)
    .bind(content_type)
    .bind(input.size)
    .bind(&upload)
    .bind(&input.language)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"upload": {
        "id": version,
        "partSize": storage::PART_SIZE,
        "parts": storage::part_links(s3, &key, &upload, input.size).await?,
    }})))
}

/// Puts the uploaded parts together and gives the version its number.
pub async fn version_complete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier, version)): P<(String, String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = video_id(&app, &ws, &identifier).await?;
    let s3 = app.storage()?;
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    video.worker(&ws, &viewer)?;
    let row: Option<(String, i64, String, Option<String>)> = sqlx::query_as(
        "SELECT file_key, size, upload_id, language FROM video_versions
         WHERE id = $1 AND issue_id = $2 AND author_id = $3 AND upload_id IS NOT NULL",
    )
    .bind(version)
    .bind(id)
    .bind(viewer.id)
    .fetch_optional(&mut *tx)
    .await?;
    let (key, size, upload, language) = row.ok_or(E::NotFound("Upload not found."))?;
    video.takes(language.as_ref(), &["production", "review"])?;
    if !storage::finish(s3, &key, &upload, size).await? {
        return Err(E::Conflict("The video is not fully uploaded."));
    }
    let (number,): (i32,) = sqlx::query_as(
        "UPDATE video_versions SET upload_id = NULL, created_at = now(),
                number = (SELECT COALESCE(max(number), 0) + 1 FROM video_versions WHERE issue_id = $2)
         WHERE id = $1 RETURNING number",
    )
    .bind(version)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    touch(&mut tx, id).await?;
    record(
        &mut tx,
        id,
        viewer.id,
        "version",
        None,
        Some(number.to_string()),
    )
    .await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Publication ---------- */

/// The video is published once it is out on every platform, and back in publication when it is not any more. Where
/// nobody answers for the publication, it is done without that.
async fn settle(conn: &mut PgConnection, id: Uuid, actor: Uuid, video: &Locked) -> R<()> {
    let (everywhere,): (bool,) = sqlx::query_as(
        "SELECT COALESCE(bool_and(published_at IS NOT NULL), false) FROM video_posts WHERE issue_id = $1",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    match (video.stage.as_str(), everywhere) {
        ("publication", true) => move_to(conn, id, actor, video, "published", None).await,
        ("published", false) if video.imported || video.has("publication") => {
            move_to(conn, id, actor, video, "publication", None).await
        }
        _ => Ok(()),
    }
}

async fn mark(
    app: &App,
    viewer: &Viewer,
    (slug, identifier, platform): (String, String, String),
    published: Option<PublishedInput>,
) -> R<Json<Value>> {
    let ws = access(app, viewer, &slug).await?;
    ws.human()?;
    let id = video_id(app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let video = lock(&mut tx, id).await?;
    video.workflow()?;
    if !["publication", "published"].contains(&video.stage.as_str()) {
        return Err(E::Conflict("Accept the video first."));
    }
    let posts: Vec<(Uuid, String, Option<Uuid>)> = sqlx::query_as(
        "SELECT id,platform,channel_id FROM video_posts WHERE issue_id=$1
         AND (platform=$2 OR id::text=$2)",
    )
    .bind(id)
    .bind(&platform)
    .fetch_all(&mut *tx)
    .await?;
    let [(post, kind, current)] = posts.as_slice() else {
        return Err(if posts.is_empty() {
            E::NotFound("Publication not found.")
        } else {
            E::Conflict("Choose the publication by its id.")
        });
    };
    if sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT FROM video_posts b JOIN youtube_channels c ON c.id=b.channel_id
         JOIN youtube_uploads u ON u.channel_id=c.id AND u.video_id=b.youtube_id
         WHERE b.id=$1 AND c.project_id IS NOT NULL)",
    )
    .bind(post)
    .fetch_one(&mut *tx)
    .await?
    {
        return Err(E::Conflict(
            "Domovoi gets the publication date from YouTube.",
        ));
    }
    let mut channel = *current;
    let mut url = None;
    let mut actual = None;
    let mut upload = None;
    if let Some(input) = &published {
        url = clean_url(input.url.clone())?;
        if let Some(youtube_id) = &input.youtube_id {
            let selected = input
                .channel_id
                .or(channel)
                .ok_or(E::Bad("Choose a channel."))?;
            if kind != "youtube" || current.is_some_and(|c| c != selected) {
                return Err(E::Bad("The channel does not match the publication."));
            }
            actual = sqlx::query_scalar::<_, DateTime<Utc>>(
                "SELECT u.published_at FROM youtube_uploads u JOIN youtube_channels c
                 ON c.id=u.channel_id
                 WHERE c.id=$1 AND c.workspace_id=$2 AND c.user_id=$3 AND u.video_id=$4 AND u.published_at IS NOT NULL",
            )
            .bind(selected)
            .bind(ws.id)
            .bind(viewer.id)
            .bind(youtube_id)
            .fetch_optional(&mut *tx)
            .await?;
            if actual.is_none() {
                return Err(E::Bad("Choose a video of a connected channel."));
            }
            channel = Some(selected);
            upload = Some(youtube_id.clone());
            url = Some(format!("https://www.youtube.com/watch?v={youtube_id}"));
        }
    }
    sqlx::query(
        "UPDATE video_posts SET url=$2,channel_id=$3,youtube_id=$4,
         published_at=CASE WHEN $5 THEN COALESCE($6,published_at,now()) END WHERE id=$1",
    )
    .bind(post)
    .bind(url)
    .bind(channel)
    .bind(&upload)
    .bind(published.is_some())
    .bind(actual)
    .execute(&mut *tx)
    .await
    .map_err(|e| {
        crate::unique(
            e,
            "The channel or the video is already linked to a publication.",
        )
    })?;
    if upload.is_some() {
        sqlx::query("UPDATE youtube_channels SET attempted_at=NULL WHERE id=$1")
            .bind(channel)
            .execute(&mut *tx)
            .await?;
    }
    settle(&mut tx, id, viewer.id, &video).await?;
    touch(&mut tx, id).await?;
    tx.commit().await?;
    if let Some(channel) = channel
        && upload.is_some()
    {
        crate::youtube::enqueue(app.clone(), channel);
    }
    answer(app, &ws, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishedInput {
    youtube_id: Option<String>,
    channel_id: Option<Uuid>,
    url: Option<String>,
}

/// The link of a post, if there is one, has to be a web address: pages show it as a link.
pub fn clean_url(url: Option<String>) -> R<Option<String>> {
    let Some(url) = url.map(|u| u.trim().to_owned()).filter(|u| !u.is_empty()) else {
        return Ok(None);
    };
    let valid = url.chars().count() <= 1000
        && reqwest::Url::parse(&url).is_ok_and(|u| u.scheme() == "https" && u.has_host());
    if valid {
        Ok(Some(url))
    } else {
        Err(E::Bad("The post link must start with https://."))
    }
}

pub async fn post_published(
    viewer: Viewer,
    State(app): State<App>,
    P(path): P<(String, String, String)>,
    J(input): J<PublishedInput>,
) -> R<Json<Value>> {
    mark(&app, &viewer, path, Some(input)).await
}

pub async fn post_unpublished(
    viewer: Viewer,
    State(app): State<App>,
    P(path): P<(String, String, String)>,
) -> R<Json<Value>> {
    mark(&app, &viewer, path, None).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn platforms_are_known_single_and_in_the_common_order() {
        let clean = |list: &[&str]| {
            clean_platforms(&list.iter().map(|p| p.to_string()).collect::<Vec<_>>()).ok()
        };
        assert_eq!(
            clean(&["instagram", "youtube", "instagram"]),
            Some(vec!["youtube".to_owned(), "instagram".to_owned()])
        );
        assert_eq!(clean(&[]), None);
        assert_eq!(clean(&["youtube", "vimeo"]), None);
    }

    #[test]
    fn only_files_that_browsers_play_are_taken() {
        assert_eq!(file_type("Short v2.MP4"), Some(("mp4", "video/mp4")));
        assert_eq!(file_type("a.mov"), Some(("mov", "video/quicktime")));
        for name in ["mp4", "notes.txt", "a.mp4.html", ""] {
            assert_eq!(file_type(name), None, "{name}");
        }
    }

    #[test]
    fn links_of_posts_are_web_addresses() {
        let clean = |url: &str| clean_url(Some(url.to_owned()));
        assert_eq!(
            clean(" https://youtu.be/x ").ok().flatten().as_deref(),
            Some("https://youtu.be/x")
        );
        assert!(clean("").is_ok_and(|url| url.is_none()));
        for url in ["javascript:alert(1)", "http://youtu.be/x", "youtu.be/x"] {
            assert!(clean(url).is_err(), "{url}");
        }
    }
}
