//! How agents work in a workspace: which of them take issues, how and how many at once, and the path an issue takes from
//! status to status, which follows from the statuses and the team. Owners set it on the site, the tray app follows it and reports what its computer has got. Folders and
//! paths stay in the app.

use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, access},
    computers, pauses, roles, shipments,
    statuses::{self, Status},
    text,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::collections::HashMap;
use uuid::Uuid;

/// The app reports at least once a minute: a computer silent for longer than this is away.
pub const AWAY: &str = "150 seconds";

/// One step of the way of an issue through the statuses: in `status_id` the lead grooms it (`groom`), whoever it is for
/// works on it (`work`) or the checker scores it (`review`), then it moves on.
#[derive(Clone, PartialEq, FromRow)]
struct Step {
    kind: String,
    status_id: Uuid,
    /// Work: where the app moves the issue as the agent starts; `None` — it stays.
    progress_id: Option<Uuid>,
    to_id: Uuid,
    /// Review: where work below the checker's bar goes.
    return_id: Option<Uuid>,
}

impl Step {
    /// Whom of the team (`roles.rs`) the step is for.
    fn who(&self) -> &'static str {
        match self.kind.as_str() {
            "groom" => "lead",
            "work" => "performer",
            _ => "checker",
        }
    }
}

/// The way issues go in a workspace nobody has changed anything in: by the statuses it came with, and where one of them is
/// gone, by the first or the last one of its type. Work is taken only from the statuses of agents: what is written up or
/// sent back to nobody waits in Todo until a person gives it to one.
fn usual(statuses: &[Status]) -> Vec<Step> {
    let of = |kind: &'static str| {
        statuses
            .iter()
            .filter(move |s| s.kind == kind && s.agent_id.is_none())
    };
    let named = |name: &str, kind| {
        of(kind)
            .find(|s| s.name.eq_ignore_ascii_case(name))
            .or_else(|| of(kind).next())
            .map(|s| s.id)
    };
    let (Some(todo), Some(done)) = (named("Todo", "unstarted"), named("Done", "completed")) else {
        return vec![];
    };
    let progress = named("In Progress", "started");
    let check = {
        let rest = || of("started").filter(|s| Some(s.id) != progress);
        rest()
            .find(|s| s.name.eq_ignore_ascii_case("In Review"))
            .or_else(|| rest().next_back())
            .map(|s| s.id)
    };
    let step = |kind: &str, status_id, to_id| Step {
        kind: kind.into(),
        status_id,
        progress_id: None,
        to_id,
        return_id: None,
    };
    let groom = named("Backlog", "backlog").map(|from| step("groom", from, todo));
    let work = statuses
        .iter()
        .filter(|s| s.agent_id.is_some())
        .map(|s| Step {
            progress_id: progress,
            ..step("work", s.id, check.unwrap_or(done))
        });
    let review = check.map(|from| Step {
        return_id: Some(todo),
        ..step("review", from, done)
    });
    groom.into_iter().chain(work).chain(review).collect()
}

async fn path(conn: &mut PgConnection, workspace: Uuid) -> sqlx::Result<Vec<Step>> {
    sqlx::query_as(
        "SELECT w.kind, w.status_id, w.progress_id, w.to_id, w.return_id
         FROM workflow_steps w JOIN statuses s ON s.id = w.status_id
         WHERE w.workspace_id = $1 ORDER BY s.position, s.name",
    )
    .bind(workspace)
    .fetch_all(conn)
    .await
}

/// Sends issues the usual way through the statuses.
async fn lay(conn: &mut PgConnection, workspace: Uuid, statuses: &[Status]) -> R<()> {
    sqlx::query("DELETE FROM workflow_steps WHERE workspace_id = $1")
        .bind(workspace)
        .execute(&mut *conn)
        .await?;
    for step in usual(statuses) {
        add(conn, workspace, &step).await?;
    }
    Ok(())
}

async fn add(conn: &mut PgConnection, workspace: Uuid, step: &Step) -> R<()> {
    sqlx::query(
        "INSERT INTO workflow_steps (workspace_id, kind, status_id, progress_id, to_id, return_id)
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(workspace)
    .bind(&step.kind)
    .bind(step.status_id)
    .bind(step.progress_id)
    .bind(step.to_id)
    .bind(step.return_id)
    .execute(conn)
    .await?;
    Ok(())
}

/// A new agent takes issues from its status, once it is set up how agents work.
pub(crate) async fn with_agent(conn: &mut PgConnection, workspace: Uuid, status: Uuid) -> R<()> {
    let set_up: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM automation WHERE workspace_id = $1)")
            .bind(workspace)
            .fetch_one(&mut *conn)
            .await?;
    let steps = usual(&statuses::load(&mut *conn, workspace).await?);
    let step = steps.iter().find(|s| s.status_id == status);
    match step.filter(|_| set_up) {
        Some(step) => add(conn, workspace, step).await,
        None => Ok(()),
    }
}

/// A status goes away or stops being one agents work in; `rest` are the others. A step that starts there goes with it.
/// When other steps lead there, issues go the usual way through the rest.
pub(crate) async fn without(
    conn: &mut PgConnection,
    workspace: Uuid,
    gone: Uuid,
    rest: &[Status],
) -> R<()> {
    let steps = path(conn, workspace).await?;
    let (from, left): (Vec<_>, Vec<_>) = steps.into_iter().partition(|s| s.status_id == gone);
    let led = left
        .iter()
        .any(|s| [Some(s.to_id), s.progress_id, s.return_id].contains(&Some(gone)));
    if from.is_empty() && !led {
        return Ok(());
    }
    if led {
        return lay(conn, workspace, rest).await;
    }
    sqlx::query("DELETE FROM workflow_steps WHERE workspace_id = $1 AND status_id = $2")
        .bind(workspace)
        .bind(gone)
        .execute(conn)
        .await?;
    Ok(())
}

/// `null` until somebody sets it up. Every enabled agent of the workspace is there, also one nobody has set up.
async fn load(conn: &mut PgConnection, workspace: Uuid) -> sqlx::Result<Option<Value>> {
    let automation: Option<Value> = sqlx::query_scalar(
        "SELECT json_build_object(
            'paused', EXISTS(SELECT 1 FROM agent_pauses p
                             WHERE p.workspace_id = a.workspace_id AND p.project_id IS NULL AND p.work IS NULL
                               AND p.issue_id IS NULL AND (p.until IS NULL OR p.until > now())),
            'maxParallel', a.max_parallel,
            'maxPerProject', a.max_per_project, 'maxRunsPerDay', a.max_runs_per_day, 'maxHeavy', a.max_heavy,
            'heavyAuto', a.heavy_auto, 'heavyMinutes', a.heavy_minutes, 'memoryGuard', a.memory_guard,
            'agents', (SELECT COALESCE(json_agg(json_build_object('id', u.id, 'enabled', COALESCE(s.enabled, false),
                           'model', COALESCE(s.model, ''), 'effort', COALESCE(s.effort, ''),
                           'mode', COALESCE(s.mode, ''), 'fallbackId', s.fallback_id) ORDER BY u.created_at, u.id), '[]')
                       FROM users u LEFT JOIN agent_settings s ON s.agent_id = u.id
                       WHERE u.workspace_id = a.workspace_id AND u.kind = 'app' AND u.disabled_at IS NULL),
            'projects', (SELECT COALESCE(json_agg(p.id ORDER BY lower(p.name)), '[]') FROM projects p
                         WHERE p.workspace_id = a.workspace_id AND p.agents AND p.archived_at IS NULL),
            'pushMain', (SELECT COALESCE(json_agg(p.id ORDER BY lower(p.name)), '[]') FROM projects p
                         WHERE p.workspace_id = a.workspace_id AND p.push_main AND p.archived_at IS NULL),
            'computerId', main_computer(a.workspace_id),
            'projectComputers', (SELECT COALESCE(json_object_agg(p.id, p.computer_id), '{}') FROM projects p
                                 WHERE p.workspace_id = a.workspace_id AND p.computer_id IS NOT NULL
                                   AND p.archived_at IS NULL),
            'projectHelpers', (SELECT COALESCE(json_object_agg(x.id, x.computers), '{}') FROM (
                                 SELECT p.id, json_agg(h.computer_id ORDER BY h.computer_id) AS computers
                                 FROM projects p JOIN project_helpers h ON h.project_id = p.id
                                 WHERE p.workspace_id = a.workspace_id AND p.archived_at IS NULL
                                   AND h.computer_id IS DISTINCT FROM first_computer(p.id)
                                 GROUP BY p.id) x))
         FROM automation a WHERE a.workspace_id = $1",
    )
    .bind(workspace)
    .fetch_optional(&mut *conn)
    .await?;
    let Some(mut automation) = automation else {
        return Ok(None);
    };
    let steps = path(conn, workspace).await?;
    let statuses = statuses::load(&mut *conn, workspace).await?;
    let usual = steps == usual(&statuses);
    let own = |status: Uuid| statuses.iter().find(|s| s.id == status)?.agent_id;
    let (lead, checker): (Option<Uuid>, Option<Uuid>) =
        sqlx::query_as("SELECT step_agent('work', $1, NULL), step_agent('review', $1, NULL)")
            .bind(workspace)
            .fetch_one(&mut *conn)
            .await?;
    let path: Vec<Value> = steps
        .iter()
        .map(|s| {
            json!({"kind": s.kind, "statusId": s.status_id, "who": s.who(),
                   "agentId": match s.kind.as_str() {
                       "review" => checker,
                       "work" => own(s.status_id),
                       _ => lead,
                   }, "memberIds": [],
                   "progressId": s.progress_id, "toId": s.to_id, "returnId": s.return_id})
        })
        .collect();
    // What apps before the path read: the first step of each kind. They know nothing of the team.
    let first = |kind: &str| steps.iter().find(|s| s.kind == kind);
    let (groom, review) = (first("groom"), first("review"));
    let fields = automation.as_object_mut().unwrap();
    fields.insert("path".into(), json!(path));
    fields.insert("usualPath".into(), json!(usual));
    fields.insert("projectPaths".into(), json!({}));
    fields.insert("pauses".into(), pauses::list(conn, workspace).await?);
    fields.insert(
        "afterTestingId".into(),
        json!(first("work").map(|s| s.to_id)),
    );
    fields.insert(
        "groom".into(),
        json!({"agentId": groom.and(lead), "fromId": groom.map(|s| s.status_id), "toId": groom.map(|s| s.to_id)}),
    );
    fields.insert(
        "council".into(),
        json!({"statusId": null, "summarizerId": null, "toId": null, "memberIds": []}),
    );
    fields.insert(
        "review".into(),
        json!({"agentId": review.and(checker), "statusId": review.map(|s| s.status_id),
               "toId": review.map(|s| s.to_id), "returnId": review.and_then(|s| s.return_id)}),
    );
    Ok(Some(automation))
}

pub async fn get(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    // It runs nothing, and the settings name every project there is.
    if viewer.assistant() {
        return Ok(Json(
            json!({"automation": null, "computer": null, "computers": []}),
        ));
    }
    let mut conn = app.pool.acquire().await?;
    let mut automation = load(&mut conn, ws.id).await?;
    let computers = computers::list(&mut conn, ws.id).await?;
    let mut computer = computers.first();
    if ws.role == Role::App {
        // An app takes only what is given to its computer, also one that knows nothing of the others.
        let own = computers::of(&mut conn, ws.id, &viewer).await?;
        computer = computers.iter().find(|c| c["id"] == json!(own));
        if let Some(automation) = &mut automation {
            let projects: Vec<Uuid> = sqlx::query_scalar(
                "SELECT id FROM projects WHERE workspace_id = $1 AND agents AND archived_at IS NULL
                     AND works_on(id, $2) ORDER BY lower(name)",
            )
            .bind(ws.id)
            .bind(own)
            .fetch_all(&mut *conn)
            .await?;
            automation["integrations"] = json!(
                sqlx::query_scalar::<_, Uuid>(
                    "SELECT DISTINCT agent_id FROM integrations WHERE project_id=ANY($1)"
                )
                .bind(&projects)
                .fetch_all(&mut *conn)
                .await?
            );
            // The path as each project goes by it: its team may be another one.
            let resolved: Vec<(Uuid, Option<Uuid>, Option<Uuid>)> = sqlx::query_as(
                "SELECT id, skilled(workspace_id, id, 'lead'), skilled(workspace_id, id, 'checker') FROM projects
                 WHERE id = ANY($1)",
            )
            .bind(&projects)
            .fetch_all(&mut *conn)
            .await?;
            for (id, lead, checker) in resolved {
                let mut path = automation["path"].clone();
                for step in path.as_array_mut().unwrap() {
                    match step["who"].as_str() {
                        Some("checker") => step["agentId"] = json!(checker),
                        Some("lead") => step["agentId"] = json!(lead),
                        _ => {}
                    }
                }
                if path != automation["path"] {
                    automation["projectPaths"][id.to_string()] = path;
                }
            }
            automation["projects"] = json!(projects);
            // For its app the pause of a computer is one of everything.
            if let Some(at) = computer.map(|c| &c["pausedAt"]).filter(|at| !at.is_null()) {
                automation["paused"] = json!(true);
                automation["pauses"].as_array_mut().unwrap().push(
                    json!({"id": own, "projectId": null, "work": null, "issue": null, "stop": false,
                           "until": null, "createdAt": at}),
                );
            }
        }
    }
    // Pages before several computers take the only one for having reported.
    let computer = computer.filter(|c| ws.role == Role::App || !c["reportedAt"].is_null());
    Ok(Json(
        json!({"automation": automation, "computer": computer, "computers": computers, "criteria": *crate::evaluations::CRITERIA}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInput {
    id: Uuid,
    enabled: bool,
    #[serde(default)]
    model: String,
    #[serde(default)]
    effort: String,
    #[serde(default)]
    mode: String,
    /// Who does its issues while its subscription limit is used up; `None` — they wait for it.
    #[serde(default)]
    fallback_id: Option<Uuid>,
}

/// Who writes issues up in an app that knows nothing of the lead.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Groom {
    agent_id: Option<Uuid>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    /// Without it the pause stays as it is: the app may have set it while the form was open.
    paused: Option<bool>,
    max_parallel: i32,
    max_per_project: Option<i32>,
    max_runs_per_day: Option<i32>,
    /// Places in the queue of heavy programs on the app's computer. Without it they stay as they are:
    /// apps before it send their first settings without it.
    max_heavy: Option<i32>,
    /// The app works out the places from the load of the computer instead; kept the same way when absent.
    heavy_auto: Option<bool>,
    /// Minutes one heavy program may run; kept the same way when absent.
    heavy_minutes: Option<i32>,
    /// The app starts nothing new while the memory of the computer runs short; kept the same way when absent.
    memory_guard: Option<bool>,
    agents: Vec<AgentInput>,
    projects: Vec<Uuid>,
    /// The projects whose issues are finished only in the main branch on the server. Without it they stay as they are.
    push_main: Option<Vec<Uuid>>,
    /// The main computer, and the projects given to one by name. Without them they stay as they are.
    computer_id: Option<Uuid>,
    project_computers: Option<HashMap<Uuid, Uuid>>,
    /// The computers that help the one a project is given to; kept the same way when absent.
    project_helpers: Option<HashMap<Uuid, Vec<Uuid>>>,
    /// Who leads a workspace the app sets up; one that has a lead keeps it.
    lead_id: Option<Uuid>,
    #[serde(default)]
    groom: Groom,
}

/// The app puts these on an agent's command line, so they are names and never options.
pub(crate) fn plain(value: &str) -> bool {
    value.len() <= 100
        && !value.starts_with('-')
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.:/[]@".contains(&b))
}

impl Input {
    fn check(&self) -> R<()> {
        let limits = (1..=10).contains(&self.max_parallel)
            && self.max_per_project.is_none_or(|n| (1..=10).contains(&n))
            && self.max_runs_per_day.is_none_or(|n| (1..=500).contains(&n));
        if !limits {
            return Err(E::Bad(
                "Agents can take 1 to 10 issues at once and make 1 to 500 runs a day.",
            ));
        }
        if self.max_heavy.is_some_and(|n| !(1..=4).contains(&n)) {
            return Err(E::Bad("There can be 1 to 4 heavy slots."));
        }
        if self.heavy_minutes.is_some_and(|n| !(1..=240).contains(&n)) {
            return Err(E::Bad("A heavy program can run for 1 to 240 minutes."));
        }
        if !self
            .agents
            .iter()
            .all(|a| plain(&a.model) && plain(&a.effort) && plain(&a.mode))
        {
            return Err(E::Bad("The model, reasoning effort or mode is not valid."));
        }
        Ok(())
    }
}

fn name(names: &[(Uuid, String)], agent: Uuid) -> R<&str> {
    names
        .iter()
        .find(|(id, _)| *id == agent)
        .map(|(_, name)| name.as_str())
        .ok_or(E::Bad("Agent not found. It may have been disconnected."))
}

/// Sets everything at once. Agents that are not given keep their settings. An agent key can only do it first: the app
/// brings what its older version kept on the computer, and after that only owners decide.
pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        ws.owner()?;
    }
    input.check()?;
    let mut tx = app.pool.begin().await?;
    sqlx::query("SELECT 1 FROM workspaces WHERE id = $1 FOR UPDATE")
        .bind(ws.id)
        .execute(&mut *tx)
        .await?;
    let first: bool =
        sqlx::query_scalar("SELECT NOT EXISTS (SELECT 1 FROM automation WHERE workspace_id = $1)")
            .bind(ws.id)
            .fetch_one(&mut *tx)
            .await?;
    if ws.role == Role::App && !first {
        return Err(E::Forbidden);
    }
    let names: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT id, name FROM users WHERE workspace_id = $1 AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(ws.id)
    .fetch_all(&mut *tx)
    .await?;
    for agent in &input.agents {
        name(&names, agent.id)?;
        if let Some(fallback) = agent.fallback_id {
            name(&names, fallback)?;
            if fallback == agent.id {
                return Err(E::Bad("Only another agent can replace an agent."));
            }
        }
    }
    let mut selected = input.projects.clone();
    selected.extend(input.push_main.iter().flatten());
    selected.sort_unstable();
    selected.dedup();
    let (known,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM projects WHERE workspace_id = $1 AND id = ANY($2) AND archived_at IS NULL")
            .bind(ws.id)
            .bind(&selected)
            .fetch_one(&mut *tx)
            .await?;
    if known as usize != selected.len() {
        return Err(E::Bad("Project not found. It may have been deleted."));
    }
    sqlx::query(
        "INSERT INTO automation (workspace_id, max_parallel, max_per_project, max_runs_per_day, max_heavy,
                                 heavy_minutes, heavy_auto, memory_guard)
         VALUES ($1, $2, $3, $4, COALESCE($5, 1), COALESCE($6, 60), COALESCE($7, false),
                 COALESCE($8, false))
         ON CONFLICT (workspace_id) DO UPDATE
         SET max_parallel = $2, max_per_project = $3,
             max_runs_per_day = $4, max_heavy = COALESCE($5, automation.max_heavy),
             heavy_minutes = COALESCE($6, automation.heavy_minutes),
             heavy_auto = COALESCE($7, automation.heavy_auto),
             memory_guard = COALESCE($8, automation.memory_guard)",
    )
    .bind(ws.id)
    .bind(input.max_parallel)
    .bind(input.max_per_project)
    .bind(input.max_runs_per_day)
    .bind(input.max_heavy)
    .bind(input.heavy_minutes)
    .bind(input.heavy_auto)
    .bind(input.memory_guard)
    .execute(&mut *tx)
    .await?;
    if let Some(paused) = input.paused {
        match app_computer(&mut tx, ws.id, ws.role, &viewer).await? {
            Some(computer) => {
                computers::pause(&mut tx, computer, paused).await?;
            }
            None => pauses::set_all(&mut tx, ws.id, paused).await?,
        }
    }
    for agent in &input.agents {
        sqlx::query(
            "INSERT INTO agent_settings (agent_id, enabled, model, effort, mode, fallback_id)
             VALUES ($1, $2, $3, $4, $5, $6)
             ON CONFLICT (agent_id) DO UPDATE
             SET enabled = $2, model = $3, effort = $4, mode = $5, fallback_id = $6",
        )
        .bind(agent.id)
        .bind(agent.enabled)
        .bind(&agent.model)
        .bind(&agent.effort)
        .bind(&agent.mode)
        .bind(agent.fallback_id)
        .execute(&mut *tx)
        .await?;
    }
    if first {
        let statuses = statuses::locked(&mut tx, ws.id).await?;
        lay(&mut tx, ws.id, &statuses).await?;
    }
    // Without a lead nobody takes what is not given to an agent by name, so the app always brings one.
    let lead = input.lead_id.or_else(|| {
        let any = input.agents.iter().find(|a| a.enabled).map(|a| a.id);
        input
            .groom
            .agent_id
            .or(any)
            .filter(|_| first && ws.role == Role::App)
    });
    if let Some(lead) = lead {
        name(&names, lead)?;
        roles::first_lead(&mut tx, ws.id, lead).await?;
    }
    sqlx::query(
        "UPDATE projects SET agents = id = ANY($2) WHERE workspace_id = $1 AND archived_at IS NULL",
    )
    .bind(ws.id)
    .bind(&input.projects)
    .execute(&mut *tx)
    .await?;
    if let Some(push_main) = &input.push_main {
        sqlx::query(
            "UPDATE projects SET push_main = id = ANY($2) WHERE workspace_id = $1 AND archived_at IS NULL",
        )
        .bind(ws.id)
        .bind(push_main)
        .execute(&mut *tx)
        .await?;
    }
    computers::share(
        &mut tx,
        ws.id,
        input.computer_id,
        input.project_computers.as_ref(),
        input.project_helpers.as_ref(),
    )
    .await?;
    announce(&mut tx, ws.id).await?;
    let saved = load(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(Json(json!({"automation": saved})))
}

/// The owner sends issues the usual way through the statuses again.
pub async fn reset_path(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let statuses = statuses::locked(&mut tx, ws.id).await?;
    lay(&mut tx, ws.id, &statuses).await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct Pause {
    paused: bool,
}

/// The computer whose app is asking; `None` for a person and for an app that has not told where it runs.
async fn app_computer(
    conn: &mut PgConnection,
    workspace: Uuid,
    role: Role,
    viewer: &Viewer,
) -> R<Option<Uuid>> {
    if role != Role::App {
        return Ok(None);
    }
    computers::of(conn, workspace, viewer).await
}

/// Owners pause all work on the site, the app's button pauses only its computer.
pub async fn pause(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Pause>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        ws.owner()?;
    }
    let mut tx = app.pool.begin().await?;
    let set_up: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM automation WHERE workspace_id = $1)")
            .bind(ws.id)
            .fetch_one(&mut *tx)
            .await?;
    if !set_up {
        return Err(E::Conflict("Set up how agents work first."));
    }
    match app_computer(&mut tx, ws.id, ws.role, &viewer).await? {
        Some(computer) => {
            let changed = computers::pause(&mut tx, computer, input.paused).await?;
            // The button would do nothing, so it says why.
            if !input.paused && !changed && pauses::all(&mut tx, ws.id).await? {
                return Err(E::Conflict(
                    "All agent work is paused on the site. Resume it there.",
                ));
            }
        }
        None => pauses::set_all(&mut tx, ws.id, input.paused).await?,
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The tray app and open pages read the settings again.
pub(crate) async fn announce(conn: &mut PgConnection, workspace: Uuid) -> R<()> {
    sqlx::query("SELECT pg_notify('changes', $1)")
        .bind(workspace.to_string())
        .execute(conn)
        .await?;
    Ok(())
}

/* ---------- The computer ---------- */

/// The agent's subscription limit is used up: it takes no work until then.
#[derive(Serialize, Deserialize)]
pub struct AgentLimit {
    until: DateTime<Utc>,
    /// The limit resets then; otherwise nobody knows when it does, and the agent only tries again.
    known: bool,
}

#[derive(Serialize, Deserialize)]
pub struct AgentReport {
    id: Uuid,
    /// Its program is on the computer.
    installed: bool,
    /// What the program can be started with; the first mode is the default one.
    modes: Vec<String>,
    efforts: Vec<String>,
    models: Vec<String>,
    /// What the program starts with when no model or effort is set; empty when its settings do not say.
    #[serde(default, rename = "defaultModel")]
    default_model: String,
    #[serde(default, rename = "defaultEffort")]
    default_effort: String,
    /// Identifiers of the issues it is working on right now.
    running: Vec<String>,
    #[serde(default)]
    limit: Option<AgentLimit>,
}

#[derive(Serialize, Deserialize)]
pub struct Report {
    version: String,
    #[serde(default)]
    analyses: bool,
    #[serde(default, rename = "marketAnalysis")]
    market_analysis: bool,
    #[serde(default, rename = "decisionAnalysis")]
    decision_analysis: bool,
    #[serde(default, rename = "optionalDomain")]
    optional_domain: bool,
    #[serde(default, rename = "analysisAttachments")]
    analysis_attachments: bool,
    #[serde(default, rename = "analysisAgent")]
    analysis_agent: bool,
    /// It can show what it is doing now and take commands (`live.rs`).
    #[serde(default)]
    live: bool,
    /// It takes measurements (`measurements.rs`).
    #[serde(default)]
    measurements: bool,
    /// It takes leases of issues (`leases.rs`), so it can share a project with other computers.
    #[serde(default)]
    leases: bool,
    /// It knows the team (`roles.rs`), so the lead can write 3D models up.
    #[serde(default)]
    team: bool,
    /// It takes the stages of articles (`articles.rs`).
    #[serde(default)]
    articles: bool,
    /// How its projects are released (`shipments.rs`); an app that cannot release them does not say.
    #[serde(default)]
    shipping: Option<Vec<shipments::Plan>>,
    /// What can be built there for a person to try (`test_builds.rs`); an app that cannot do it does not say.
    #[serde(default, rename = "testBuilds")]
    test_builds: Option<Vec<shipments::Plan>>,
    /// The fingerprint of the certificate its app shows to other computers of the workspace, new at each start.
    #[serde(default)]
    peer: Option<String>,
    agents: Vec<AgentReport>,
    /// The projects that have a folder there.
    projects: Vec<Uuid>,
}

pub async fn report(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Report>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    text(&input.version, 40, "Enter the app version.")?;
    if !input.shipping.iter().flatten().all(shipments::Plan::valid) {
        return Err(E::Bad("The project's release file has an error."));
    }
    if !input
        .test_builds
        .iter()
        .flatten()
        .all(shipments::Plan::valid)
    {
        return Err(E::Bad("The project's build file has an error."));
    }
    let hex = |p: &String| p.len() == 64 && p.bytes().all(|b| b.is_ascii_hexdigit());
    if !input.peer.iter().all(hex) {
        return Err(E::Bad("The certificate's fingerprint is wrong."));
    }
    let mut tx = app.pool.begin().await?;
    let computer = match computers::of(&mut tx, ws.id, &viewer).await? {
        Some(computer) => computer,
        // An app that does not tell where it runs: one row for all of them.
        None => {
            sqlx::query_scalar(
                "INSERT INTO computers (workspace_id) VALUES ($1)
                 ON CONFLICT (workspace_id) WHERE installation IS NULL DO UPDATE SET name = computers.name
                 RETURNING id",
            )
            .bind(ws.id)
            .fetch_one(&mut *tx)
            .await?
        }
    };
    // Returns whether pages have something new to show: a report comes every minute, mostly the same.
    let (changed,): (bool,) = sqlx::query_as(
        "WITH old AS (SELECT report FROM computers WHERE id = $1 AND reported_at > now() - $3::interval)
         UPDATE computers SET report = $2, reported_at = now() WHERE id = $1
         RETURNING (SELECT report FROM old) IS DISTINCT FROM $2",
    )
    .bind(computer)
    .bind(sqlx::types::Json(&input))
    .bind(AWAY)
    .fetch_one(&mut *tx)
    .await?;
    if changed {
        announce(&mut tx, ws.id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn issues_go_by_the_statuses_there_are() {
        let board = |list: &[(&str, &str)]| -> Vec<Status> {
            list.iter()
                .map(|(name, kind)| Status {
                    id: Uuid::new_v4(),
                    name: (*name).into(),
                    kind: (*kind).into(),
                    position: 0,
                    agent_id: ["Claude", "Codex"].contains(name).then(Uuid::new_v4),
                })
                .collect()
        };
        // Each step as "kind: from (progress) > to < return".
        let way = |statuses: &[Status]| -> Vec<String> {
            let name = |id: Uuid| {
                let found = statuses.iter().find(|s| s.id == id);
                found.unwrap().name.clone()
            };
            let some = |id: Option<Uuid>| id.map_or("-".into(), name);
            usual(statuses)
                .iter()
                .map(|s| {
                    let (from, to) = (name(s.status_id), name(s.to_id));
                    let (progress, back) = (some(s.progress_id), some(s.return_id));
                    format!("{}: {from} ({progress}) > {to} < {back}", s.kind)
                })
                .collect()
        };
        let full = board(&[
            ("Backlog", "backlog"),
            ("Claude", "unstarted"),
            ("Todo", "unstarted"),
            ("Codex", "unstarted"),
            ("In Progress", "started"),
            ("In Review", "started"),
            ("Blocked", "started"),
            ("Done", "completed"),
        ]);
        assert_eq!(
            way(&full),
            [
                "groom: Backlog (-) > Todo < -",
                "work: Claude (In Progress) > In Review < -",
                "work: Codex (In Progress) > In Review < -",
                "review: In Review (-) > Done < Todo"
            ]
        );
        let own = board(&[
            ("Next", "unstarted"),
            ("Claude", "unstarted"),
            ("Doing", "started"),
            ("Shipped", "completed"),
        ]);
        assert_eq!(way(&own), ["work: Claude (Doing) > Shipped < -"]);
    }

    #[test]
    fn only_plain_names_reach_the_command_line() {
        for good in [
            "",
            "opus",
            "gpt-5.1-codex",
            "claude-opus-5-5[1m]",
            "bypassPermissions",
        ] {
            assert!(plain(good), "{good}");
        }
        for bad in [
            "--dangerously-skip-permissions",
            "-m",
            "a b",
            "a;b",
            "a\"b",
            "модель",
        ] {
            assert!(!plain(bad), "{bad}");
        }
    }
}
