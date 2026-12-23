//! 3D models: issues that go through fixed stages instead of statuses. An agent that can draw makes references, a person
//! accepts them, an agent builds the model by them in Blender, a person accepts that too, and the same agent saves the
//! model in the project. Two stages are there only if the project wants them: before the building an agent may split it
//! into parts for several others, and after it an agent may check the model. A stage moves only by the actions here, and
//! a person can take back their last decision.

use crate::{
    App, E, J, P, Q, R, User,
    archive::ISSUE_DELETES,
    auth::{Role, Viewer, Ws, access, bearer, sha256_hex},
    automation::plain,
    comments::{self, Ask},
    issues::{self, Changes, ProjectRef, choice, record},
    stage_files::{self, StageFile},
    storage, text,
    videos::{follow, touch},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

const MISSING: &str = "3D model not found.";
/// What a project sets up: who does the stage and how.
const WORK: [&str; 4] = ["references", "planning", "modeling", "model_check"];
/// The settings of references on their own, next to those of the models: a project may have either without the other.
const REFERENCE: &str = "reference";
/// The stages that end with a version.
const MADE: [&str; 5] = [
    "references",
    "modeling",
    "finding",
    "motion_references",
    "animating",
];
const MAX_WORKERS: usize = 6;
const MAX_PARTS: usize = 12;
/// How many times in a row an agent may send a model back before a person sees it.
const CHECK_RETURNS: i32 = 2;
/// The agents that can draw pictures, by the names their marks on the site go by too.
const ARTISTS: [&str; 2] = ["codex", "antigravity"];
const LIST_LIMIT: i64 = 500;

/// Where a model is, as the issue `i` of a query shows it. Reviews wait for whoever asked for the model.
pub(crate) const MODEL_JSON: &str =
    "(SELECT json_build_object('stage', md.stage, 'stageAt', md.stage_at, 'assignee',
        CASE WHEN md.stage IN ('assets', 'saved') THEN NULL
             WHEN md.build_id IS NOT NULL THEN
                 (SELECT json_build_object('id', mu.id, 'name', mu.name, 'kind', mu.kind)
                  FROM project_builds b JOIN users mu ON mu.id = CASE WHEN md.stage = 'references'
                      THEN b.model_artist_id ELSE COALESCE(b.modeler_id, b.assignee_id) END WHERE b.issue_id = md.build_id)
             WHEN md.stage IN ('idea', 'references_review', 'model_review', 'source_review', 'motion_review', 'animation_review') THEN
                 (SELECT json_build_object('id', mu.id, 'name', mu.name, 'kind', mu.kind)
                  FROM users mu WHERE mu.id = i.creator_id)
             ELSE (SELECT json_build_object('id', mu.id, 'name', mu.name, 'kind', mu.kind)
                   FROM model_stages ms JOIN users mu ON mu.id = ms.assignee_id
                   WHERE ms.project_id = i.project_id
                     AND ms.stage = CASE WHEN md.is_reference THEN 'reference'
                                         WHEN md.stage IN ('saving','finding','animating','saving_animation') THEN 'modeling'
                                         WHEN md.stage IN ('motion_references','asset_plan') THEN 'references'
                                         WHEN md.stage = 'parts' THEN 'planning' ELSE md.stage END) END)
     FROM models md WHERE md.issue_id = i.id)";

/// The settings of the stage of the model `md`, as a join to them says it; `settings_of` is the same in Rust.
const SETTINGS: &str = "CASE WHEN md.is_reference AND md.stage = 'references' THEN 'reference'
          WHEN md.stage IN ('saving','finding','animating','saving_animation') THEN 'modeling'
          WHEN md.stage IN ('motion_references','asset_plan') THEN 'references'
          WHEN md.stage = 'parts' THEN 'planning' ELSE md.stage END";
/// Where a person can take the model `md` back to: the last decision of theirs.
const UNDO: &str = "CASE WHEN md.stage = 'idea' OR (md.is_set AND md.stage IN ('assets','saved')) THEN NULL
                         WHEN md.stage IN ('references_review','source_review') THEN 'idea'
                         WHEN md.stage = 'model_review' THEN CASE WHEN md.set_id IS NULL THEN 'references_review' END
                         WHEN md.stage = 'motion_review' THEN 'source_review'
                         WHEN md.stage = 'animation_review' THEN 'motion_review'
                         ELSE md.sent_from END";

/// The stage whose settings hold now: who builds a model also saves it, and who splits it answers for the parts.
fn settings_of(stage: &str, is_reference: bool) -> &str {
    match stage {
        "references" if is_reference => REFERENCE,
        "saving" | "finding" | "animating" | "saving_animation" => "modeling",
        "motion_references" | "asset_plan" => "references",
        "parts" => "planning",
        stage => stage,
    }
}

/* ---------- Workflows ---------- */

#[derive(Serialize, Deserialize)]
pub struct Stage {
    stage: String,
    assignee: Option<User>,
    /// What the agent runs on here; empty is what is set for the agent itself.
    model: String,
    instructions: String,
    /// Filled by `load_workflows`.
    #[serde(default)]
    files: Vec<StageFile>,
}

/// Somebody to make parts of models: an agent on a model of its own.
#[derive(Serialize, Deserialize)]
pub struct Worker {
    number: i32,
    assignee: User,
    model: String,
}

/// The workers of the project `w`.
const WORKERS: &str = "COALESCE((SELECT json_agg(json_build_object('number', mw.number, 'model', mw.model, 'assignee',
        json_build_object('id', u.id, 'name', u.name, 'kind', u.kind)) ORDER BY mw.number)
    FROM model_workers mw JOIN users u ON u.id = mw.agent_id WHERE mw.project_id = w.project_id), '[]')";

/// When a finished model goes to saving without a person: `always`, or when the check scores reach `threshold`,
/// each of them (`minimum`) or their average (`average`).
#[derive(Serialize, Deserialize)]
pub struct AutoAccept {
    rule: String,
    /// f64: an f32 would come out as 9.699999809265137.
    threshold: Option<f64>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Workflow {
    project_id: Uuid,
    #[sqlx(json)]
    stages: Vec<Stage>,
    #[sqlx(json)]
    workers: Vec<Worker>,
    #[sqlx(json(nullable))]
    auto_accept: Option<AutoAccept>,
}

async fn load_workflows(app: &App, workspace: Uuid) -> R<Vec<Workflow>> {
    let mut workflows: Vec<Workflow> = sqlx::query_as(&format!(
        "SELECT w.project_id, {WORKERS} AS workers,
                CASE WHEN w.auto_accept IS NOT NULL
                     THEN json_build_object('rule', w.auto_accept, 'threshold', w.auto_threshold) END AS auto_accept,
                (SELECT json_agg(json_build_object('stage', s.stage, 'model', s.model, 'instructions', s.instructions, 'assignee',
                        CASE WHEN u.id IS NULL THEN NULL
                             ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END)
                        ORDER BY array_position($2::text[], s.stage))
                 FROM model_stages s LEFT JOIN users u ON u.id = s.assignee_id
                 WHERE s.project_id = w.project_id AND s.stage = ANY($2)) AS stages
         FROM model_workflows w JOIN projects p ON p.id = w.project_id
         WHERE p.workspace_id = $1 AND p.archived_at IS NULL ORDER BY lower(p.name)",
    ))
    .bind(workspace)
    .bind(WORK)
    .fetch_all(&app.pool)
    .await?;
    for file in stage_files::of_workspace(app, workspace).await? {
        let stage = workflows
            .iter_mut()
            .filter(|w| w.project_id == file.project_id)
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
    assignee_id: Option<Uuid>,
    #[serde(default)]
    model: String,
    #[serde(default)]
    instructions: String,
    #[serde(default)]
    files: Vec<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerInput {
    assignee_id: Uuid,
    #[serde(default)]
    model: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkflowInput {
    stages: Vec<StageInput>,
    #[serde(default)]
    workers: Vec<WorkerInput>,
    auto_accept: Option<AutoAccept>,
}

/// Whether the agent of this name can draw: the name may say more, such as "Codex on a laptop".
pub(crate) fn draws(name: &str) -> bool {
    name.to_lowercase()
        .split(|c: char| !c.is_ascii_lowercase())
        .any(|word| ARTISTS.contains(&word))
}

/// The name of an agent of the workspace that can be given work.
pub(crate) async fn agent_name(conn: &mut PgConnection, workspace: Uuid, id: Uuid) -> R<String> {
    let agent: Option<(String,)> = sqlx::query_as(
        "SELECT name FROM users
         WHERE id = $1 AND workspace_id = $2 AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(id)
    .bind(workspace)
    .fetch_optional(conn)
    .await?;
    Ok(agent
        .ok_or(E::Bad("Only an agent of the workspace can do this stage."))?
        .0)
}

/// Sets who does a stage and how; the new agent starts anew what waits there.
async fn put_stage(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    actor: Uuid,
    stage: &str,
    given: Option<&StageInput>,
) -> R<()> {
    let assignee = given.and_then(|s| s.assignee_id);
    let instructions = given.map_or("", |s| s.instructions.trim());
    if instructions.chars().count() > 10_000 {
        return Err(E::Bad(
            "The instructions for a stage take up to 10,000 characters.",
        ));
    }
    if let Some(user) = assignee {
        let name = agent_name(conn, workspace, user).await?;
        if ["references", REFERENCE].contains(&stage) && !draws(&name) {
            return Err(E::Bad(
                "Only Codex and Antigravity (Gemini) draw references.",
            ));
        }
    }
    let old: Option<Uuid> = sqlx::query_scalar(
        "SELECT assignee_id FROM model_stages WHERE project_id = $1 AND stage = $2",
    )
    .bind(project)
    .bind(stage)
    .fetch_optional(&mut *conn)
    .await?
    .flatten();
    sqlx::query(
        "INSERT INTO model_stages (project_id, stage, assignee_id, instructions, model) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (project_id, stage) DO UPDATE SET assignee_id = $3, instructions = $4, model = $5",
    )
    .bind(project)
    .bind(stage)
    .bind(assignee)
    .bind(instructions)
    .bind(given.map_or("", |s| &s.model))
    .execute(&mut *conn)
    .await?;
    stage_files::set(conn, project, stage, given.map_or(&[], |s| &s.files)).await?;
    if let Some(agent) = assignee
        && old != assignee
    {
        // The work already split goes on without the one who split it.
        let started: Vec<Uuid> = sqlx::query_scalar(&format!(
            "UPDATE models md SET stage_at = now() FROM issues i
             WHERE i.id = md.issue_id AND i.project_id = $1 AND md.build_id IS NULL
               AND md.stage <> 'parts' AND {SETTINGS} = $2 RETURNING md.issue_id"
        ))
        .bind(project)
        .bind(stage)
        .fetch_all(&mut *conn)
        .await?;
        for model in started {
            issues::reassigned(conn, model, actor, old, agent).await?;
        }
    }
    Ok(())
}

async fn project_exists(conn: &mut PgConnection, workspace: Uuid, project: Uuid) -> R<()> {
    let found: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $2 AND workspace_id = $1)",
    )
    .bind(workspace)
    .bind(project)
    .fetch_one(conn)
    .await?;
    if found {
        Ok(())
    } else {
        Err(E::NotFound("Project not found."))
    }
}

/// Sets the whole workflow of a project. A stage that is not given has nobody and nothing.
pub async fn workflow_put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<WorkflowInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    if input
        .stages
        .iter()
        .any(|s| !WORK.contains(&s.stage.as_str()))
    {
        return Err(E::Bad("Unknown stage."));
    }
    let models = input.stages.iter().map(|s| &s.model);
    if !models
        .chain(input.workers.iter().map(|w| &w.model))
        .all(|model| plain(model))
    {
        return Err(E::Bad("Invalid agent model name."));
    }
    if input.workers.len() > MAX_WORKERS {
        return Err(E::Bad("There can be up to six workers for sub-issues."));
    }
    let plans = input
        .stages
        .iter()
        .any(|s| s.stage == "planning" && s.assignee_id.is_some());
    if plans && input.workers.is_empty() {
        return Err(E::Bad("Add at least one worker for the orchestrator."));
    }
    let checks = input
        .stages
        .iter()
        .any(|s| s.stage == "model_check" && s.assignee_id.is_some());
    let auto = match input.auto_accept {
        None => (None, None),
        Some(AutoAccept { rule, .. }) if rule == "always" => (Some(rule), None),
        Some(AutoAccept { rule, threshold }) if ["average", "minimum"].contains(&rule.as_str()) => {
            if !checks {
                return Err(E::Bad(
                    "The auto-accept threshold is compared with the evaluator's scores. Choose an evaluator.",
                ));
            }
            // A tenth at most, as the reports show scores.
            let threshold = threshold
                .map(|t| (t * 10.0).round() / 10.0)
                .filter(|t| *t > 0.0 && *t <= 10.0)
                .ok_or(E::Bad(
                    "The auto-accept threshold must be between 0.1 and 10.",
                ))?;
            (Some(rule), Some(threshold))
        }
        Some(_) => return Err(E::Bad("Unknown auto-accept rule.")),
    };
    let mut tx = app.pool.begin().await?;
    project_exists(&mut tx, ws.id, project).await?;
    sqlx::query(
        "INSERT INTO model_workflows (project_id, auto_accept, auto_threshold) VALUES ($1, $2, $3)
         ON CONFLICT (project_id) DO UPDATE SET auto_accept = $2, auto_threshold = $3",
    )
    .bind(project)
    .bind(auto.0)
    .bind(auto.1)
    .execute(&mut *tx)
    .await?;
    for stage in WORK {
        let given = input.stages.iter().find(|s| s.stage == stage);
        put_stage(&mut tx, ws.id, project, viewer.id, stage, given).await?;
    }
    let team = sqlx::query("DELETE FROM model_workers WHERE project_id = $1")
        .bind(project)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    for (number, worker) in (1i32..).zip(&input.workers) {
        agent_name(&mut tx, ws.id, worker.assignee_id).await?;
        sqlx::query(
            "INSERT INTO model_workers (project_id, number, agent_id, model) VALUES ($1, $2, $3, $4)",
        )
        .bind(project)
        .bind(number)
        .bind(worker.assignee_id)
        .bind(&worker.model)
        .execute(&mut *tx)
        .await?;
    }
    replace_workers(
        &mut tx,
        project,
        viewer.id,
        input.workers.len() as i32,
        team == input.workers.len() as u64,
    )
    .await?;
    // Who answers for a stage has changed: the tray app and open pages read the models again.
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

/// Who draws the references of a project that are wanted on their own.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceWorkflow {
    project_id: Uuid,
    #[sqlx(json(nullable))]
    assignee: Option<User>,
    /// Like `Stage::model`.
    model: String,
    instructions: String,
    #[sqlx(skip)]
    files: Vec<StageFile>,
}

async fn load_references(app: &App, workspace: Uuid) -> R<Vec<ReferenceWorkflow>> {
    let mut workflows: Vec<ReferenceWorkflow> = sqlx::query_as(
        "SELECT s.project_id, s.model, s.instructions,
                CASE WHEN u.id IS NULL THEN NULL
                     ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END AS assignee
         FROM model_stages s JOIN projects p ON p.id = s.project_id LEFT JOIN users u ON u.id = s.assignee_id
         WHERE p.workspace_id = $1 AND p.archived_at IS NULL AND s.stage = $2 ORDER BY lower(p.name)",
    )
    .bind(workspace)
    .bind(REFERENCE)
    .fetch_all(&app.pool)
    .await?;
    for file in stage_files::of_workspace(app, workspace).await? {
        if file.stage.as_deref() == Some(REFERENCE)
            && let Some(workflow) = workflows
                .iter_mut()
                .find(|w| w.project_id == file.project_id)
        {
            workflow.files.push(file);
        }
    }
    Ok(workflows)
}

pub async fn references(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    Ok(Json(
        json!({"workflows": load_references(&app, ws.id).await?}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferencesInput {
    assignee_id: Option<Uuid>,
    #[serde(default)]
    model: String,
    #[serde(default)]
    instructions: String,
    #[serde(default)]
    files: Vec<Uuid>,
}

pub async fn references_put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<ReferencesInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    if !plain(&input.model) {
        return Err(E::Bad("Invalid agent model name."));
    }
    let stage = StageInput {
        stage: REFERENCE.into(),
        assignee_id: input.assignee_id,
        model: input.model,
        instructions: input.instructions,
        files: input.files,
    };
    let mut tx = app.pool.begin().await?;
    project_exists(&mut tx, ws.id, project).await?;
    put_stage(&mut tx, ws.id, project, viewer.id, REFERENCE, Some(&stage)).await?;
    // As for the models: the tray app and open pages read them again.
    sqlx::query("SELECT pg_notify('changes', $1)")
        .bind(ws.id.to_string())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app.clone())); // the files taken off
    let workflow = load_references(&app, ws.id)
        .await?
        .into_iter()
        .find(|w| w.project_id == project);
    Ok(Json(json!({"workflow": workflow})))
}

/// Unfinished parts go to the new workers. In a team of the same size the numbers say who replaces whom; otherwise only the
/// parts of those who left it are given away.
async fn replace_workers(
    conn: &mut PgConnection,
    project: Uuid,
    actor: Uuid,
    size: i32,
    same_size: bool,
) -> R<()> {
    let parts: Vec<(Uuid, i32, Option<Uuid>, i32, Uuid, String)> = sqlx::query_as(
        "SELECT x.issue_id, x.number, x.assignee_id, w.number, w.agent_id, w.model
         FROM model_parts x JOIN models md ON md.issue_id = x.issue_id AND md.stage = 'parts'
         JOIN issues i ON i.id = x.issue_id
         JOIN model_workers w ON w.project_id = i.project_id AND w.number = LEAST(x.worker, $2)
         WHERE i.project_id = $1 AND x.done_at IS NULL AND x.assignee_id IS DISTINCT FROM w.agent_id
           AND ($3 OR x.assignee_id IS NULL
                OR x.assignee_id NOT IN (SELECT agent_id FROM model_workers WHERE project_id = $1))
         ORDER BY x.issue_id, x.number FOR UPDATE OF md",
    )
    .bind(project)
    .bind(size)
    .bind(same_size)
    .fetch_all(&mut *conn)
    .await?;
    for (issue, number, old, worker, agent, model) in parts {
        sqlx::query(
            "UPDATE model_parts SET worker = $3, assignee_id = $4, model = $5 WHERE issue_id = $1 AND number = $2",
        )
        .bind(issue)
        .bind(number)
        .bind(worker)
        .bind(agent)
        .bind(model)
        .execute(&mut *conn)
        .await?;
        sqlx::query("UPDATE models SET stage_at = now() WHERE issue_id = $1")
            .bind(issue)
            .execute(&mut *conn)
            .await?;
        issues::reassigned(conn, issue, actor, old, agent).await?;
    }
    Ok(())
}

/* ---------- Reading ---------- */

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    id: Uuid,
    /// Each stage in `MADE` is numbered by itself.
    stage: String,
    number: i32,
    #[sqlx(json)]
    author: User,
    /// Markdown that shows files of the issue as `attachment:<id>`.
    body: String,
    created_at: DateTime<Utc>,
}

/// A part of the model, made apart from the others by a worker of the plan.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    number: i32,
    worker: i32,
    assignee: Option<User>,
    /// What the agent runs on, like `Stage::model`.
    model: String,
    title: String,
    task: String,
    /// Markdown that names files of the issue.
    result: String,
    done_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    id: Uuid,
    is_animation: bool,
    is_set: bool,
    /// Only pictures and their description: nothing is built by them until a person turns them into something.
    is_reference: bool,
    asset_count: Option<i32>,
    requested_assets: Vec<String>,
    set_identifier: Option<String>,
    /// The finished set, or the model of it, that this one repeats in another look.
    variant_of: Option<String>,
    #[sqlx(skip)]
    assets: Vec<AssetSummary>,
    automatic: bool,
    build_identifier: Option<String>,
    identifier: String,
    title: String,
    description: String,
    #[sqlx(json)]
    project: ProjectRef,
    stage: String,
    stage_at: DateTime<Utc>,
    #[sqlx(json(nullable))]
    assignee: Option<User>,
    /// What the agent of the stage runs on, like `Stage::model`.
    agent_model: String,
    instructions: String,
    /// The stage a person can take the model back to.
    undo_to: Option<String>,
    undone_at: Option<DateTime<Utc>>,
    /// Of the current round of work.
    #[sqlx(json)]
    parts: Vec<Part>,
    #[sqlx(json)]
    creator: User,
    question_id: Option<Uuid>,
    comment_count: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    /// Only for an archived model: when it is deleted (`archive.rs`).
    deletes_at: Option<DateTime<Utc>>,
    /// Newest first.
    #[sqlx(skip)]
    versions: Vec<Version>,
    /// Of the current stage, from the workflow, like the instructions.
    #[sqlx(skip)]
    files: Vec<StageFile>,
    /// Those the parts can be given to, while the work is being split.
    #[sqlx(skip)]
    workers: Vec<Worker>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct AssetSummary {
    identifier: String,
    title: String,
    stage: String,
    question_id: Option<Uuid>,
}

fn select(full: bool) -> String {
    let long = |column: &'static str| if full { column } else { "''::text" };
    format!(
        "SELECT i.id, md.is_animation, md.build_id IS NOT NULL AS automatic,
                md.is_set, md.is_reference, md.asset_count, {} AS requested_assets,
                (SELECT t.key || '-' || parent.number FROM issues parent WHERE parent.id = md.set_id) AS set_identifier,
                (SELECT t.key || '-' || parent.number FROM issues parent WHERE parent.id = md.variant_of) AS variant_of,
                (SELECT t.key || '-' || parent.number FROM issues parent WHERE parent.id = md.build_id) AS build_identifier,
                t.key || '-' || i.number AS identifier, i.title, {} AS description,
                json_build_object('id', p.id, 'name', p.name) AS project, md.stage, md.stage_at,
                ({MODEL_JSON} ->> 'assignee')::json AS assignee, COALESCE(s.model, '') AS agent_model,
                {} AS instructions, {UNDO} AS undo_to, md.undone_at,
                COALESCE((SELECT json_agg(json_build_object('number', x.number, 'worker', x.worker, 'assignee',
                        CASE WHEN u.id IS NULL THEN NULL
                             ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END,
                        'model', x.model, 'title', x.title, 'task', {}, 'result', {}, 'doneAt', x.done_at)
                        ORDER BY x.number)
                    FROM model_parts x LEFT JOIN users u ON u.id = x.assignee_id
                    WHERE x.issue_id = i.id), '[]') AS parts,
                json_build_object('id', c.id, 'name', c.name, 'kind', c.kind) AS creator, i.question_id,
                (SELECT count(*) FROM comments x WHERE x.issue_id = i.id) AS comment_count,
                i.created_at, i.updated_at, {ISSUE_DELETES} AS deletes_at
         FROM models md
         JOIN issues i ON i.id = md.issue_id
         JOIN workspaces t ON t.id = i.workspace_id
         JOIN projects p ON p.id = i.project_id
         JOIN users c ON c.id = i.creator_id
         LEFT JOIN model_stages s ON md.build_id IS NULL AND s.project_id = p.id
              AND s.stage = {SETTINGS}
         WHERE i.workspace_id = $1",
        if full { "md.requested_assets" } else { "'{}'::text[]" },
        long("i.description"),
        long("COALESCE(s.instructions, '')"),
        long("x.task"),
        long("COALESCE(x.result, '')"),
    )
}

async fn answer(app: &App, ws: &Ws, id: Uuid) -> R<Json<Value>> {
    let mut model: Model = sqlx::query_as(&format!("{} AND i.id = $2", select(true)))
        .bind(ws.id)
        .bind(id)
        .fetch_optional(&app.pool)
        .await?
        .ok_or(E::NotFound(MISSING))?;
    model.versions = sqlx::query_as(
        "SELECT x.id, x.stage, x.number, json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS author,
                x.body, x.created_at
         FROM model_versions x JOIN users u ON u.id = x.author_id
         WHERE x.issue_id = $1 OR x.id = (SELECT v.id FROM models m JOIN model_versions v ON v.issue_id = m.set_id
             WHERE m.issue_id = $1 AND v.stage = 'references' ORDER BY v.number DESC LIMIT 1)
         ORDER BY x.created_at DESC, x.number DESC",
    )
    .bind(id)
    .fetch_all(&app.pool)
    .await?;
    if model.is_set {
        model.assets = sqlx::query_as(
            "SELECT t.key || '-' || i.number AS identifier, i.title, m.stage, i.question_id
             FROM models m JOIN issues i ON i.id = m.issue_id JOIN workspaces t ON t.id = i.workspace_id
             WHERE m.set_id = $1 ORDER BY i.number",
        )
        .bind(id)
        .fetch_all(&app.pool)
        .await?;
    }
    if !model.automatic {
        model.files = stage_files::of_stage(
            app,
            model.project.id,
            settings_of(&model.stage, model.is_reference),
        )
        .await?;
    }
    if model.stage == "planning" {
        let (workers,): (sqlx::types::Json<Vec<Worker>>,) = sqlx::query_as(&format!(
            "SELECT {WORKERS} FROM model_workflows w WHERE w.project_id = $1"
        ))
        .bind(model.project.id)
        .fetch_one(&app.pool)
        .await?;
        model.workers = workers.0;
    }
    Ok(Json(json!({"model": model})))
}

#[derive(Deserialize)]
pub struct Filter {
    #[serde(default)]
    project: Vec<String>,
    #[serde(default)]
    stage: Vec<String>,
    /// Only references, or everything but them.
    reference: Option<bool>,
}

/// Without descriptions, instructions, versions, files and the texts of the parts. The oldest first; the saved ones are the first to be cut off.
pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let project = choice(&filter.project, false);
    let models: Vec<Model> = sqlx::query_as(&format!(
        "SELECT * FROM ({} AND i.archived_at IS NULL AND p.archived_at IS NULL
           AND (NOT $2 OR p.id = ANY($3) OR lower(p.name) IN (SELECT lower(x) FROM unnest($4::text[]) x))
           AND (cardinality($5::text[]) = 0 OR md.stage = ANY($5))
           AND ($6::boolean IS NULL OR md.is_reference = $6)
         ORDER BY md.stage = 'saved', md.stage_at DESC LIMIT {LIST_LIMIT}) found
         ORDER BY created_at, id",
        select(false)
    ))
    .bind(ws.id)
    .bind(project.on)
    .bind(&project.ids)
    .bind(&project.names)
    .bind(&filter.stage)
    .bind(filter.reference)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"models": models})))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    answer(&app, &ws, id).await
}

async fn model_id(app: &App, ws: &Ws, identifier: &str) -> R<Uuid> {
    issues::find_id(&app.pool, ws.id, identifier)
        .await?
        .ok_or(E::NotFound(MISSING))
}

/* ---------- Writing ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInput {
    project_id: Uuid,
    #[serde(default)]
    is_animation: bool,
    #[serde(default)]
    is_set: bool,
    #[serde(default)]
    is_reference: bool,
    title: String,
    #[serde(default)]
    description: String,
    /// From an agent: the comment of a person that allows the model.
    approval_id: Option<Uuid>,
}

/// The person an agent makes a model for, who judges it at the reviews: the author of the comment that allowed it, or
/// whoever gave the agent its key when they talk outside Domovoi.
async fn approver(
    conn: &mut PgConnection,
    ws: &Ws,
    headers: &HeaderMap,
    approval: Option<Uuid>,
) -> R<Uuid> {
    let Some(comment) = approval else {
        return sqlx::query_scalar(
            "SELECT m.user_id FROM agent_keys k JOIN members m ON m.user_id = k.created_by AND m.workspace_id = $2
             WHERE k.key_hash = $1",
        )
        .bind(sha256_hex(bearer(headers)?))
        .bind(ws.id)
        .fetch_optional(conn)
        .await?
        .ok_or(E::Bad("Give the comment in which a person allowed creating the model."));
    };
    sqlx::query_scalar(
        "SELECT m.user_id FROM comments c JOIN issues i ON i.id = c.issue_id
         JOIN members m ON m.user_id = c.author_id AND m.workspace_id = i.workspace_id
         WHERE c.id = $1 AND i.workspace_id = $2",
    )
    .bind(comment)
    .bind(ws.id)
    .fetch_optional(conn)
    .await?
    .ok_or(E::Bad(
        "Only a person's comment can allow creating a model.",
    ))
}

/// What the work on a model starts from.
fn described(description: &str, is_animation: bool, is_reference: bool) -> R<()> {
    if !description.trim().is_empty() {
        return Ok(());
    }
    Err(E::Conflict(if is_animation {
        "Describe which model to find and how it should move."
    } else if is_reference {
        "Describe what to draw first."
    } else {
        "Describe the model you need first."
    }))
}

/// The first stage after the description.
fn first(is_animation: bool) -> &'static str {
    if is_animation {
        "finding"
    } else {
        "references"
    }
}

/// The project has said who does the work: draws the references on their own, or makes the models.
async fn set_up(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    is_reference: bool,
) -> R<()> {
    let ready: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM projects p WHERE p.id = $1 AND p.workspace_id = $2 AND CASE WHEN $3
            THEN EXISTS (SELECT 1 FROM model_stages s WHERE s.project_id = p.id AND s.stage = $4)
            ELSE EXISTS (SELECT 1 FROM model_workflows w WHERE w.project_id = p.id) END)",
    )
    .bind(project)
    .bind(workspace)
    .bind(is_reference)
    .bind(REFERENCE)
    .fetch_one(conn)
    .await?;
    if ready {
        return Ok(());
    }
    Err(E::Conflict(if is_reference {
        "Choose who draws references in the References section first."
    } else {
        "Choose who draws references and builds models in the 3D models section first."
    }))
}

/// A person describes a model and hands it on when they like. An agent creates one a person has allowed, and the work
/// on it starts at once.
pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    headers: HeaderMap,
    J(input): J<CreateInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let by_agent = ws.role == Role::App;
    if u8::from(input.is_animation) + u8::from(input.is_set) + u8::from(input.is_reference) > 1 {
        return Err(E::Bad(
            "Choose one: an asset set, an animation or a reference.",
        ));
    }
    let mut tx = app.pool.begin().await?;
    set_up(&mut tx, ws.id, input.project_id, input.is_reference).await?;
    let creator = if by_agent {
        described(&input.description, input.is_animation, input.is_reference)?;
        approver(&mut tx, &ws, &headers, input.approval_id).await?
    } else {
        viewer.id
    };
    let description = issues::clean_description(input.description)?;
    let changes = Changes {
        title: Some(input.title),
        // An agent's text must never claim the person's draft attachments.
        description: (!by_agent).then(|| description.clone()),
        project_id: Some(Some(input.project_id)),
        ..Changes::default()
    };
    let id = issues::insert_issue(&mut tx, ws.id, creator, changes).await?;
    sqlx::query(
        "INSERT INTO models (issue_id, is_animation, is_set, is_reference) VALUES ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(input.is_animation)
    .bind(input.is_set)
    .bind(input.is_reference)
    .execute(&mut *tx)
    .await?;
    if by_agent {
        sqlx::query("UPDATE issues SET description = $2 WHERE id = $1")
            .bind(id)
            .bind(description)
            .execute(&mut *tx)
            .await?;
        decide(&mut tx, id, "idea").await?;
        let model = lock(&mut tx, id).await?;
        move_to(&mut tx, id, viewer.id, &model, first(input.is_animation)).await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
pub struct PatchInput {
    title: Option<String>,
    description: Option<String>,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<PatchInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    lock(&mut tx, id).await?;
    sqlx::query(
        "UPDATE issues SET title = COALESCE($2, title), description = COALESCE($3, description) WHERE id = $1",
    )
    .bind(id)
    .bind(input.title.as_deref().map(issues::clean_title).transpose()?)
    .bind(input.description.map(issues::clean_description).transpose()?)
    .execute(&mut *tx)
    .await?;
    touch(&mut tx, id).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// A model locked for a change, with what its rules need.
#[derive(FromRow)]
struct Locked {
    build_id: Option<Uuid>,
    is_animation: bool,
    is_set: bool,
    is_reference: bool,
    set_id: Option<Uuid>,
    variant_of: Option<Uuid>,
    asset_count: Option<i32>,
    requested_assets: Vec<String>,
    project_id: Uuid,
    creator_id: Uuid,
    stage: String,
    stage_at: DateTime<Utc>,
    description: String,
    /// The agent the stage belongs to, if it is a stage of an agent.
    agent_id: Option<Uuid>,
    /// Whether the project has somebody to split the work and somebody to make the parts.
    plans: bool,
    /// Whether an agent checks the model before a person.
    checks: bool,
    check_returns: i32,
    undo_to: Option<String>,
    /// Like `AutoAccept`.
    auto_accept: Option<String>,
    auto_threshold: Option<f32>,
}

async fn lock(conn: &mut PgConnection, id: Uuid) -> R<Locked> {
    sqlx::query_as(&format!(
        "SELECT md.stage, md.stage_at, md.build_id, md.is_animation, i.description,
                md.is_set, md.is_reference, md.set_id, md.variant_of, md.asset_count, md.requested_assets, i.project_id, i.creator_id,
                CASE WHEN md.build_id IS NULL THEN s.assignee_id ELSE
                     (SELECT CASE WHEN md.stage = 'references' THEN b.model_artist_id ELSE COALESCE(b.modeler_id, b.assignee_id) END
                      FROM project_builds b WHERE b.issue_id = md.build_id) END AS agent_id,
                md.check_returns, {UNDO} AS undo_to,
                EXISTS (SELECT 1 FROM model_stages x JOIN model_workers y ON y.project_id = x.project_id
                        WHERE x.project_id = i.project_id AND x.stage = 'planning' AND x.assignee_id IS NOT NULL) AS plans,
                EXISTS (SELECT 1 FROM model_stages x WHERE x.project_id = i.project_id
                          AND x.stage = 'model_check' AND x.assignee_id IS NOT NULL) AS checks,
                w.auto_accept, w.auto_threshold
         FROM models md JOIN issues i ON i.id = md.issue_id
         LEFT JOIN model_workflows w ON w.project_id = i.project_id
         LEFT JOIN model_stages s ON s.project_id = i.project_id
              AND s.stage = {SETTINGS}
         WHERE md.issue_id = $1 FOR UPDATE OF md",
    ))
    .bind(id)
    .fetch_optional(conn)
    .await?
    .ok_or(E::NotFound(MISSING))
}

impl Locked {
    /// An agent works on a model only while the stage is its own; people are not held to that.
    fn worker(&self, ws: &Ws, viewer: &Viewer) -> R<()> {
        if (ws.role == Role::App || self.build_id.is_some()) && self.agent_id != Some(viewer.id) {
            return Err(E::Conflict(
                "Another assignee does this stage of the 3D model.",
            ));
        }
        Ok(())
    }

    /// Where the work on the model starts.
    fn building(&self) -> &'static str {
        if self.plans && self.set_id.is_none() {
            "planning"
        } else {
            "modeling"
        }
    }
}

/// A person has decided what is next: from here they can come back, and a new round of work begins.
async fn decide(conn: &mut PgConnection, id: Uuid, stage: &str) -> R<()> {
    sqlx::query("UPDATE models SET sent_from = $2, check_returns = 0 WHERE issue_id = $1")
        .bind(id)
        .bind(stage)
        .execute(&mut *conn)
        .await?;
    sqlx::query("DELETE FROM model_parts WHERE issue_id = $1")
        .bind(id)
        .execute(conn)
        .await?;
    Ok(())
}

async fn set_stage(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    model: &Locked,
    stage: &str,
) -> R<()> {
    sqlx::query("UPDATE models SET stage = $2, stage_at = now() WHERE issue_id = $1")
        .bind(id)
        .bind(stage)
        .execute(&mut *conn)
        .await?;
    let done = stage == "saved";
    follow(conn, id, actor, (&model.stage, stage), done).await
}

async fn move_to(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    model: &Locked,
    stage: &str,
) -> R<()> {
    set_stage(conn, id, actor, model, stage).await?;
    if let Some(set) = model.set_id
        && (stage == "saved" || model.stage == "saved")
    {
        sync_set(conn, set, actor).await?;
    }
    Ok(())
}

/// Serialize concurrent saves, removals and undo. An empty set can be ordered again.
pub(crate) async fn sync_set(conn: &mut PgConnection, set: Uuid, actor: Uuid) -> R<()> {
    let parent = lock(conn, set).await?;
    let finished: Option<bool> =
        sqlx::query_scalar("SELECT bool_and(stage = 'saved') FROM models WHERE set_id = $1")
            .bind(set)
            .fetch_one(&mut *conn)
            .await?;
    let next = match finished {
        None => "references_review",
        Some(true) => "saved",
        Some(false) => "assets",
    };
    if parent.stage != next {
        set_stage(conn, set, actor, &parent, next).await?;
    }
    Ok(())
}

/// The newest version of the references or of the model, and when it came.
async fn latest(
    conn: &mut PgConnection,
    id: Uuid,
    stage: &str,
) -> R<Option<(Uuid, DateTime<Utc>)>> {
    Ok(sqlx::query_as(
        "SELECT id, created_at FROM model_versions WHERE issue_id = $1 AND stage = $2
         ORDER BY number DESC LIMIT 1",
    )
    .bind(id)
    .bind(stage)
    .fetch_optional(conn)
    .await?)
}

#[derive(Deserialize)]
pub struct VersionInput {
    body: String,
}

/// What a version lacks to be judged by, if anything: `files` are the names and the types of what its text shows.
fn lacks(stage: &str, automatic: bool, files: &[(String, String)]) -> Option<&'static str> {
    let media = |kind: &str| files.iter().any(|(_, content)| content.starts_with(kind));
    let source = files
        .iter()
        .any(|(name, _)| name.to_lowercase().ends_with(".blend"));
    if stage == "animating" && !media("video/mp4") {
        Some("Attach a video of the animation in MP4.")
    } else if stage == "animating" && !source {
        Some("Attach the source of the animation in .blend.")
    } else if stage != "animating" && !media("image/") {
        Some("Show at least one image in the version's text: PNG, JPEG or WebP.")
    } else if stage == "modeling" && !automatic && !media("video/") {
        Some("Show a 360° turntable of the model in MP4 in the version's text.")
    } else if stage == "modeling" && !source {
        Some("Attach the source of the model in .blend to the version.")
    } else {
        None
    }
}

/// The names and the types of the files of the issue that a text shows.
async fn shown(conn: &mut PgConnection, id: Uuid, text: &str) -> R<Vec<(String, String)>> {
    Ok(sqlx::query_as(
        "SELECT file_name, content_type FROM attachments
         WHERE issue_id = $1 AND upload_id IS NULL AND strpos($2, 'attachment:' || id) > 0",
    )
    .bind(id)
    .bind(text)
    .fetch_all(conn)
    .await?)
}

/// The agent of the stage shows its work: references, or the model with its turntable, animations and pictures.
pub async fn version_create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<VersionInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    let body = text(
        &input.body,
        50_000,
        "The version's text takes 1 to 50,000 characters.",
    )?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    if !MADE.contains(&model.stage.as_str()) {
        return Err(E::Conflict("This stage does not take versions."));
    }
    model.worker(&ws, &viewer)?;
    if let Some(message) = lacks(
        &model.stage,
        model.build_id.is_some(),
        &shown(&mut tx, id, &body).await?,
    ) {
        return Err(E::Bad(message));
    }
    let (number,): (i32,) = sqlx::query_as(
        "INSERT INTO model_versions (issue_id, stage, number, author_id, body)
         SELECT $1, $2, COALESCE(max(number), 0) + 1, $3, $4 FROM model_versions WHERE issue_id = $1 AND stage = $2
         RETURNING number",
    )
    .bind(id)
    .bind(&model.stage)
    .bind(viewer.id)
    .bind(&body)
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

/* ---------- Asset sets ---------- */

#[derive(Deserialize)]
struct Asset {
    title: String,
    description: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetsInput {
    stage_at: DateTime<Utc>,
    assets: Vec<Asset>,
}

/// One transaction starts every asset at modeling, with the same accepted references and human reviewer.
pub async fn assets(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<AssetsInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let set = lock(&mut tx, id).await?;
    if set.stage != "asset_plan" || set.stage_at != input.stage_at {
        return Err(E::Conflict(
            "The asset order has changed. Open the set again.",
        ));
    }
    set.worker(&ws, &viewer)?;
    if set.asset_count != Some(input.assets.len() as i32) {
        return Err(E::Bad(
            "The number of models must match the size of the set.",
        ));
    }
    let mut titles = std::collections::HashSet::new();
    for (index, asset) in input.assets.into_iter().enumerate() {
        let title = issues::clean_title(&asset.title)?;
        if !titles.insert(title.to_lowercase()) {
            return Err(E::Bad("Each asset needs its own name."));
        }
        let mut description = text(
            &asset.description,
            10_000,
            "Describe the model, up to 10,000 characters.",
        )?;
        if let Some(required) = set.requested_assets.get(index) {
            description = format!("{required}\n\n{description}");
        }
        start_asset(
            &mut tx,
            &ws,
            viewer.id,
            (id, &set),
            title,
            description,
            None,
        )
        .await?;
    }
    move_to(&mut tx, id, viewer.id, &set, "assets").await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// A model of the set goes straight to its builder.
async fn start_asset(
    conn: &mut PgConnection,
    ws: &Ws,
    actor: Uuid,
    (id, set): (Uuid, &Locked),
    title: String,
    description: String,
    variant_of: Option<Uuid>,
) -> R<()> {
    let child = issues::insert_issue(
        conn,
        ws.id,
        set.creator_id,
        Changes {
            title: Some(title),
            project_id: Some(Some(set.project_id)),
            ..Changes::default()
        },
    )
    .await?;
    // An agent's text must never claim the owner's draft attachments.
    sqlx::query("UPDATE issues SET description = $2 WHERE id = $1")
        .bind(child)
        .bind(description)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "INSERT INTO models (issue_id, set_id, variant_of, stage) VALUES ($1, $2, $3, 'modeling')",
    )
    .bind(child)
    .bind(id)
    .bind(variant_of)
    .execute(&mut *conn)
    .await?;
    let stages = ("references_review", "modeling");
    follow(conn, child, actor, stages, false).await
}

/// The assets of a variant are those of the original: nobody chooses them again.
async fn repeat_assets(
    conn: &mut PgConnection,
    ws: &Ws,
    actor: Uuid,
    (id, set): (Uuid, &Locked),
) -> R<()> {
    let originals: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT i.id, i.title, i.description FROM models m JOIN issues i ON i.id = m.issue_id
         WHERE m.set_id = $1 ORDER BY i.number",
    )
    .bind(set.variant_of)
    .fetch_all(&mut *conn)
    .await?;
    if originals.is_empty() {
        return Err(E::Conflict("The original set has no models left."));
    }
    for (original, title, description) in originals {
        let set = (id, set);
        start_asset(conn, ws, actor, set, title, description, Some(original)).await?;
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct VariantInput {
    title: String,
    /// How the variant differs from the original.
    description: String,
}

/// A person wants the assets of a finished set in another look. The agent starts on the new references at once.
pub async fn variant(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<VariantInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let original = model_id(&app, &ws, &identifier).await?;
    if input.description.trim().is_empty() {
        return Err(E::Bad("Describe what the variant should be like."));
    }
    let mut tx = app.pool.begin().await?;
    let set = lock(&mut tx, original).await?;
    if !set.is_set || set.stage != "saved" {
        return Err(E::Conflict("Only a finished set can have a variant."));
    }
    let changes = Changes {
        title: Some(input.title),
        description: Some(input.description),
        project_id: Some(Some(set.project_id)),
        ..Changes::default()
    };
    let id = issues::insert_issue(&mut tx, ws.id, viewer.id, changes).await?;
    sqlx::query("INSERT INTO models (issue_id, is_set, variant_of) VALUES ($1, true, $2)")
        .bind(id)
        .bind(original)
        .execute(&mut *tx)
        .await?;
    decide(&mut tx, id, "idea").await?;
    let model = lock(&mut tx, id).await?;
    move_to(&mut tx, id, viewer.id, &model, first(false)).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Parts ---------- */

#[derive(Deserialize)]
pub struct PartInput {
    worker: i32,
    title: String,
    task: String,
}

#[derive(Deserialize)]
pub struct PlanInput {
    parts: Vec<PartInput>,
}

/// The work is split into parts for the workers of the project. Without parts the builder does it all.
pub async fn plan(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<PlanInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    if model.stage != "planning" {
        return Err(E::Conflict("The work is not split at this stage."));
    }
    model.worker(&ws, &viewer)?;
    if input.parts.len() > MAX_PARTS {
        return Err(E::Bad("There can be up to twelve sub-issues."));
    }
    for (number, part) in (1i32..).zip(&input.parts) {
        let title = text(
            &part.title,
            255,
            "A sub-issue title takes 1 to 255 characters.",
        )?;
        let task = text(
            &part.task,
            20_000,
            "A sub-issue text takes 1 to 20,000 characters.",
        )?;
        let made = sqlx::query(
            "INSERT INTO model_parts (issue_id, number, worker, assignee_id, model, title, task)
             SELECT i.id, $2, w.number, w.agent_id, w.model, $4, $5
             FROM issues i JOIN model_workers w ON w.project_id = i.project_id WHERE i.id = $1 AND w.number = $3",
        )
        .bind(id)
        .bind(number)
        .bind(part.worker)
        .bind(title)
        .bind(task)
        .execute(&mut *tx)
        .await?;
        if made.rows_affected() == 0 {
            return Err(E::Bad("There is no worker with this number."));
        }
    }
    let next = if input.parts.is_empty() {
        "modeling"
    } else {
        "parts"
    };
    move_to(&mut tx, id, viewer.id, &model, next).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// A worker has made its part. After the last one the builder puts them together.
pub async fn part_put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier, number)): P<(String, String, i32)>,
    J(input): J<VersionInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    let body = text(
        &input.body,
        50_000,
        "A sub-issue text takes 1 to 50,000 characters.",
    )?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    if model.stage != "parts" {
        return Err(E::Conflict("Sub-issues are not submitted at this stage."));
    }
    let part: Option<(Option<Uuid>,)> =
        sqlx::query_as("SELECT assignee_id FROM model_parts WHERE issue_id = $1 AND number = $2")
            .bind(id)
            .bind(number)
            .fetch_optional(&mut *tx)
            .await?;
    let (assignee,) = part.ok_or(E::NotFound("Sub-issue not found."))?;
    if ws.role == Role::App && assignee != Some(viewer.id) {
        return Err(E::Conflict("This sub-issue belongs to another assignee."));
    }
    if shown(&mut tx, id, &body).await?.is_empty() {
        return Err(E::Bad(
            "Attach files with the finished work to the sub-issue.",
        ));
    }
    sqlx::query(
        "UPDATE model_parts SET result = $3, done_at = now() WHERE issue_id = $1 AND number = $2",
    )
    .bind(id)
    .bind(number)
    .bind(&body)
    .execute(&mut *tx)
    .await?;
    let (left,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM model_parts WHERE issue_id = $1 AND done_at IS NULL)",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if left {
        touch(&mut tx, id).await?;
    } else {
        move_to(&mut tx, id, viewer.id, &model, "modeling").await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Stages ---------- */

/// The work of the stage is done: the description by a person, the rest by the agent of the stage.
pub async fn submit(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    let next = match model.stage.as_str() {
        "idea" => {
            ws.human()?;
            described(&model.description, model.is_animation, model.is_reference)?;
            decide(&mut tx, id, "idea").await?;
            first(model.is_animation)
        }
        stage if MADE.contains(&stage) => {
            model.worker(&ws, &viewer)?;
            // What was sent back has to be done anew.
            let made = latest(&mut tx, id, stage).await?;
            if made.is_none_or(|(_, at)| at < model.stage_at) {
                return Err(E::Conflict("Upload a new version first."));
            }
            match stage {
                "finding" => "source_review",
                "motion_references" => "motion_review",
                "animating" => "animation_review",
                "references" if model.build_id.is_some() => "modeling",
                "references" => "references_review",
                _ if model.build_id.is_some() => "saved",
                _ if model.checks => "model_check",
                _ => "model_review",
            }
        }
        "saving" | "saving_animation" => {
            model.worker(&ws, &viewer)?;
            "saved"
        }
        _ => return Err(E::Conflict("There is nothing to submit at this stage.")),
    };
    if next == "model_review" {
        to_review(&mut tx, id, viewer.id, &model, None).await?;
    } else {
        move_to(&mut tx, id, viewer.id, &model, next).await?;
    }
    if let Some(build) = model.build_id
        && next == "saved"
    {
        crate::builds::resume(&mut tx, build, viewer.id).await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptInput {
    version_id: Uuid,
    asset_count: Option<i32>,
    #[serde(default)]
    requested_assets: Vec<String>,
}

pub(crate) async fn evaluate(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    report: &crate::evaluations::Report,
) -> R<()> {
    let model = lock(conn, id).await?;
    if model.stage != "model_check" || model.agent_id != Some(actor) {
        return Err(E::Conflict(
            "The stage or the evaluator of the model has already changed.",
        ));
    }
    report.post(conn, id, actor, None).await?;
    if report.passed || model.check_returns >= CHECK_RETURNS {
        to_review(conn, id, actor, &model, Some(report)).await
    } else {
        count_return(conn, id).await?;
        move_to(conn, id, actor, &model, "modeling").await
    }
}

/// The model is ready for a person. The project may have them take it at once: always, or when `report`, the check
/// just made, reaches its bar (with a bar the check has passed or sent back by it already). A person can take that back
/// as their own decision.
async fn to_review(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    model: &Locked,
    report: Option<&crate::evaluations::Report>,
) -> R<()> {
    move_to(conn, id, actor, model, "model_review").await?;
    if takes(model, report.map(|r| r.marks())) {
        take(conn, id, actor).await?;
    }
    Ok(())
}

/// Whether the project takes the model without a person, `marks` being the scores of its check.
fn takes(model: &Locked, marks: Option<&[u8]>) -> bool {
    match (model.auto_accept.as_deref(), model.auto_threshold, marks) {
        (Some("always"), ..) => true,
        (Some(rule), Some(threshold), Some(marks)) => {
            crate::evaluations::reaches(marks, threshold, rule == "minimum")
        }
        _ => false,
    }
}

/// Accepts the model at `model_review` as a person would: they can take it back.
async fn take(conn: &mut PgConnection, id: Uuid, actor: Uuid) -> R<()> {
    decide(conn, id, "model_review").await?;
    let reviewed = lock(conn, id).await?;
    move_to(conn, id, actor, &reviewed, "saving").await
}

/// The scores of the check of the model's latest version, if it has been checked.
async fn checked(conn: &mut PgConnection, id: Uuid) -> R<Option<Vec<u8>>> {
    let scores: Option<Option<Value>> = sqlx::query_scalar(
        "SELECT c.report->'scores' FROM comments c
         WHERE c.issue_id = $1 AND c.evaluation AND c.report->>'kind' = 'model'
           AND c.created_at >= (SELECT max(v.created_at) FROM model_versions v
                                WHERE v.issue_id = $1 AND v.stage = 'modeling')
         ORDER BY c.created_at DESC LIMIT 1",
    )
    .bind(id)
    .fetch_optional(conn)
    .await?;
    let marks: Vec<u8> = scores
        .flatten()
        .as_ref()
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|s| s["score"].as_u64())
                .map(|s| s.min(10) as u8)
                .collect()
        })
        .unwrap_or_default();
    Ok(Some(marks).filter(|m| !m.is_empty()))
}

/// Models that waited for a person before the project turned on its auto-accept: a person has the rule take them.
pub async fn accept_waiting(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut tx = app.pool.begin().await?;
    project_exists(&mut tx, ws.id, project).await?;
    let on: Option<bool> = sqlx::query_scalar(
        "SELECT auto_accept IS NOT NULL FROM model_workflows WHERE project_id = $1",
    )
    .bind(project)
    .fetch_optional(&mut *tx)
    .await?;
    if on != Some(true) {
        return Err(E::Conflict(
            "Turn on auto-accept in the 3D model stages first.",
        ));
    }
    let waiting: Vec<Uuid> = sqlx::query_scalar(
        "SELECT md.issue_id FROM models md JOIN issues i ON i.id = md.issue_id
         WHERE i.project_id = $1 AND i.archived_at IS NULL AND md.stage = 'model_review'
         ORDER BY i.number",
    )
    .bind(project)
    .fetch_all(&mut *tx)
    .await?;
    let mut accepted = 0;
    for &id in &waiting {
        let model = lock(&mut tx, id).await?;
        let marks = checked(&mut tx, id).await?;
        if model.stage == "model_review" && takes(&model, marks.as_deref()) {
            take(&mut tx, id, viewer.id).await?;
            accepted += 1;
        }
    }
    tx.commit().await?;
    Ok(Json(
        json!({"accepted": accepted, "waiting": waiting.len()}),
    ))
}

async fn count_return(conn: &mut PgConnection, id: Uuid) -> R<()> {
    sqlx::query("UPDATE models SET check_returns = check_returns + 1 WHERE issue_id = $1")
        .bind(id)
        .execute(conn)
        .await?;
    Ok(())
}

/// How many assets a set gets and which of them the person has named.
async fn order_assets(
    conn: &mut PgConnection,
    id: Uuid,
    count: Option<i32>,
    requested: &[String],
) -> R<()> {
    let count = count
        .filter(|n| (1..=12).contains(n))
        .ok_or(E::Bad("Choose 1 to 12 assets."))?;
    if requested.len() > count as usize {
        return Err(E::Bad("The list has more assets than you chose."));
    }
    let requested = requested
        .iter()
        .map(|item| text(item, 2000, "Describe each asset in up to 2,000 characters."))
        .collect::<R<Vec<_>>>()?;
    sqlx::query("UPDATE models SET asset_count = $2, requested_assets = $3 WHERE issue_id = $1")
        .bind(id)
        .bind(count)
        .bind(requested)
        .execute(conn)
        .await?;
    Ok(())
}

/// A person has looked at the version and takes it. At a check that is for its agent as well.
pub async fn accept(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<AcceptInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    let check = model.stage == "model_check";
    if check {
        model.worker(&ws, &viewer)?;
    } else {
        ws.human()?;
    }
    let (work, next) = match model.stage.as_str() {
        "source_review" => ("finding", "motion_references"),
        "motion_review" => ("motion_references", "animating"),
        "animation_review" => ("animating", "saving_animation"),
        "references_review" if model.is_set && model.variant_of.is_some() => {
            ("references", "assets")
        }
        "references_review" if model.is_set => {
            order_assets(&mut tx, id, input.asset_count, &input.requested_assets).await?;
            ("references", "asset_plan")
        }
        "references_review" if model.is_reference => ("references", "saved"),
        "references_review" => ("references", model.building()),
        "model_check" => ("modeling", "model_review"),
        "model_review" => ("modeling", "saving"),
        _ => return Err(E::Conflict("There is nothing to accept at this stage.")),
    };
    if latest(&mut tx, id, work).await?.map(|(version, _)| version) != Some(input.version_id) {
        return Err(E::Conflict(
            "There is a new version. Look at it before you accept.",
        ));
    }
    if !check {
        decide(&mut tx, id, &model.stage).await?;
    }
    if next == "assets" {
        repeat_assets(&mut tx, &ws, viewer.id, (id, &model)).await?;
    }
    if check {
        to_review(&mut tx, id, viewer.id, &model, None).await?;
    } else {
        move_to(&mut tx, id, viewer.id, &model, next).await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Target {
    Task,
    Model,
    Set,
    Animation,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnInput {
    into: Target,
    /// What to do by the references; goes before the old description.
    #[serde(default)]
    description: String,
    /// Where a task goes; the backlog without it.
    status_id: Option<Uuid>,
    /// Only for a set.
    asset_count: Option<i32>,
    #[serde(default)]
    requested_assets: Vec<String>,
}

/// Accepted references become something to do, under the same number and with the same files and discussion.
pub async fn turn(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<TurnInput>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    if !model.is_reference || model.stage != "saved" {
        return Err(E::Conflict(
            "Only an accepted reference can be turned into something else.",
        ));
    }
    let words = input.description.trim();
    if words.is_empty() && input.into == Target::Task {
        return Err(E::Bad("Describe what to do with the reference."));
    }
    if words.is_empty() && input.into == Target::Animation {
        return Err(E::Bad(
            "Describe which model to find and how it should move.",
        ));
    }
    if input.into != Target::Task {
        set_up(&mut tx, ws.id, model.project_id, false).await?;
    }
    // A task has no versions: the accepted one becomes a part of its text.
    let pictures: Option<String> = if input.into == Target::Task {
        sqlx::query_scalar(
            "SELECT body FROM model_versions WHERE issue_id = $1 AND stage = 'references'
             ORDER BY number DESC LIMIT 1",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
    } else {
        None
    };
    let brief = model.description.trim();
    let mut description = words.to_owned();
    for (title, part) in [
        ("References", pictures.as_deref().unwrap_or("")),
        ("Reference description", brief),
    ] {
        if part.is_empty() {
            continue;
        }
        if !description.is_empty() {
            description.push_str(&format!("\n\n## {title}\n\n"));
        }
        description.push_str(part);
    }
    sqlx::query("UPDATE issues SET description = $2 WHERE id = $1")
        .bind(id)
        .bind(issues::clean_description(description)?)
        .execute(&mut *tx)
        .await?;
    if input.into == Target::Task {
        sqlx::query("DELETE FROM models WHERE issue_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        issues::reopen(&mut tx, ws.id, id, viewer.id, input.status_id).await?;
    } else {
        sqlx::query(
            "UPDATE models SET is_reference = false, is_set = $2, is_animation = $3 WHERE issue_id = $1",
        )
        .bind(id)
        .bind(input.into == Target::Set)
        .bind(input.into == Target::Animation)
        .execute(&mut *tx)
        .await?;
        // Undo leads where an ordinary one of the kind would have been decided on.
        let (review, next) = match input.into {
            Target::Animation => ("idea", "finding"),
            Target::Set => ("references_review", "asset_plan"),
            _ => ("references_review", model.building()),
        };
        if input.into == Target::Set {
            order_assets(&mut tx, id, input.asset_count, &input.requested_assets).await?;
        }
        decide(&mut tx, id, review).await?;
        move_to(&mut tx, id, viewer.id, &model, next).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct ReturnInput {
    comment: String,
}

/// The references or the model go back with what to change. A check by an agent does it only so many times in a row. Whoever
/// saves an accepted model can send it back too: what is wrong with it may show only in the project.
pub async fn send_back(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<ReturnInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    let check = model.stage == "model_check";
    let saving = ["saving", "saving_animation"].contains(&model.stage.as_str());
    if check || saving {
        model.worker(&ws, &viewer)?;
    } else {
        ws.human()?;
    }
    let next = match model.stage.as_str() {
        "source_review" => "finding",
        "motion_review" => "motion_references",
        "animation_review" | "saving_animation" => "animating",
        "references_review" => "references",
        "model_check" => "modeling",
        "model_review" | "saving" => model.building(),
        _ => return Err(E::Conflict("There is nothing to send back at this stage.")),
    };
    if check && ws.role == Role::App {
        if model.check_returns >= CHECK_RETURNS {
            return Err(E::Conflict(
                "The evaluator has already sent the model back twice. Hand it to a person and write the remaining notes in a comment.",
            ));
        }
        count_return(&mut tx, id).await?;
    } else if !check {
        // Undo leads to a review, where a person can accept the same version again.
        let review = match model.stage.as_str() {
            "saving" => "model_review",
            "saving_animation" => "animation_review",
            stage => stage,
        };
        decide(&mut tx, id, review).await?;
    }
    if saving && ws.role != Role::App {
        // The agent must not go on saving what the person no longer wants.
        sqlx::query("UPDATE models SET undone_at = now() WHERE issue_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    // Of the same moment as the new stage: the tray app knows by that the run of the stage answers this comment.
    comments::insert(&mut tx, id, viewer.id, &input.comment, None, Ask::Nothing).await?;
    move_to(&mut tx, id, viewer.id, &model, next).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
pub struct UndoInput {
    /// Where the person was told they would get: an agent may have moved the model meanwhile.
    to: String,
}

/// A person takes back their last decision. An agent that has started on it since is stopped by the tray app.
pub async fn undo(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<UndoInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = model_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let model = lock(&mut tx, id).await?;
    if model.undo_to.as_ref() != Some(&input.to) {
        return Err(E::Conflict(
            "The 3D model is already at another stage. Refresh the page.",
        ));
    }
    sqlx::query("UPDATE models SET undone_at = now() WHERE issue_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    move_to(&mut tx, id, viewer.id, &model, &input.to).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_agents_with_an_image_tool_draw() {
        for name in ["Codex", "antigravity", "Codex on a laptop"] {
            assert!(draws(name), "{name}");
        }
        for name in ["Claude", "Codexer", ""] {
            assert!(!draws(name), "{name}");
        }
    }

    #[test]
    fn a_version_has_all_it_is_judged_by() {
        let files = |names: &[(&str, &str)]| {
            names
                .iter()
                .map(|(name, content)| (name.to_string(), content.to_string()))
                .collect::<Vec<_>>()
        };
        let sheet = ("sheet.png", "image/png");
        let turntable = ("turntable.mp4", "video/mp4");
        let source = ("Barrel.BLEND", "application/octet-stream");
        for stage in ["finding", "motion_references"] {
            assert!(lacks(stage, false, &files(&[turntable])).is_some());
            assert!(lacks(stage, false, &files(&[sheet])).is_none());
        }
        assert!(lacks("animating", false, &files(&[source, sheet])).is_some());
        assert!(lacks("animating", false, &files(&[turntable])).is_some());
        assert!(lacks("animating", false, &files(&[source, turntable])).is_none());
        assert!(lacks("references", false, &files(&[])).is_some());
        assert!(lacks("references", false, &files(&[sheet])).is_none());
        assert!(lacks("modeling", false, &files(&[sheet, turntable])).is_some());
        assert!(lacks("modeling", false, &files(&[sheet, source])).is_some());
        assert!(lacks("modeling", true, &files(&[sheet, source])).is_none());
        assert!(lacks("modeling", true, &files(&[sheet])).is_some());
        assert!(lacks("modeling", false, &files(&[turntable, source])).is_some());
        assert!(lacks("modeling", false, &files(&[sheet, turntable, source])).is_none());
    }
}
