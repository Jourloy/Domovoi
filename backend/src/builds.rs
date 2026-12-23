//! A person approves the optional market analysis and pictures. Agents then work in the same folder,
//! one at a time. A revision identifies even two consecutive turns of the same agent.
use crate::{
    App, E, J, P, Q, R, analyses, attachments,
    auth::{Role, Viewer, Ws, access},
    issues::{self, Changes, choice},
    models, text,
    videos::follow,
};
use axum::{Json, extract::State, http::StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

const MISSING: &str = "Project build not found.";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Setup {
    scope: Option<String>,
    analysis_id: Option<Uuid>,
    analyst_id: Option<Uuid>,
    artist_id: Option<Uuid>,
    /// The author's own files in place of an artist: drafts, like the ones the description names.
    #[serde(default)]
    reference_ids: Vec<Uuid>,
    builder_id: Uuid,
    reviewer_id: Option<Uuid>,
    #[serde(default)]
    workers: Vec<Uuid>,
    max_workers: Option<i32>,
    model_artist_id: Option<Uuid>,
    modeler_id: Option<Uuid>,
    #[serde(default)]
    allow_models: bool,
}

fn creation(workers: &[Uuid]) -> &'static str {
    if workers.is_empty() {
        "building"
    } else {
        "planning"
    }
}

pub(crate) async fn start(
    conn: &mut PgConnection,
    ws: &Ws,
    actor: Uuid,
    project: Uuid,
    name: &str,
    description: &str,
    mut setup: Setup,
) -> R<()> {
    if let Some(analysis) = setup.analysis_id {
        sqlx::query(
            "SELECT 1 FROM idea_analyses WHERE workspace_id = $1 AND id = $2
             AND stage = 'done' AND brief->>'mode' IS NULL FOR KEY SHARE",
        )
        .bind(ws.id)
        .bind(analysis)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(E::Bad("Choose a finished idea report of this workspace."))?;
        setup.analyst_id = None;
    }
    let scope = setup
        .scope
        .as_deref()
        .map(|value| text(value, 2000, "Describe the scope, up to 2,000 characters."))
        .transpose()?;
    if setup.workers.len() > 6 {
        return Err(E::Bad("Choose up to six workers."));
    }
    let max_workers = setup.max_workers.unwrap_or(setup.workers.len() as i32);
    if !(0..=6).contains(&max_workers) || (max_workers == 0) != setup.workers.is_empty() {
        return Err(E::Bad("A team needs one to six subagents."));
    }
    if setup.artist_id.is_some() && !setup.reference_ids.is_empty() {
        return Err(E::Bad("Choose an artist or attach your own references."));
    }
    let (model_artist, modeler) = if setup.allow_models {
        let artist = setup
            .model_artist_id
            .or(setup.artist_id)
            .ok_or(E::Bad("Choose an artist for the 3D models."))?;
        (Some(artist), setup.modeler_id)
    } else {
        (None, None)
    };
    for artist in [setup.artist_id, model_artist].into_iter().flatten() {
        if !models::draws(&models::agent_name(conn, ws.id, artist).await?) {
            return Err(E::Bad("Choose Codex or Antigravity for the references."));
        }
    }
    for agent in [setup.builder_id]
        .into_iter()
        .chain(setup.analyst_id)
        .chain(modeler)
        .chain(setup.reviewer_id)
        .chain(setup.workers.iter().copied())
    {
        models::agent_name(conn, ws.id, agent).await?;
    }
    let set_up: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM automation WHERE workspace_id = $1)")
            .bind(ws.id)
            .fetch_one(&mut *conn)
            .await?;
    if !set_up {
        return Err(E::Conflict(
            "Connect the Domovoi app and set up the agents first.",
        ));
    }
    let issue = issues::insert_issue(
        conn,
        ws.id,
        actor,
        Changes {
            title: Some(format!("Create project “{name}”")),
            description: Some(description.to_owned()),
            project_id: Some(Some(project)),
            ..Changes::default()
        },
    )
    .await?;
    let (stage, assignee) = if let Some(analyst) = setup.analyst_id {
        ("analysis", analyst)
    } else if let Some(artist) = setup.artist_id {
        ("references", artist)
    } else {
        (creation(&setup.workers), setup.builder_id)
    };
    sqlx::query("INSERT INTO project_builds (issue_id, project_id, stage, assignee_id, analyst_id, artist_id,
                 builder_id, reviewer_id, workers, max_workers, allow_models, model_artist_id, modeler_id, scope, analysis_id)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)")
        .bind(issue).bind(project).bind(stage).bind(assignee).bind(setup.analyst_id).bind(setup.artist_id)
        .bind(setup.builder_id).bind(setup.reviewer_id).bind(&setup.workers).bind(max_workers)
        .bind(setup.allow_models).bind(model_artist).bind(modeler).bind(scope).bind(setup.analysis_id)
        .execute(&mut *conn).await?;
    if !setup.reference_ids.is_empty() {
        let named: String = setup
            .reference_ids
            .iter()
            .map(|id| format!("attachment:{id} "))
            .collect();
        attachments::take_drafts(conn, ws.id, issue, actor, &named).await?;
        own_references(conn, issue, actor, &setup.reference_ids).await?;
    }
    // Only the owner can enable automation. Other members can prepare a project for the owner to enable.
    sqlx::query("UPDATE projects SET agents = $2, state = 'started' WHERE id = $1")
        .bind(project)
        .bind(ws.role == Role::Owner)
        .execute(&mut *conn)
        .await?;
    follow(conn, issue, actor, ("idea", stage), false).await
}

const CARD: &str = "jsonb_build_object('identifier', t.key || '-' || i.number, 'title', i.title,
    'project', json_build_object('id', p.id, 'name', p.name), 'stage', b.stage, 'stageAt', b.stage_at,
    'assignee', CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END,
    'taskIndex', CASE WHEN b.stage = 'worker' THEN cardinality(b.results) END,
    'questionId', i.question_id, 'updatedAt', i.updated_at, 'revision', b.revision)";
const FROM: &str = "FROM project_builds b JOIN issues i ON i.id = b.issue_id JOIN workspaces t ON t.id = i.workspace_id
    JOIN projects p ON p.id = b.project_id LEFT JOIN users u ON u.id = b.assignee_id WHERE i.workspace_id = $1";

#[derive(Deserialize)]
pub struct Filter {
    #[serde(default)]
    project: Vec<String>,
    #[serde(default)]
    stage: Vec<String>,
}

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let project = choice(&filter.project, false);
    let cards: Vec<Value> = sqlx::query_scalar(&format!("SELECT {CARD} {FROM} AND i.archived_at IS NULL AND p.archived_at IS NULL
        AND (NOT $2 OR p.id = ANY($3) OR lower(p.name) IN (SELECT lower(x) FROM unnest($4::text[]) x))
        AND (cardinality($5::text[]) = 0 OR b.stage = ANY($5)) ORDER BY b.stage_at"))
        .bind(ws.id).bind(project.on).bind(&project.ids).bind(&project.names).bind(&filter.stage)
        .fetch_all(&app.pool).await?;
    Ok(Json(json!({"builds": cards})))
}

async fn answer(app: &App, workspace: Uuid, id: Uuid) -> R<Json<Value>> {
    let build: Value = sqlx::query_scalar(&format!("SELECT {CARD} || jsonb_build_object(
        'type', p.type, 'description', p.description, 'scope', b.scope, 'artistId', b.artist_id, 'builderId', b.builder_id,
        'analysisId', b.analysis_id, 'analystId', b.analyst_id, 'market', b.market, 'maxWorkers', b.max_workers, 'taskWorkers', b.task_workers,
        'modelArtistId', b.model_artist_id, 'modelerId', b.modeler_id,
        'reviewerId', b.reviewer_id, 'workers', b.workers, 'tasks', b.tasks, 'results', b.results,
        'allowModels', b.allow_models, 'referenceIds', b.reference_ids, 'feedback', b.feedback,
        'reviewNotes', b.review_notes, 'returns', b.returns,
        'result', (SELECT json_build_object('identifier', t.key || '-' || r.number, 'title', r.title)
            FROM issues r WHERE r.id = b.result_id),
        'models', COALESCE((SELECT json_agg(json_build_object('identifier', t.key || '-' || child.number,
            'title', child.title, 'stage', m.stage, 'questionId', child.question_id) ORDER BY child.number)
            FROM models m JOIN issues child ON child.id = m.issue_id WHERE m.build_id = b.issue_id), '[]'))
        {FROM} AND i.id = $2"))
        .bind(workspace).bind(id).fetch_optional(&app.pool).await?.ok_or(E::NotFound(MISSING))?;
    Ok(Json(json!({"build": build})))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let Json(mut response) = answer(&app, ws.id, id).await?;
    // Only the agent reading a linked build needs the full reports. Queue and step responses stay small.
    if ws.role == Role::App
        && let Some(id) = response["build"]["analysisId"].as_str()
    {
        let idea = analyses::load(&app, ws.id, id.parse().map_err(|_| E::Internal)?).await?;
        let market = match idea["brief"]["source"]["marketId"].as_str() {
            Some(id) => {
                Some(analyses::load(&app, ws.id, id.parse().map_err(|_| E::Internal)?).await?)
            }
            None => None,
        };
        response["build"]["reports"] = json!({"idea":idea, "market":market});
    }
    Ok(Json(response))
}

#[derive(FromRow)]
struct Locked {
    project_id: Uuid,
    creator_id: Uuid,
    stage: String,
    revision: i32,
    assignee_id: Option<Uuid>,
    analyst_id: Option<Uuid>,
    artist_id: Option<Uuid>,
    builder_id: Uuid,
    reviewer_id: Option<Uuid>,
    workers: Vec<Uuid>,
    max_workers: i32,
    task_workers: Vec<Uuid>,
    completed: i32,
    returns: i32,
    allow_models: bool,
    model_artist_id: Option<Uuid>,
    modeler_id: Option<Uuid>,
    resume_stage: Option<String>,
}

async fn lock(conn: &mut PgConnection, id: Uuid) -> R<Locked> {
    sqlx::query_as("SELECT b.*, i.creator_id, cardinality(b.results) AS completed
        FROM project_builds b JOIN issues i ON i.id = b.issue_id WHERE b.issue_id = $1 FOR UPDATE OF b")
        .bind(id).fetch_optional(conn).await?.ok_or(E::NotFound(MISSING))
}

async fn move_to(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    b: &Locked,
    stage: &str,
    assignee: Option<Uuid>,
) -> R<()> {
    sqlx::query("UPDATE project_builds SET stage = $2, assignee_id = $3, stage_at = clock_timestamp(),
                 revision = revision + 1, resume_stage = CASE WHEN $2 = 'assets' THEN stage END WHERE issue_id = $1")
        .bind(id).bind(stage).bind(assignee).execute(&mut *conn).await?;
    follow(conn, id, actor, (&b.stage, stage), stage == "done").await
}

/// A worker yields its slot instead of waiting for Blender, even with one run allowed at a time.
pub(crate) async fn resume(conn: &mut PgConnection, id: Uuid, actor: Uuid) -> R<()> {
    let b = lock(conn, id).await?;
    if let Some(stage) = &b.resume_stage {
        let pending: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM models WHERE build_id = $1 AND stage <> 'saved')",
        )
        .bind(id)
        .fetch_one(&mut *conn)
        .await?;
        if !pending {
            move_to(conn, id, actor, &b, stage, b.assignee_id).await?;
        }
    }
    Ok(())
}

#[derive(Deserialize)]
struct Asset {
    title: String,
    description: String,
}

#[derive(Deserialize)]
pub struct Step {
    revision: i32,
    #[serde(flatten)]
    action: Action,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
enum Action {
    Analysis { note: String },
    References { files: Vec<Uuid> },
    Approve { note: Option<String> },
    Revise { note: String },
    Plan { tasks: Plan },
    Part { note: String },
    Built,
    Models { models: Vec<Asset> },
    Demo { files: Vec<Uuid>, note: String },
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Plan {
    // Older clients send one string per agent.
    Fixed(Vec<String>),
    Assigned(Vec<Assignment>),
}

#[derive(Deserialize)]
struct Assignment {
    worker: usize,
    task: String,
}

async fn market_note(conn: &mut PgConnection, id: Uuid, kind: &str, note: &str) -> R<()> {
    sqlx::query("UPDATE project_builds SET market = market || $2 WHERE issue_id = $1")
        .bind(id)
        .bind(json!([{"kind": kind, "text": note}]))
        .execute(conn)
        .await?;
    Ok(())
}

// Accept only this stage's completed uploads. An old mockup cannot double as a screenshot of the result.
async fn media(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    files: &[Uuid],
    demo: bool,
) -> R<()> {
    let types: Vec<String> = sqlx::query_scalar(
        "SELECT a.content_type FROM attachments a JOIN project_builds b
        ON a.issue_id = b.issue_id WHERE b.issue_id = $1 AND a.author_id = $2 AND a.id = ANY($3)
        AND a.upload_id IS NULL AND a.created_at >= b.stage_at",
    )
    .bind(id)
    .bind(actor)
    .bind(files)
    .fetch_all(conn)
    .await?;
    let images = types.iter().filter(|t| t.starts_with("image/")).count();
    let videos = types
        .iter()
        .filter(|t| matches!(t.as_str(), "video/mp4" | "video/webm"))
        .count();
    if types.len() != files.len() || images + videos != files.len() || files.len() > 12 {
        return Err(E::Bad(
            "Attach up to 12 new images and videos of this stage.",
        ));
    }
    if demo && (images < 2 || videos == 0) {
        return Err(E::Bad(
            "Show at least two screenshots and a video in MP4 or WebM.",
        ));
    }
    if !demo && (images == 0 || videos > 0) {
        return Err(E::Bad("Attach the reference images."));
    }
    Ok(())
}

/// A person's own references, files of any type, take the place of the drawn ones.
async fn own_references(conn: &mut PgConnection, id: Uuid, author: Uuid, files: &[Uuid]) -> R<()> {
    let found: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM attachments
         WHERE issue_id = $1 AND author_id = $2 AND id = ANY($3) AND upload_id IS NULL",
    )
    .bind(id)
    .bind(author)
    .bind(files)
    .fetch_one(&mut *conn)
    .await?;
    if !(1..=10).contains(&files.len()) || found != files.len() as i64 {
        return Err(E::Bad("Attach one to ten files of your own."));
    }
    save_references(conn, id, files).await
}

async fn save_references(conn: &mut PgConnection, id: Uuid, files: &[Uuid]) -> R<()> {
    sqlx::query("UPDATE project_builds SET reference_ids = $2 WHERE issue_id = $1")
        .bind(id)
        .bind(files)
        .execute(conn)
        .await?;
    Ok(())
}

/// The finished project goes to people as an ordinary issue of the project in review: the demo text and files move there.
async fn hand_over(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    b: &Locked,
    id: Uuid,
    summary: &str,
    files: &[Uuid],
) -> R<()> {
    let name: String = sqlx::query_scalar("SELECT name FROM projects WHERE id = $1")
        .bind(b.project_id)
        .fetch_one(&mut *conn)
        .await?;
    // A workspace may have renamed or removed "In Review": then the last started status takes it.
    let status: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM statuses WHERE workspace_id = $1 AND (lower(name) = 'in review' OR type = 'started')
         ORDER BY lower(name) = 'in review' DESC, position DESC LIMIT 1",
    )
    .bind(workspace)
    .fetch_optional(&mut *conn)
    .await?;
    let media: String = files
        .iter()
        .map(|file| format!("\n\n![](attachment:{file})"))
        .collect();
    let result = issues::insert_issue(
        conn,
        workspace,
        actor,
        Changes {
            title: Some(format!("Check project “{name}”")),
            description: Some(format!("{summary}{media}")),
            status_id: status,
            project_id: Some(Some(b.project_id)),
            ..Changes::default()
        },
    )
    .await?;
    sqlx::query("UPDATE attachments SET issue_id = $2 WHERE id = ANY($1)")
        .bind(files)
        .bind(result)
        .execute(&mut *conn)
        .await?;
    sqlx::query("UPDATE project_builds SET result_id = $2 WHERE issue_id = $1")
        .bind(id)
        .bind(result)
        .execute(conn)
        .await?;
    Ok(())
}

async fn request_changes(conn: &mut PgConnection, id: Uuid, note: &str) -> R<()> {
    sqlx::query(
        "UPDATE project_builds SET review_notes = $2, returns = returns + 1 WHERE issue_id = $1",
    )
    .bind(id)
    .bind(note)
    .execute(conn)
    .await?;
    Ok(())
}

pub(crate) async fn evaluate(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    report: &crate::evaluations::Report,
) -> R<()> {
    let build = lock(conn, id).await?;
    if build.stage != "review" || build.assignee_id != Some(actor) {
        return Err(E::Conflict(
            "The stage or the evaluator of the build has already changed.",
        ));
    }
    if !report.passed && build.returns >= 2 {
        return report.post(conn, id, actor, Some("The build has already been sent back twice. Move on to recording the demo, or does it need another evaluation?")).await;
    }
    report.post(conn, id, actor, None).await?;
    let next = if report.passed {
        "demo"
    } else {
        request_changes(conn, id, &report.body).await?;
        "building"
    };
    move_to(conn, id, actor, &build, next, Some(build.builder_id)).await
}

pub async fn advance(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(step): J<Step>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let b = lock(&mut tx, id).await?;
    if b.revision != step.revision {
        return Err(E::Conflict(
            "The stage has already changed. Refresh the page.",
        ));
    }
    if matches!(b.stage.as_str(), "analysis_review" | "references_review")
        || (b.stage == "review"
            && b.returns >= 2
            && ws.role != Role::App
            && matches!(step.action, Action::Approve { .. }))
    {
        ws.human()?;
    } else if ws.role != Role::App || b.assignee_id != Some(viewer.id) {
        return Err(E::Forbidden);
    }
    let builder = Some(b.builder_id);
    let (next, assignee) = match (b.stage.as_str(), step.action) {
        ("analysis", Action::Analysis { note }) => {
            let report = text(
                &note,
                20000,
                "Send the market analysis, up to 20,000 characters.",
            )?;
            market_note(&mut tx, id, "report", &report).await?;
            ("analysis_review", Some(b.creator_id))
        }
        ("analysis_review", Action::Revise { note }) => {
            let question = text(
                &note,
                2000,
                "Write a question to the analyst, up to 2,000 characters.",
            )?;
            market_note(&mut tx, id, "question", &question).await?;
            ("analysis", b.analyst_id)
        }
        ("analysis_review", Action::Approve { note }) => {
            if let Some(note) = note {
                let decision = text(
                    &note,
                    2000,
                    "Describe the decision, up to 2,000 characters.",
                )?;
                market_note(&mut tx, id, "decision", &decision).await?;
            }
            match b.artist_id {
                Some(artist) => ("references", Some(artist)),
                None => (creation(&b.workers), builder),
            }
        }
        ("references", Action::References { files }) => {
            media(&mut tx, id, viewer.id, &files, false).await?;
            save_references(&mut tx, id, &files).await?;
            ("references_review", Some(b.creator_id))
        }
        ("references_review", Action::References { files }) => {
            own_references(&mut tx, id, viewer.id, &files).await?;
            (creation(&b.workers), builder)
        }
        ("references_review", Action::Revise { note }) => {
            let note = text(&note, 2000, "Describe the changes, up to 2,000 characters.")?;
            sqlx::query("UPDATE project_builds SET feedback = $2 WHERE issue_id = $1")
                .bind(id)
                .bind(note)
                .execute(&mut *tx)
                .await?;
            ("references", b.artist_id)
        }
        ("references_review", Action::Approve { .. }) => (creation(&b.workers), builder),
        ("planning", Action::Plan { tasks }) => {
            let (workers, tasks): (Vec<_>, Vec<_>) = match tasks {
                Plan::Fixed(tasks) if tasks.len() == b.workers.len() => (b.workers.clone(), tasks),
                Plan::Fixed(_) => return Err(E::Bad("Give each worker one assignment.")),
                Plan::Assigned(plan) => {
                    let mut workers = Vec::new();
                    let mut tasks = Vec::new();
                    for item in plan {
                        if !(1..=b.workers.len()).contains(&item.worker) {
                            return Err(E::Bad("Choose a worker from the project's team."));
                        }
                        workers.push(b.workers[item.worker - 1]);
                        tasks.push(item.task);
                    }
                    (workers, tasks)
                }
            };
            if tasks.is_empty()
                || tasks.len() > b.max_workers as usize
                || tasks
                    .iter()
                    .any(|t| t.trim().is_empty() || t.chars().count() > 4000)
            {
                return Err(E::Bad(
                    "Check the subagent limit and the assignments, up to 4,000 characters each.",
                ));
            }
            sqlx::query(
                "UPDATE project_builds SET tasks = $2, task_workers = $3 WHERE issue_id = $1",
            )
            .bind(id)
            .bind(tasks)
            .bind(&workers)
            .execute(&mut *tx)
            .await?;
            ("worker", Some(workers[0]))
        }
        ("worker", Action::Part { note }) => {
            let note = text(
                &note,
                1000,
                "Describe the result of the assignment, up to 1,000 characters.",
            )?;
            sqlx::query(
                "UPDATE project_builds SET results = array_append(results, $2) WHERE issue_id = $1",
            )
            .bind(id)
            .bind(note)
            .execute(&mut *tx)
            .await?;
            match b.task_workers.get(b.completed as usize + 1) {
                Some(worker) => ("worker", Some(*worker)),
                None => ("building", builder),
            }
        }
        ("building" | "worker", Action::Models { models }) => {
            if !b.allow_models {
                return Err(E::Forbidden);
            }
            if models.is_empty() || models.len() > 12 {
                return Err(E::Bad("Give 1 to 12 models."));
            }
            for asset in models {
                let child = issues::insert_issue(
                    &mut tx,
                    ws.id,
                    viewer.id,
                    Changes {
                        title: Some(asset.title),
                        description: Some(text(
                            &asset.description,
                            10000,
                            "Describe the model, up to 10,000 characters.",
                        )?),
                        project_id: Some(Some(b.project_id)),
                        ..Changes::default()
                    },
                )
                .await?;
                sqlx::query(
                    "INSERT INTO models (issue_id, build_id, stage) VALUES ($1, $2, 'references')",
                )
                .bind(child)
                .bind(id)
                .execute(&mut *tx)
                .await?;
            }
            ("assets", b.assignee_id)
        }
        ("building", Action::Built) => match b.reviewer_id {
            Some(reviewer) => ("review", Some(reviewer)),
            None => ("demo", builder),
        },
        ("review", Action::Revise { note }) => {
            if b.returns >= 2 {
                return Err(E::Conflict(
                    "No more changes are allowed. Tell the project's author about the problem.",
                ));
            }
            let note = text(&note, 2000, "Describe what to fix, up to 2,000 characters.")?;
            request_changes(&mut tx, id, &note).await?;
            ("building", builder)
        }
        ("review", Action::Approve { .. }) => ("demo", builder),
        ("demo", Action::Demo { files, note }) => {
            let summary = text(
                &note,
                320,
                "Describe the project and how to use it, up to 320 characters.",
            )?;
            media(&mut tx, id, viewer.id, &files, true).await?;
            hand_over(&mut tx, ws.id, viewer.id, &b, id, &summary, &files).await?;
            ("done", None)
        }
        _ => {
            return Err(E::Conflict(
                "This action is not available at the current stage.",
            ));
        }
    };
    move_to(&mut tx, id, viewer.id, &b, next, assignee).await?;
    tx.commit().await?;
    answer(&app, ws.id, id).await
}

/// The author has opened the finished project. From anyone else, or before the end, it changes nothing.
pub async fn seen(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let changed = sqlx::query(
        "UPDATE project_builds b SET seen = true FROM issues i
         WHERE b.issue_id = $1 AND i.id = b.issue_id AND i.creator_id = $2 AND b.stage = 'done' AND NOT b.seen",
    )
    .bind(id)
    .bind(viewer.id)
    .execute(&app.pool)
    .await?;
    if changed.rows_affected() > 0 {
        // The mark goes away on their other screens too.
        sqlx::query("SELECT pg_notify('changes', $1)")
            .bind(ws.id.to_string())
            .execute(&app.pool)
            .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Who does the stages from now on. A role that is not given stays as it is; the stages themselves do not change.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Agents {
    analyst_id: Option<Uuid>,
    artist_id: Option<Uuid>,
    builder_id: Option<Uuid>,
    reviewer_id: Option<Uuid>,
    /// In the order of the workers they replace.
    workers: Option<Vec<Uuid>>,
    model_artist_id: Option<Uuid>,
    modeler_id: Option<Uuid>,
}

/// A person gives the work to other agents, in the middle of a stage too: then the stage starts afresh.
pub async fn agents(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<Agents>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let b = lock(&mut tx, id).await?;
    if b.stage == "done" {
        return Err(E::Conflict(
            "The project is finished, its agents no longer need replacing.",
        ));
    }
    let replace = |old: Option<Uuid>, new: Option<Uuid>| old.map(|old| new.unwrap_or(old));
    let analyst = replace(b.analyst_id, input.analyst_id);
    let artist = replace(b.artist_id, input.artist_id);
    let builder = input.builder_id.unwrap_or(b.builder_id);
    let reviewer = replace(b.reviewer_id, input.reviewer_id);
    let model_artist = replace(b.model_artist_id, input.model_artist_id);
    let modeler = if b.allow_models {
        input.modeler_id.or(b.modeler_id)
    } else {
        None
    };
    let mut workers = input.workers.unwrap_or_else(|| b.workers.clone());
    if workers.len() != b.workers.len() {
        return Err(E::Bad("Choose a replacement for each worker."));
    }
    // An agent turned off since may stay where nobody has replaced it.
    for (old, new) in [
        (b.analyst_id, analyst),
        (Some(b.builder_id), Some(builder)),
        (b.reviewer_id, reviewer),
        (b.modeler_id, modeler),
    ]
    .into_iter()
    .chain(
        b.workers
            .iter()
            .copied()
            .map(Some)
            .zip(workers.iter().copied().map(Some)),
    ) {
        if let Some(agent) = new
            && old != new
        {
            models::agent_name(&mut tx, ws.id, agent).await?;
        }
    }
    for (old, new) in [(b.artist_id, artist), (b.model_artist_id, model_artist)] {
        if let Some(agent) = new
            && old != new
            && !models::draws(&models::agent_name(&mut tx, ws.id, agent).await?)
        {
            return Err(E::Bad("Choose Codex or Antigravity for the references."));
        }
    }
    // The finished tasks stay with those who did them.
    let mut task_workers = b.task_workers.clone();
    for worker in task_workers.iter_mut().skip(b.completed as usize) {
        if let Some(at) = b.workers.iter().position(|old| old == worker) {
            *worker = workers[at];
        }
    }
    // One agent instead of two is one worker: otherwise the next change could not tell their tasks apart.
    let mut seen = Vec::new();
    workers.retain(|worker| {
        !seen.contains(worker) && {
            seen.push(*worker);
            true
        }
    });

    // While 3D models are made, the build keeps the agent it will return to.
    let assignee = match b.resume_stage.as_deref().unwrap_or(&b.stage) {
        "analysis" => analyst,
        "references" => artist,
        "planning" | "building" | "demo" => Some(builder),
        "worker" => task_workers.get(b.completed as usize).copied(),
        "review" => reviewer,
        _ => b.assignee_id,
    };
    let restarted = assignee != b.assignee_id;
    // A plan made for the workers before must not come for the new ones.
    let revised = restarted || (b.stage == "planning" && workers != b.workers);
    sqlx::query(
        "UPDATE project_builds SET analyst_id = $2, artist_id = $3, builder_id = $4, reviewer_id = $5, workers = $6,
                model_artist_id = $7, modeler_id = $8, task_workers = $9, assignee_id = $10,
                stage_at = CASE WHEN $11 AND stage <> 'assets' THEN clock_timestamp() ELSE stage_at END,
                revision = revision + CASE WHEN $12 THEN 1 ELSE 0 END
         WHERE issue_id = $1",
    )
    .bind(id)
    .bind(analyst)
    .bind(artist)
    .bind(builder)
    .bind(reviewer)
    .bind(&workers)
    .bind(model_artist)
    .bind(modeler)
    .bind(&task_workers)
    .bind(assignee)
    .bind(restarted)
    .bind(revised)
    .execute(&mut *tx)
    .await?;
    if restarted && let Some(agent) = assignee {
        issues::reassigned(&mut tx, id, viewer.id, b.assignee_id, agent).await?;
    }
    for (stage, old, new) in [
        ("references", b.model_artist_id, model_artist),
        (
            "modeling",
            b.modeler_id.or(b.assignee_id),
            modeler.or(assignee),
        ),
    ] {
        if let Some(agent) = new
            && old != new
        {
            let started: Vec<Uuid> = sqlx::query_scalar(
                "UPDATE models SET stage_at = now() WHERE build_id = $1 AND stage = $2 RETURNING issue_id",
            )
            .bind(id)
            .bind(stage)
            .fetch_all(&mut *tx)
            .await?;
            for model in started {
                issues::reassigned(&mut tx, model, viewer.id, old, agent).await?;
            }
        }
    }
    // Open pages show who is next even when nothing starts now.
    sqlx::query("SELECT pg_notify('changes', $1)")
        .bind(ws.id.to_string())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    answer(&app, ws.id, id).await
}
