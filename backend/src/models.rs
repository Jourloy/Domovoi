//! 3D models: issues that go through fixed stages instead of statuses. The lead writes the model up, the artist makes
//! references, a person accepts them, the modeller builds the model by them in Blender, a person accepts that too, and the
//! same agent saves the model in the project. Who that is says the team (`roles.rs`), through `model_hand` in the database:
//! a stage nobody in the team is for is left out, and what cannot do without somebody asks the person for an agent. A stage
//! moves only by the actions here, and a person can take back their last decision.

use crate::{
    App, E, J, P, Q, R, User,
    archive::ISSUE_DELETES,
    auth::{Role, Viewer, Ws, access, bearer, sha256_hex},
    comments::{self, Ask},
    evaluations::Report,
    issues::{self, BLOCKED_JSON, Changes, IssueBrief, ProjectRef, choice, record},
    present,
    requests::REQUESTS_JSON,
    roles::AutoAccept,
    stage_files::{self, StageFile},
    text,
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
/// The stages that end with a version.
const MADE: [&str; 6] = [
    "brief",
    "references",
    "modeling",
    "finding",
    "motion_references",
    "animating",
];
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
                   FROM users mu WHERE mu.id = md.agent_id) END)
     FROM models md WHERE md.issue_id = i.id)";

/// Where a person can take the model `md` back to: the last decision of theirs.
const UNDO: &str = "CASE WHEN md.stage = 'idea' OR (md.is_set AND md.stage IN ('assets','saved')) THEN NULL
                         WHEN md.stage IN ('references_review','source_review') THEN
                             CASE WHEN md.set_id IS NULL THEN 'idea' END
                         WHEN md.stage = 'model_review' THEN CASE
                             WHEN EXISTS (SELECT 1 FROM model_versions v WHERE v.issue_id = md.issue_id
                                          AND v.stage = 'references') THEN 'references_review'
                             WHEN md.set_id IS NULL THEN 'idea' END
                         WHEN md.stage = 'motion_review' THEN 'source_review'
                         WHEN md.stage = 'animation_review' THEN CASE
                             WHEN EXISTS (SELECT 1 FROM model_versions v WHERE v.issue_id = md.issue_id
                                          AND v.stage = 'motion_references') THEN 'motion_review' ELSE 'source_review' END
                         ELSE md.sent_from END";

/* ---------- Who does the work ---------- */

/// Somebody to make parts of models: an agent of the modeller's role, on a model of its own.
#[derive(Serialize, Deserialize)]
pub struct Worker {
    number: i32,
    assignee: User,
    model: String,
}

/// The agents of the modeller in the project of the issue `i`.
const WORKERS: &str =
    "SELECT x.n::int AS number, u.id, u.name, u.kind, COALESCE(x.hand ->> 'model', '') AS model
    FROM skilled_role(i.workspace_id, i.project_id, 'modeller') r,
         jsonb_array_elements(r.hands) WITH ORDINALITY AS x(hand, n)
         JOIN users u ON u.id = (x.hand ->> 'agentId')::uuid";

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

/// The team has changed, or the agent chosen for a model (`only`): stages go to whoever does them now. A new agent starts
/// anew what waits there; work already split goes on, and only the parts of those who left are given away.
pub(crate) async fn rehand(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    only: Option<Uuid>,
) -> R<()> {
    let changed: Vec<(Uuid, String, Option<Uuid>, Option<Uuid>)> = sqlx::query_as(
        "WITH now AS (
             SELECT md.issue_id, md.agent_id AS old, h.agent, h.model, h.role
             FROM models md JOIN issues i ON i.id = md.issue_id LEFT JOIN LATERAL model_hand(i.id, md.stage) h ON true
             WHERE i.workspace_id = $1 AND ($2::uuid IS NULL OR i.id = $2) AND md.build_id IS NULL
               AND md.stage NOT IN ('idea', 'assets', 'saved')
               AND (md.agent_id, md.agent_model, md.role_id) IS DISTINCT FROM (h.agent, h.model, h.role)
             ORDER BY i.number FOR UPDATE OF md)
         UPDATE models md SET agent_id = now.agent, agent_model = now.model, role_id = now.role FROM now
         WHERE md.issue_id = now.issue_id RETURNING md.issue_id, md.stage, now.old, now.agent",
    )
    .bind(workspace)
    .bind(only)
    .fetch_all(&mut *conn)
    .await?;
    for (id, stage, old, agent) in changed {
        if old == agent || stage == "parts" {
            continue;
        }
        sqlx::query("UPDATE models SET stage_at = now() WHERE issue_id = $1")
            .bind(id)
            .execute(&mut *conn)
            .await?;
        if let Some(agent) = agent {
            issues::reassigned(conn, id, actor, old, agent).await?;
        }
    }
    let parts: Vec<(Uuid, i32, Option<Uuid>, i32, Uuid, String)> = sqlx::query_as(&format!(
        "SELECT x.issue_id, x.number, x.assignee_id, w.number, w.id, w.model
         FROM model_parts x JOIN models md ON md.issue_id = x.issue_id AND md.stage = 'parts'
         JOIN issues i ON i.id = x.issue_id
         JOIN LATERAL ({WORKERS}) w ON w.number = LEAST(x.worker, (SELECT max(m.number) FROM ({WORKERS}) m))
         WHERE i.workspace_id = $1 AND ($2::uuid IS NULL OR i.id = $2) AND x.done_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM ({WORKERS}) o WHERE o.id = x.assignee_id)
         ORDER BY x.issue_id, x.number FOR UPDATE OF md"
    ))
    .bind(workspace)
    .bind(only)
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
    /// The shared references of the set, shown with each of its models.
    of_set: bool,
}

/// A part of the model, made apart from the others by a worker of the plan.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    number: i32,
    worker: i32,
    assignee: Option<User>,
    /// What the agent runs on, like `Model::agent_model`.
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
    /// What the agent of the stage runs on; empty is what is set for the agent itself.
    agent_model: String,
    /// The role the agent does the stage in.
    #[sqlx(json(nullable))]
    role: Option<Value>,
    /// The agent a person has chosen to make it.
    #[sqlx(json(nullable))]
    performer: Option<User>,
    /// What the owner has told the role.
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
    /// What it waits for: agents do not take it until each of these is completed or canceled.
    #[sqlx(json)]
    blocked_by: Vec<IssueBrief>,
    /// The issue it was asked for by another role.
    requested_for: Option<String>,
    /// What its agents have asked other roles for; empty in a list.
    #[sqlx(json)]
    requests: Vec<Value>,
    comment_count: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    /// Only for an archived model: when it is deleted (`archive.rs`).
    deletes_at: Option<DateTime<Utc>>,
    /// Newest first.
    #[sqlx(skip)]
    versions: Vec<Version>,
    /// Of the role, like the instructions.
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
    /// The version that waits for a person's decision.
    review_id: Option<Uuid>,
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
                ({MODEL_JSON} ->> 'assignee')::json AS assignee, COALESCE(md.agent_model, '') AS agent_model,
                CASE WHEN s.id IS NOT NULL THEN json_build_object('id', COALESCE(s.base_id, s.id), 'name', s.name, 'skill', s.skill) END AS role,
                (SELECT json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) FROM users u WHERE u.id = md.performer_id) AS performer,
                {} AS instructions, {UNDO} AS undo_to, md.undone_at,
                COALESCE((SELECT json_agg(json_build_object('number', x.number, 'worker', x.worker, 'assignee',
                        CASE WHEN u.id IS NULL THEN NULL
                             ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END,
                        'model', x.model, 'title', x.title, 'task', {}, 'result', {}, 'doneAt', x.done_at)
                        ORDER BY x.number)
                    FROM model_parts x LEFT JOIN users u ON u.id = x.assignee_id
                    WHERE x.issue_id = i.id), '[]') AS parts,
                json_build_object('id', c.id, 'name', c.name, 'kind', c.kind) AS creator, i.question_id,
                {BLOCKED_JSON} AS blocked_by,
                (SELECT t.key || '-' || parent.number FROM role_requests q JOIN issues parent ON parent.id = q.issue_id
                 WHERE q.id = i.request_id) AS requested_for,
                {} AS requests,
                (SELECT count(*) FROM comments x WHERE x.issue_id = i.id) AS comment_count,
                i.created_at, i.updated_at, {ISSUE_DELETES} AS deletes_at
         FROM models md
         JOIN issues i ON i.id = md.issue_id
         JOIN workspaces t ON t.id = i.workspace_id
         JOIN projects p ON p.id = i.project_id
         JOIN users c ON c.id = i.creator_id
         LEFT JOIN roles s ON s.id = md.role_id
         WHERE i.workspace_id = $1",
        if full { "md.requested_assets" } else { "'{}'::text[]" },
        long("i.description"),
        long("COALESCE(s.instructions, '')"),
        long("x.task"),
        long("COALESCE(x.result, '')"),
        if full {
            format!("COALESCE({REQUESTS_JSON}, '[]')")
        } else {
            "'[]'::json".into()
        },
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
                x.body, x.created_at, x.issue_id <> $1 AS of_set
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
            "SELECT t.key || '-' || i.number AS identifier, i.title, m.stage, i.question_id,
                    (SELECT v.id FROM model_versions v WHERE v.issue_id = i.id AND v.stage = CASE m.stage
                         WHEN 'references_review' THEN 'references' WHEN 'model_review' THEN 'modeling' END
                     ORDER BY v.number DESC LIMIT 1) AS review_id
             FROM models m JOIN issues i ON i.id = m.issue_id JOIN workspaces t ON t.id = i.workspace_id
             WHERE m.set_id = $1 ORDER BY i.number",
        )
        .bind(id)
        .fetch_all(&app.pool)
        .await?;
    }
    model.files = stage_files::of_model(app, id).await?;
    if model.stage == "planning" {
        let (workers,): (sqlx::types::Json<Vec<Worker>>,) = sqlx::query_as(&format!(
            "SELECT COALESCE(json_agg(json_build_object('number', w.number, 'model', w.model, 'assignee',
                        json_build_object('id', w.id, 'name', w.name, 'kind', w.kind)) ORDER BY w.number), '[]')
             FROM issues i, LATERAL ({WORKERS}) w WHERE i.id = $1"
        ))
        .bind(id)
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
    /// The agent that makes it: draws the references or builds the model. Without it the team does.
    performer_id: Option<Uuid>,
    /// Only for a set; may also be given when its style is accepted.
    asset_count: Option<i32>,
    #[serde(default)]
    requested_assets: Vec<String>,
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
             WHERE k.key_hash = $1
             UNION ALL
             SELECT m.user_id FROM assistants a JOIN members m ON m.user_id = a.invited_by AND m.workspace_id = $2
             WHERE a.key_hash = $1",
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

/// The agent may be chosen to make the model, or to draw the references.
async fn performs(
    conn: &mut PgConnection,
    workspace: Uuid,
    agent: Option<Uuid>,
    is_reference: bool,
) -> R<()> {
    if let Some(agent) = agent
        && !draws(&agent_name(conn, workspace, agent).await?)
        && is_reference
    {
        return Err(E::Bad(
            "Only Codex and Antigravity (Gemini) draw references.",
        ));
    }
    Ok(())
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
    performs(&mut tx, ws.id, input.performer_id, input.is_reference).await?;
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
        "INSERT INTO models (issue_id, is_animation, is_set, is_reference, performer_id) VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(input.is_animation)
    .bind(input.is_set)
    .bind(input.is_reference)
    .bind(input.performer_id)
    .execute(&mut *tx)
    .await?;
    if input.is_set && input.asset_count.is_some() {
        order_assets(&mut tx, id, input.asset_count, &input.requested_assets).await?;
    }
    if by_agent {
        sqlx::query("UPDATE issues SET description = $2 WHERE id = $1")
            .bind(id)
            .bind(description)
            .execute(&mut *tx)
            .await?;
        start_work(&mut tx, id, viewer.id).await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchInput {
    title: Option<String>,
    description: Option<String>,
    #[serde(default, deserialize_with = "present")]
    performer_id: Option<Option<Uuid>>,
    /// With `requested_assets`, only before the assets of the set are planned.
    asset_count: Option<i32>,
    #[serde(default)]
    requested_assets: Vec<String>,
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
    let model = lock(&mut tx, id).await?;
    sqlx::query(
        "UPDATE issues SET title = COALESCE($2, title), description = COALESCE($3, description) WHERE id = $1",
    )
    .bind(id)
    .bind(input.title.as_deref().map(issues::clean_title).transpose()?)
    .bind(input.description.map(issues::clean_description).transpose()?)
    .execute(&mut *tx)
    .await?;
    if let Some(agent) = input.performer_id {
        performs(&mut tx, ws.id, agent, model.is_reference).await?;
        sqlx::query("UPDATE models SET performer_id = $2 WHERE issue_id = $1")
            .bind(id)
            .bind(agent)
            .execute(&mut *tx)
            .await?;
        rehand(&mut tx, ws.id, viewer.id, Some(id)).await?;
    }
    if input.asset_count.is_some() {
        if !model.is_set
            || !["idea", "brief", "references", "references_review"].contains(&model.stage.as_str())
        {
            return Err(E::Conflict("The assets of the set are already planned."));
        }
        order_assets(&mut tx, id, input.asset_count, &input.requested_assets).await?;
    }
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
    /// Another role has asked for it (`requests.rs`).
    requested: bool,
    asset_count: Option<i32>,
    requested_assets: Vec<String>,
    workspace_id: Uuid,
    project_id: Uuid,
    creator_id: Uuid,
    stage: String,
    stage_at: DateTime<Utc>,
    description: String,
    /// The agent the stage belongs to, if it is a stage of an agent.
    agent_id: Option<Uuid>,
    /// Whether the team has an artist, somebody to split the work and make the parts, and somebody to check the model.
    draws: bool,
    plans: bool,
    checks: bool,
    /// Whether the lead writes the model up first: an app before the team would leave it standing there.
    briefs: bool,
    check_returns: i32,
    undo_to: Option<String>,
}

async fn lock(conn: &mut PgConnection, id: Uuid) -> R<Locked> {
    sqlx::query_as(&format!(
        "SELECT md.stage, md.stage_at, md.build_id, md.is_animation, i.description,
                md.is_set, md.is_reference, md.set_id, md.variant_of, i.request_id IS NOT NULL AS requested, md.asset_count, i.workspace_id,
                md.requested_assets, i.project_id, i.creator_id,
                CASE WHEN md.build_id IS NULL THEN md.agent_id ELSE
                     (SELECT CASE WHEN md.stage = 'references' THEN b.model_artist_id ELSE COALESCE(b.modeler_id, b.assignee_id) END
                      FROM project_builds b WHERE b.issue_id = md.build_id) END AS agent_id,
                md.check_returns, {UNDO} AS undo_to,
                skilled(i.workspace_id, i.project_id, 'artist') IS NOT NULL AS draws,
                md.performer_id IS NULL AND skilled(i.workspace_id, i.project_id, 'lead') IS NOT NULL AND EXISTS (
                    SELECT 1 FROM skilled_role(i.workspace_id, i.project_id, 'modeller') r
                    WHERE jsonb_array_length(r.hands) > 1) AS plans,
                skilled(i.workspace_id, i.project_id, 'checker') IS NOT NULL AS checks,
                skilled(i.workspace_id, i.project_id, 'lead') IS NOT NULL AND EXISTS (
                    SELECT 1 FROM computers c WHERE c.workspace_id = i.workspace_id AND works_on(i.project_id, c.id)
                      AND (c.report ->> 'team')::boolean) AS briefs
         FROM models md JOIN issues i ON i.id = md.issue_id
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
        if self.plans && self.set_id.is_none() && !self.requested {
            "planning"
        } else {
            "modeling"
        }
    }

    /// Where the work goes once it is written up.
    fn written(&self) -> &'static str {
        if self.is_animation {
            "finding"
        } else if self.is_reference || self.draws {
            "references"
        } else if self.is_set {
            "asset_plan"
        } else {
            self.building()
        }
    }

    /// The version a review is of, and where the model goes when it is accepted.
    fn reviewed(&self) -> Option<(&'static str, &'static str)> {
        Some(match self.stage.as_str() {
            "source_review" if self.draws => ("finding", "motion_references"),
            "source_review" => ("finding", "animating"),
            "motion_review" => ("motion_references", "animating"),
            "animation_review" => ("animating", "saving_animation"),
            "references_review" if self.is_set && self.variant_of.is_some() => {
                ("references", "assets")
            }
            "references_review" if self.is_set => ("references", "asset_plan"),
            "references_review" if self.is_reference => ("references", "saved"),
            "references_review" => ("references", self.building()),
            "model_check" => ("modeling", "model_review"),
            "model_review" => ("modeling", "saving"),
            _ => return None,
        })
    }
}

/// Who would do a stage of the model.
async fn hand(conn: &mut PgConnection, id: Uuid, stage: &str) -> R<Option<Uuid>> {
    Ok(sqlx::query_scalar("SELECT agent FROM model_hand($1, $2)")
        .bind(id)
        .bind(stage)
        .fetch_optional(conn)
        .await?)
}

/// The description is ready: the lead writes the model up, unless it would do so for itself. What nobody in the team can
/// do is asked of the person here, before any work begins.
async fn start_work(conn: &mut PgConnection, id: Uuid, actor: Uuid) -> R<()> {
    let model = lock(conn, id).await?;
    let made = match () {
        () if model.is_reference => "references",
        () if model.is_animation => "animating",
        () => "modeling",
    };
    if hand(conn, id, made).await?.is_none() {
        return Err(E::Conflict(if model.is_reference {
            "The team has no artist. Choose who draws the references."
        } else {
            "The team has no 3D modeler. Choose who makes the model."
        }));
    }
    if model.is_set && !model.draws {
        if model.variant_of.is_some() {
            return Err(E::Conflict(
                "A variant needs new references. Add an artist to the team first.",
            ));
        }
        if model.asset_count.is_none() {
            return Err(E::Conflict(
                "The team has no artist, so there will be no references to look at. Choose now how many assets the set needs.",
            ));
        }
    }
    decide(conn, id, "idea").await?;
    let next = model.written();
    let lead = hand(conn, id, "brief").await?;
    let writes = model.briefs
        && !model.requested // whoever asks writes it up
        && !model.is_animation
        && model.variant_of.is_none()
        && lead != hand(conn, id, next).await?;
    move_to(conn, id, actor, &model, if writes { "brief" } else { next }).await
}

/// Another role has asked for the issue: it is a reference, a model or an animation, and the work on it starts at once.
pub(crate) async fn requested(conn: &mut PgConnection, id: Uuid, actor: Uuid, kind: &str) -> R<()> {
    sqlx::query("INSERT INTO models (issue_id, is_reference, is_animation) VALUES ($1, $2, $3)")
        .bind(id)
        .bind(kind == "reference")
        .bind(kind == "animation")
        .execute(&mut *conn)
        .await?;
    start_work(conn, id, actor).await
}

/// Whoever has asked for it wants it changed.
pub(crate) async fn redo(conn: &mut PgConnection, id: Uuid, actor: Uuid) -> R<()> {
    let model = lock(conn, id).await?;
    let (review, next) = match () {
        () if model.is_reference => ("references_review", "references"),
        () if model.is_animation => ("animation_review", "animating"),
        () => ("model_review", "modeling"),
    };
    decide(conn, id, review).await?;
    move_to(conn, id, actor, &model, next).await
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
    sqlx::query(
        "UPDATE models SET stage = $2, stage_at = now(), (agent_id, agent_model, role_id) =
             (SELECT h.agent, h.model, h.role FROM model_hand($1, $2) h) WHERE issue_id = $1",
    )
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
        None if latest(conn, set, "references").await?.is_none() => "idea",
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
    } else if !["animating", "brief"].contains(&stage) && !media("image/") {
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

/// The agent of the stage shows its work: a brief, references, or the model with its turntable, animations and pictures.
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

/// One transaction starts every asset, with the same accepted references and human reviewer.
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
        start_asset(&mut tx, viewer.id, (id, &set), title, description, None).await?;
    }
    move_to(&mut tx, id, viewer.id, &set, "assets").await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// A model of the set is drawn on its own first, if the team has an artist, and goes to its builder.
async fn start_asset(
    conn: &mut PgConnection,
    actor: Uuid,
    (id, set): (Uuid, &Locked),
    title: String,
    description: String,
    variant_of: Option<Uuid>,
) -> R<()> {
    let child = issues::insert_issue(
        conn,
        set.workspace_id,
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
        "INSERT INTO models (issue_id, set_id, variant_of, performer_id)
         SELECT $1, $2, $3, performer_id FROM models WHERE issue_id = $2",
    )
    .bind(child)
    .bind(id)
    .bind(variant_of)
    .execute(&mut *conn)
    .await?;
    let model = lock(conn, child).await?;
    let first = if model.draws {
        "references"
    } else {
        "modeling"
    };
    set_stage(conn, child, actor, &model, first).await
}

/// The assets of a variant are those of the original: nobody chooses them again.
async fn repeat_assets(conn: &mut PgConnection, actor: Uuid, (id, set): (Uuid, &Locked)) -> R<()> {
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
        start_asset(conn, actor, set, title, description, Some(original)).await?;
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
    start_work(&mut tx, id, viewer.id).await?;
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
        let made = sqlx::query(&format!(
            "INSERT INTO model_parts (issue_id, number, worker, assignee_id, model, title, task)
             SELECT i.id, $2, w.number, w.id, w.model, $4, $5
             FROM issues i, LATERAL ({WORKERS}) w WHERE i.id = $1 AND w.number = $3"
        ))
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
    if model.stage == "idea" {
        ws.human()?;
        described(&model.description, model.is_animation, model.is_reference)?;
        start_work(&mut tx, id, viewer.id).await?;
        tx.commit().await?;
        return answer(&app, &ws, id).await;
    }
    let next = match model.stage.as_str() {
        stage if MADE.contains(&stage) => {
            model.worker(&ws, &viewer)?;
            // What was sent back has to be done anew.
            let made = latest(&mut tx, id, stage).await?;
            if made.is_none_or(|(_, at)| at < model.stage_at) {
                return Err(E::Conflict("Upload a new version first."));
            }
            match stage {
                "brief" => model.written(),
                "finding" => "source_review",
                "motion_references" => "motion_review",
                "animating" => "animation_review",
                "references" if model.build_id.is_some() => "modeling",
                // The person has accepted the look of the whole set. They judge a drawing of one asset only after asking
                // for another one.
                "references" if model.set_id.is_some() && model.undo_to.is_none() => "modeling",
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
    if next.ends_with("_review") {
        to_review(&mut tx, id, viewer.id, &model, next, None).await?;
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
    report: &Report,
) -> R<()> {
    let model = lock(conn, id).await?;
    if model.stage != "model_check" || model.agent_id != Some(actor) {
        return Err(E::Conflict(
            "The stage or the evaluator of the model has already changed.",
        ));
    }
    report.post(conn, id, actor, None).await?;
    if report.passed || model.check_returns >= CHECK_RETURNS {
        to_review(conn, id, actor, &model, "model_review", Some(report)).await
    } else {
        count_return(conn, id).await?;
        move_to(conn, id, actor, &model, "modeling").await
    }
}

/// The work is ready for a person. Whoever's role made it may have them take it at once: always, or when `report`, the
/// check just made, reaches its bar (with a bar the check has passed or sent back by it already). A person can take that
/// back as their own decision.
async fn to_review(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    model: &Locked,
    review: &str,
    report: Option<&Report>,
) -> R<()> {
    move_to(conn, id, actor, model, review).await?;
    let model = lock(conn, id).await?;
    if takes(conn, id, &model, report.map(|r| r.marks())).await? {
        pass(conn, id, actor, &model).await?;
    }
    Ok(())
}

/// When a review of what the stage `work` has made passes by itself, as the role of whoever made it says. The work of an
/// agent a person has chosen for the model is accepted by a person, even if that agent has a hand in the role too.
pub(crate) async fn acceptance(
    conn: &mut PgConnection,
    id: Uuid,
    work: &str,
) -> R<Option<AutoAccept>> {
    Ok(sqlx::query_as(
        "SELECT r.auto_accept AS rule, round(r.auto_threshold::numeric, 1)::float8 AS threshold FROM model_hand($1, $2) h JOIN roles r ON r.id = h.role
         WHERE r.auto_accept IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM models md WHERE md.issue_id = $1 AND md.performer_id = h.agent
               AND ($2 IN ('modeling', 'animating') OR md.is_reference AND $2 = 'references'))",
    )
    .bind(id)
    .bind(work)
    .fetch_optional(conn)
    .await?)
}

/// Whether the review passes without a person, `marks` being the scores of the check.
async fn takes(conn: &mut PgConnection, id: Uuid, model: &Locked, marks: Option<&[u8]>) -> R<bool> {
    let Some((work, next)) = model.reviewed() else {
        return Ok(false);
    };
    // Only a person says how many assets a set needs, and which model of the project is to be animated.
    if work == "finding" || next == "asset_plan" && model.asset_count.is_none() {
        return Ok(false);
    }
    // Whoever has asked for it judges the drawings by the result.
    if model.requested && ["references", "motion_references"].contains(&work) {
        return Ok(true);
    }
    let Some(accept) = acceptance(conn, id, work).await? else {
        return Ok(false);
    };
    Ok(match (accept.threshold, marks) {
        (None, _) => true,
        (Some(bar), Some(marks)) => {
            crate::evaluations::reaches(marks, bar as f32, accept.rule == "minimum")
        }
        _ => false,
    })
}

/// Accepts what is at the review as a person would: they can take it back.
async fn pass(conn: &mut PgConnection, id: Uuid, actor: Uuid, model: &Locked) -> R<()> {
    let Some((_, next)) = model.reviewed() else {
        return Ok(());
    };
    decide(conn, id, &model.stage).await?;
    if next == "assets" {
        repeat_assets(conn, actor, (id, model)).await?;
    }
    move_to(conn, id, actor, model, next).await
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

/// What waited for a person before its role was told to go on by itself: a person has the rule take it.
pub async fn accept_waiting(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, role)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let waiting: Vec<Uuid> = sqlx::query_scalar(
        "SELECT md.issue_id FROM models md JOIN issues i ON i.id = md.issue_id JOIN projects p ON p.id = i.project_id
         WHERE i.workspace_id = $1 AND i.archived_at IS NULL AND p.archived_at IS NULL AND md.build_id IS NULL
           AND $2 = (SELECT h.role FROM model_hand(i.id, CASE md.stage WHEN 'references_review' THEN 'references'
                         WHEN 'motion_review' THEN 'motion_references' WHEN 'model_review' THEN 'modeling'
                         WHEN 'animation_review' THEN 'animating' END) h)
         ORDER BY i.number",
    )
    .bind(ws.id)
    .bind(role)
    .fetch_all(&mut *tx)
    .await?;
    let mut accepted = 0;
    for &id in &waiting {
        let model = lock(&mut tx, id).await?;
        let marks = if model.stage == "model_review" {
            checked(&mut tx, id).await?
        } else {
            None
        };
        if takes(&mut tx, id, &model, marks.as_deref()).await? {
            pass(&mut tx, id, viewer.id, &model).await?;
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
    let (work, next) = model
        .reviewed()
        .ok_or(E::Conflict("There is nothing to accept at this stage."))?;
    if next == "asset_plan" && (input.asset_count.is_some() || model.asset_count.is_none()) {
        order_assets(&mut tx, id, input.asset_count, &input.requested_assets).await?;
    }
    if latest(&mut tx, id, work).await?.map(|(version, _)| version) != Some(input.version_id) {
        return Err(E::Conflict(
            "There is a new version. Look at it before you accept.",
        ));
    }
    if check {
        to_review(&mut tx, id, viewer.id, &model, next, None).await?;
    } else {
        pass(&mut tx, id, viewer.id, &model).await?;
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
    /// Who makes the model, the set or the animation, as when it is created.
    performer_id: Option<Uuid>,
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
        performs(&mut tx, ws.id, input.performer_id, false).await?;
        sqlx::query(
            "UPDATE models SET is_reference = false, is_set = $2, is_animation = $3, performer_id = $4 WHERE issue_id = $1",
        )
        .bind(id)
        .bind(input.into == Target::Set)
        .bind(input.into == Target::Animation)
        .bind(input.performer_id)
        .execute(&mut *tx)
        .await?;
        let model = lock(&mut tx, id).await?;
        let made = if model.is_animation {
            "animating"
        } else {
            "modeling"
        };
        if hand(&mut tx, id, made).await?.is_none() {
            return Err(E::Conflict(
                "The team has no 3D modeler. Choose who makes the model.",
            ));
        }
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
/// saves an accepted model can send it back too: what is wrong with it may show only in the project. A person can do so after
/// it is saved as well, above all when nobody has looked at it: its role or the build of the project took it at once.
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
    let saved = model.stage == "saved" && !model.is_set && !model.is_reference;
    let next = match model.stage.as_str() {
        "saved" if saved && model.is_animation => "animating",
        "saved" if saved && model.build_id.is_some() => "modeling",
        "saved" if saved => model.building(),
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
    } else if !check && model.build_id.is_none() {
        // Undo leads to a review, where a person can accept the same version again.
        let review = match model.stage.as_str() {
            "saving" => "model_review",
            "saving_animation" => "animation_review",
            "saved" if model.is_animation => "animation_review",
            "saved" => "model_review",
            stage => stage,
        };
        decide(&mut tx, id, review).await?;
    }
    if (saving || saved) && ws.role != Role::App {
        // The agent must not go on saving what the person no longer wants, nor finish the run that has saved it.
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
