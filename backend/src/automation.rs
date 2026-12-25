//! How agents work in a workspace: which of them take issues, the path an issue takes from status to status, how and how
//! many at once. Owners set it on the site, the tray app follows it and reports what its computer has got. Folders and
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

const KINDS: [&str; 4] = ["groom", "work", "council", "review"];
/// How review scores meet the bar: their average, or each score on its own.
const REVIEW_RULES: [&str; 2] = ["average", "minimum"];

/// Whom of the team (`roles.rs`) a step may be for, by its kind. `performer`: whoever the issue is for.
const WHO: [(&str, &[&str]); 4] = [
    ("groom", &["lead"]),
    ("work", &["performer", "lead"]),
    ("council", &["lead"]),
    ("review", &["checker", "lead"]),
];

/// One step of a path: in `status_id` the agent grooms, works, sums a council up or reviews, then moves the issue on.
#[derive(Clone, Deserialize, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    kind: String,
    status_id: Uuid,
    /// The agent of the step. Where the step is for somebody of the team, the answer has whoever that is now.
    #[serde(default)]
    agent_id: Option<Uuid>,
    #[serde(default)]
    who: Option<String>,
    /// A council's members.
    #[serde(default)]
    member_ids: Vec<Uuid>,
    /// Work: where the app moves the issue as the agent starts; `None` — it stays.
    #[serde(default)]
    progress_id: Option<Uuid>,
    to_id: Uuid,
    /// Review: where work below the bar goes.
    #[serde(default)]
    return_id: Option<Uuid>,
    /// Review: an agent's work goes back to that agent's work step instead.
    #[serde(default = "yes")]
    agent_back: bool,
    /// Review: the score below which work goes back; `None` — the evaluator only reports.
    #[serde(default)]
    review_threshold: Option<f32>,
    /// Review: whether the average of the scores or each of them is held to the threshold.
    #[serde(default = "average")]
    review_rule: String,
    /// Review: how many times one issue may go back before a person decides.
    #[serde(default = "three")]
    review_returns: i32,
}

fn yes() -> bool {
    true
}

fn average() -> String {
    "average".into()
}

fn three() -> i32 {
    3
}

impl Step {
    fn new(kind: &str, status_id: Uuid, agent_id: Uuid, to_id: Uuid) -> Self {
        Step {
            kind: kind.into(),
            status_id,
            agent_id: Some(agent_id),
            who: None,
            member_ids: vec![],
            progress_id: None,
            to_id,
            return_id: None,
            agent_back: true,
            review_threshold: None,
            review_rule: average(),
            review_returns: three(),
        }
    }

    /// Only what the kind of step uses is kept.
    fn clean(mut self) -> Self {
        if self.who.is_some() {
            self.agent_id = None;
        }
        if self.kind != "council" {
            self.member_ids.clear();
        }
        if self.kind != "work" {
            self.progress_id = None;
        }
        if self.kind == "review" {
            // Scores are whole numbers, so an average is worth a tenth at most.
            self.review_threshold = self.review_threshold.map(|t| (t * 10.0).round() / 10.0);
        } else {
            self.return_id = None;
            self.agent_back = true;
            self.review_threshold = None;
            self.review_rule = average();
            self.review_returns = three();
        }
        self
    }
}

#[derive(FromRow)]
struct Row {
    project_id: Option<Uuid>,
    #[sqlx(flatten)]
    step: Step,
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
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT w.project_id, w.kind, w.status_id, w.who,
                step_agent(w.who, w.agent_id, w.workspace_id, w.project_id) AS agent_id, w.member_ids, w.progress_id, w.to_id, w.return_id,
                w.agent_back, w.review_threshold, w.review_rule, w.review_returns
         FROM workflow_steps w JOIN statuses s ON s.id = w.status_id
         WHERE w.workspace_id = $1 ORDER BY s.position, s.name",
    )
    .bind(workspace)
    .fetch_all(&mut *conn)
    .await?;
    let own: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM projects WHERE workspace_id = $1 AND own_path AND archived_at IS NULL ORDER BY lower(name)",
    )
    .bind(workspace)
    .fetch_all(&mut *conn)
    .await?;
    let of = |project: Option<Uuid>| -> Vec<&Step> {
        rows.iter()
            .filter(|r| r.project_id == project)
            .map(|r| &r.step)
            .collect()
    };
    let path = of(None);
    let paths: serde_json::Map<String, Value> = own
        .iter()
        .map(|id| (id.to_string(), json!(of(Some(*id)))))
        .collect();
    // What apps before the path read: the first step of each kind in the common path.
    let first = |kind: &str| path.iter().find(|s| s.kind == kind).copied();
    for agent in automation["agents"].as_array_mut().unwrap() {
        let id = agent["id"].clone();
        let status = path
            .iter()
            .find(|s| s.kind == "work" && s.who.is_none() && json!(s.agent_id) == id)
            .map(|s| s.status_id);
        agent["statusId"] = json!(status);
    }
    let (groom, council, review) = (first("groom"), first("council"), first("review"));
    let fields = automation.as_object_mut().unwrap();
    fields.insert("path".into(), json!(path));
    fields.insert("projectPaths".into(), Value::Object(paths));
    fields.insert("pauses".into(), pauses::list(conn, workspace).await?);
    fields.insert(
        "afterTestingId".into(),
        json!(first("work").map(|s| s.to_id)),
    );
    fields.insert(
        "groom".into(),
        json!({"agentId": groom.map(|s| s.agent_id), "fromId": groom.map(|s| s.status_id),
               "toId": groom.map(|s| s.to_id)}),
    );
    fields.insert(
        "council".into(),
        json!({"statusId": council.map(|s| s.status_id), "summarizerId": council.map(|s| s.agent_id),
               "toId": council.map(|s| s.to_id),
               "memberIds": council.map(|s| s.member_ids.clone()).unwrap_or_default()}),
    );
    fields.insert(
        "review".into(),
        json!({"agentId": review.map(|s| s.agent_id), "statusId": review.map(|s| s.status_id),
               "toId": review.map(|s| s.to_id), "returnId": review.and_then(|s| s.return_id)}),
    );
    Ok(Some(automation))
}

pub async fn get(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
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
            // The common path as each project goes by it: its team may be another one.
            let resolved: Vec<(Uuid, Option<Uuid>, Option<Uuid>)> = sqlx::query_as(
                "SELECT id, skilled(workspace_id, id, 'lead'), skilled(workspace_id, id, 'checker') FROM projects
                 WHERE id = ANY($1) AND NOT own_path",
            )
            .bind(&projects)
            .fetch_all(&mut *conn)
            .await?;
            for (id, lead, checker) in resolved {
                let mut path = automation["path"].clone();
                for step in path.as_array_mut().unwrap() {
                    match step["who"].as_str() {
                        None => {}
                        Some("checker") => step["agentId"] = json!(checker),
                        Some(_) => step["agentId"] = json!(lead),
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
    /// Apps before the path: where the agent takes its issues from.
    #[serde(default)]
    status_id: Option<Uuid>,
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

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Groom {
    agent_id: Option<Uuid>,
    from_id: Option<Uuid>,
    to_id: Option<Uuid>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    agent_id: Option<Uuid>,
    status_id: Option<Uuid>,
    to_id: Option<Uuid>,
    return_id: Option<Uuid>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Council {
    status_id: Option<Uuid>,
    summarizer_id: Option<Uuid>,
    to_id: Option<Uuid>,
    #[serde(default)]
    member_ids: Vec<Uuid>,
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
    /// The common path. Apps before it send the settings below instead, and project paths stay as they are.
    path: Option<Vec<Step>>,
    /// The projects that follow a path of their own, and those paths.
    #[serde(default)]
    project_paths: HashMap<Uuid, Vec<Step>>,
    /// Who leads a workspace the app sets up; one that has a lead keeps it.
    lead_id: Option<Uuid>,
    after_testing_id: Option<Uuid>,
    #[serde(default)]
    groom: Groom,
    #[serde(default)]
    council: Council,
    #[serde(default)]
    review: Review,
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

    /// The settings of apps before the path, as the common path. An enabled agent without a status gets its own.
    async fn older_path(
        &self,
        conn: &mut PgConnection,
        workspace: Uuid,
        names: &[(Uuid, String)],
    ) -> R<Vec<Step>> {
        let to = self
            .after_testing_id
            .ok_or(E::Bad("Choose where agents move reviewed work."))?;
        let mut path = Vec::new();
        let groom = &self.groom;
        if let Some(agent) = groom.agent_id {
            let (Some(from), Some(next)) = (groom.from_id, groom.to_id) else {
                return Err(E::Bad(
                    "To groom the backlog, choose where to take issues from and where to move them.",
                ));
            };
            path.push(Step::new("groom", from, agent, next));
        }
        let council = &self.council;
        if let Some(status) = council.status_id {
            let (Some(agent), Some(next), false) = (
                council.summarizer_id,
                council.to_id,
                council.member_ids.is_empty(),
            ) else {
                return Err(E::Bad(
                    "For the council, choose the members, who sums up and the status after it.",
                ));
            };
            path.push(Step {
                member_ids: council.member_ids.clone(),
                ..Step::new("council", status, agent, next)
            });
        }
        let review = &self.review;
        if let Some(agent) = review.agent_id {
            let (Some(status), Some(next), Some(back)) =
                (review.status_id, review.to_id, review.return_id)
            else {
                return Err(E::Bad(
                    "For the evaluation, choose where to take issues from, where to move them after it and where to send back a person's work.",
                ));
            };
            path.push(Step {
                return_id: Some(back),
                ..Step::new("review", status, agent, next)
            });
        }
        for agent in &self.agents {
            let status = match agent.status_id {
                Some(status) => status,
                None if agent.enabled => {
                    statuses::own_status(conn, workspace, name(names, agent.id)?).await?
                }
                None => continue,
            };
            path.push(Step::new("work", status, agent.id, to));
        }
        Ok(path)
    }
}

fn name(names: &[(Uuid, String)], agent: Uuid) -> R<&str> {
    names
        .iter()
        .find(|(id, _)| *id == agent)
        .map(|(_, name)| name.as_str())
        .ok_or(E::Bad("Agent not found. It may have been disconnected."))
}

/// Where a new agent's work goes: where the others' goes, to the review, or to the last started status.
fn next_after_work(path: &[Step], statuses: &[Status]) -> Option<Uuid> {
    path.iter()
        .find(|s| s.kind == "work")
        .map(|s| s.to_id)
        .or_else(|| {
            path.iter()
                .find(|s| s.kind == "review")
                .map(|s| s.status_id)
        })
        .or_else(|| statuses.iter().rfind(|s| s.kind == "started").map(|s| s.id))
}

/// A path the app can follow: each status starts one step, and each step moves the issue on.
fn check_path(path: &[Step], statuses: &[Status], names: &[(Uuid, String)]) -> R<()> {
    let status = |id: Uuid| {
        statuses
            .iter()
            .find(|s| s.id == id)
            .ok_or(E::Bad("Choose statuses of this workspace."))
    };
    for (index, step) in path.iter().enumerate() {
        if !KINDS.contains(&step.kind.as_str()) {
            return Err(E::Bad("Unknown step of the issue path."));
        }
        if ["completed", "canceled"].contains(&status(step.status_id)?.kind.as_str()) {
            return Err(E::Bad(
                "Agents do not take issues from completed and canceled statuses.",
            ));
        }
        for id in [Some(step.to_id), step.progress_id, step.return_id]
            .into_iter()
            .flatten()
        {
            status(id)?;
        }
        if path[..index].iter().any(|s| s.status_id == step.status_id) {
            return Err(E::Bad(
                "Only one step of the path can take issues from a status.",
            ));
        }
        if step.to_id == step.status_id || step.return_id == Some(step.status_id) {
            return Err(E::Bad("A step must move the issue to another status."));
        }
        // An issue in progress would be taken again, by this step or another one.
        if let Some(progress) = step.progress_id
            && (progress == step.to_id || path.iter().any(|s| s.status_id == progress))
        {
            return Err(E::Bad(
                "The “in progress” status must differ from the status after the work and from the statuses issues are taken from.",
            ));
        }
        if step.kind == "review" && step.return_id.is_none() {
            return Err(E::Bad(
                "For the evaluation, choose where to send back work below the threshold.",
            ));
        }
        if step
            .review_threshold
            .is_some_and(|t| !(t > 0.0 && t <= 10.0))
        {
            return Err(E::Bad(
                "The evaluation threshold must be between 0.1 and 10.",
            ));
        }
        if !REVIEW_RULES.contains(&step.review_rule.as_str()) {
            return Err(E::Bad("Unknown evaluation rule."));
        }
        if !(0..=100).contains(&step.review_returns) {
            return Err(E::Bad("Work can be sent back 0 to 100 times."));
        }
        if step.kind == "council" && step.member_ids.is_empty() {
            return Err(E::Bad("Choose the members of the council."));
        }
        let whom = WHO.iter().find(|(kind, _)| *kind == step.kind);
        if step
            .who
            .as_deref()
            .is_some_and(|who| !whom.unwrap().1.contains(&who))
        {
            return Err(E::Bad("Unknown step of the issue path."));
        }
        if step.who.is_none() && step.agent_id.is_none() {
            return Err(E::Bad("Choose an agent for each step."));
        }
        for agent in step.agent_id.iter().chain(&step.member_ids) {
            name(names, *agent)?;
        }
    }
    Ok(())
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
    if ws.role == Role::App && load(&mut tx, ws.id).await?.is_some() {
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
    let older = input.path.is_none();
    let mut path = match &input.path {
        Some(path) => path.iter().cloned().map(Step::clean).collect(),
        None => input.older_path(&mut tx, ws.id, &names).await?,
    };
    let projects: Vec<(Uuid, Vec<Step>)> = input
        .project_paths
        .iter()
        .map(|(id, steps)| (*id, steps.iter().cloned().map(Step::clean).collect()))
        .collect();
    let mut selected = input.projects.clone();
    selected.extend(input.project_paths.keys());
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
    // A newly enabled agent that has no work in any path takes issues from the status under its own name. Where issues go
    // by the team it gets its work from there.
    let by_team = path
        .iter()
        .chain(projects.iter().flat_map(|(_, steps)| steps))
        .any(|s| s.who.as_deref() == Some("performer"));
    if !older && !by_team {
        let enabled: Vec<Uuid> = sqlx::query_scalar(
            "SELECT s.agent_id FROM agent_settings s JOIN users u ON u.id = s.agent_id
             WHERE u.workspace_id = $1 AND s.enabled",
        )
        .bind(ws.id)
        .fetch_all(&mut *tx)
        .await?;
        for agent in input
            .agents
            .iter()
            .filter(|a| a.enabled && !enabled.contains(&a.id))
        {
            let works = path
                .iter()
                .chain(projects.iter().flat_map(|(_, steps)| steps))
                .any(|s| s.kind == "work" && s.agent_id == Some(agent.id));
            if works {
                continue;
            }
            let own = statuses::own_status(&mut tx, ws.id, name(&names, agent.id)?).await?;
            let next = next_after_work(&path, &statuses::locked(&mut tx, ws.id).await?);
            if let Some(next) = next.filter(|_| path.iter().all(|s| s.status_id != own)) {
                path.push(Step::new("work", own, agent.id, next));
            }
        }
    }
    let statuses = statuses::locked(&mut tx, ws.id).await?;
    check_path(&path, &statuses, &names)?;
    for (_, steps) in &projects {
        check_path(steps, &statuses, &names)?;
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
    // An older app knows only the common path: the paths of projects stay. Archived projects keep theirs for their return.
    sqlx::query(
        "DELETE FROM workflow_steps WHERE workspace_id = $1 AND (project_id IS NULL OR NOT $2
             AND project_id IN (SELECT id FROM projects WHERE workspace_id = $1 AND archived_at IS NULL))",
    )
    .bind(ws.id)
    .bind(older)
    .execute(&mut *tx)
    .await?;
    let mut steps: Vec<(Option<Uuid>, &Step)> = path.iter().map(|s| (None, s)).collect();
    if !older {
        steps.extend(
            projects
                .iter()
                .flat_map(|(id, list)| list.iter().map(move |s| (Some(*id), s))),
        );
        sqlx::query("UPDATE projects SET own_path = id = ANY($2) WHERE workspace_id = $1 AND archived_at IS NULL")
            .bind(ws.id)
            .bind(projects.iter().map(|(id, _)| *id).collect::<Vec<_>>())
            .execute(&mut *tx)
            .await?;
    }
    for (project, step) in steps {
        sqlx::query(
            "INSERT INTO workflow_steps (workspace_id, project_id, kind, status_id, agent_id, member_ids,
                 progress_id, to_id, return_id, agent_back, review_threshold, review_rule, review_returns, who)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)",
        )
        .bind(ws.id)
        .bind(project)
        .bind(&step.kind)
        .bind(step.status_id)
        .bind(step.agent_id)
        .bind(&step.member_ids)
        .bind(step.progress_id)
        .bind(step.to_id)
        .bind(step.return_id)
        .bind(step.agent_back)
        .bind(step.review_threshold)
        .bind(&step.review_rule)
        .bind(step.review_returns)
        .bind(&step.who)
        .execute(&mut *tx)
        .await?;
    }
    if let Some(lead) = input.lead_id {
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
