//! Releases of a project ("Releases" in `docs/api.md`): one commit that computers build and send out, each for its system.
//! The commands are in the project's own file and never come from here: an app reads them at the commit, and its owner allows
//! them on that computer. Here is only which computer does what, and how far it has got.

use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, Ws, access},
    automation::{AWAY, announce},
    computers, text,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, types::Json as Stored};
use std::collections::BTreeMap;
use uuid::Uuid;

/// The page shows this many, the last ones.
const SHOWN: i64 = 30;
const TARGETS: usize = 10;
const OUTPUTS: usize = 20;
/// Characters of a log that are kept.
const LOG: usize = 60_000;
const MISSING: &str = "Release not found.";
const BUSY: &str = "The project already has a release in progress. Wait for it or stop it.";
const NOWHERE: &str = "There is no computer to build this platform. Connect the Domovoi app on a computer with the right system and choose the project folder in it.";
/// Whether the app may work on the target `t`: the final one waits for all the others.
const OPEN: &str = "(t.state IN ('approval', 'running') OR t.state = 'waiting' AND (NOT t.final OR NOT EXISTS (
    SELECT 1 FROM shipment_targets b WHERE b.shipment_id = t.shipment_id AND NOT b.final AND b.state <> 'done')))";

/* ---------- What a computer tells of the project's file ---------- */

#[derive(Serialize, Deserialize)]
pub(crate) struct Commit {
    pub sha: String,
    pub subject: String,
    at: DateTime<Utc>,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct Target {
    pub name: String,
    pub os: String,
    /// It starts after all the others.
    check: bool,
}

impl Commit {
    pub(crate) fn valid(&self) -> bool {
        self.sha.len() == 40
            && self.sha.bytes().all(|b| b.is_ascii_hexdigit())
            && self.subject.chars().count() <= 200
    }
}

/// The file `.domovoi/release.json` at the last pushed commit, without its commands.
#[derive(Serialize, Deserialize)]
pub struct Plan {
    project: Uuid,
    pub(crate) commit: Commit,
    #[serde(default)]
    channels: Vec<String>,
    #[serde(default)]
    pub(crate) targets: Vec<Target>,
    /// What is wrong with the file; there are no targets then.
    #[serde(default)]
    pub(crate) error: Option<String>,
}

impl Plan {
    pub(crate) fn valid(&self) -> bool {
        let short = |value: &str, max: usize| (1..=max).contains(&value.chars().count());
        self.commit.valid()
            && self.channels.len() <= TARGETS
            && self.channels.iter().all(|c| short(c, 60))
            && self.targets.len() <= TARGETS
            && self.targets.iter().all(|t| {
                short(&t.name, 60) && ["macos", "windows", "linux"].contains(&t.os.as_str())
            })
            && self.error.as_ref().is_none_or(|e| short(e, 300))
    }
}

/// As the computer with the newest commit tells it. field: of its report, `shipping` or `testBuilds` (`test_builds.rs`).
pub(crate) async fn plan(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    field: &str,
) -> R<Option<Plan>> {
    let found: Option<Stored<Plan>> = sqlx::query_scalar(
        "SELECT s FROM computers c CROSS JOIN LATERAL jsonb_array_elements(
             CASE jsonb_typeof(c.report -> $3) WHEN 'array' THEN c.report -> $3 ELSE '[]' END) s
         WHERE c.workspace_id = $1 AND s ->> 'project' = $2::text
         ORDER BY (s -> 'commit' ->> 'at')::timestamptz DESC, c.reported_at DESC LIMIT 1",
    )
    .bind(workspace)
    .bind(project)
    .bind(field)
    .fetch_optional(conn)
    .await?;
    Ok(found.map(|plan| plan.0))
}

#[derive(Serialize, FromRow)]
struct Builder {
    id: Uuid,
    name: String,
    online: bool,
}

/// The computer that builds for a system: one that is on and has the project's folder, better the one the project is given to.
async fn builder(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Uuid,
    os: &str,
) -> R<Option<Builder>> {
    Ok(sqlx::query_as(
        "SELECT * FROM (
             SELECT c.id, c.name, COALESCE(c.reported_at > now() - $4::interval, false) AS online,
                    c.id = COALESCE((SELECT computer_id FROM projects WHERE id = $2), main_computer($1)) AS own,
                    c.reported_at
             FROM computers c
             WHERE c.workspace_id = $1 AND c.os = $3 AND jsonb_typeof(c.report -> 'shipping') = 'array'
               AND c.report -> 'projects' ? $2::text) x
         ORDER BY online DESC, own DESC NULLS LAST, reported_at DESC LIMIT 1",
    )
    .bind(workspace)
    .bind(project)
    .bind(os)
    .bind(AWAY)
    .fetch_optional(conn)
    .await?)
}

/* ---------- The site ---------- */

fn view(filter: &str) -> String {
    format!(
        "SELECT json_build_object('id', s.id, 'projectId', s.project_id, 'channel', s.channel,
             'commit', json_build_object('sha', s.commit_sha, 'subject', s.commit_subject),
             'creator', json_build_object('id', u.id, 'name', u.name, 'kind', u.kind), 'createdAt', s.created_at,
             'state', CASE WHEN x.open THEN 'running' WHEN x.done THEN 'done' WHEN x.failed THEN 'failed' ELSE 'stopped' END,
             'targets', x.targets)
         FROM shipments s JOIN users u ON u.id = s.creator_id CROSS JOIN LATERAL (
             SELECT bool_or({OPEN}) AS open, bool_and(t.state = 'done') AS done, bool_or(t.state = 'failed') AS failed,
                    json_agg(json_build_object('id', t.id, 'name', t.name, 'os', t.os, 'check', t.final,
                        'computer', CASE WHEN c.id IS NOT NULL THEN json_build_object('id', c.id, 'name', c.name,
                            'online', COALESCE(c.reported_at > now() - '{AWAY}'::interval, false)) END,
                        'state', t.state, 'step', t.step, 'steps', t.steps, 'note', t.note, 'outputs', t.outputs,
                        'startedAt', t.started_at, 'finishedAt', t.finished_at) ORDER BY t.position) AS targets
             FROM shipment_targets t LEFT JOIN computers c ON c.id = t.computer_id WHERE t.shipment_id = s.id) x
         WHERE s.workspace_id = $1 AND {filter} ORDER BY s.created_at DESC, s.id LIMIT $3"
    )
}

/// The releases of a project and what the next one would be.
async fn answer(app: &App, workspace: Uuid, project: Uuid) -> R<Json<Value>> {
    let mut conn = app.pool.acquire().await?;
    let shipments: Vec<Value> = sqlx::query_scalar(&view("s.project_id = $2"))
        .bind(workspace)
        .bind(project)
        .bind(SHOWN)
        .fetch_all(&mut *conn)
        .await?;
    let plan = match plan(&mut conn, workspace, project, "shipping").await? {
        Some(plan) => {
            let mut targets = Vec::new();
            for t in &plan.targets {
                let computer = builder(&mut conn, workspace, project, &t.os).await?;
                targets.push(
                    json!({"name": t.name, "os": t.os, "check": t.check, "computer": computer}),
                );
            }
            Some(
                json!({"commit": plan.commit, "channels": plan.channels, "targets": targets, "error": plan.error}),
            )
        }
        None => None,
    };
    Ok(Json(json!({"plan": plan, "shipments": shipments})))
}

/// Keeps two releases of one project from starting at once.
async fn lock(conn: &mut PgConnection, workspace: Uuid, project: Uuid) -> R<()> {
    sqlx::query("SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL FOR UPDATE")
        .bind(project)
        .bind(workspace)
        .fetch_optional(conn)
        .await?
        .map(|_| ())
        .ok_or(E::NotFound("Project not found."))
}

async fn is_open(conn: &mut PgConnection, project: Uuid, except: Option<Uuid>) -> R<bool> {
    Ok(sqlx::query_scalar(&format!(
        "SELECT EXISTS (SELECT 1 FROM shipment_targets t JOIN shipments s ON s.id = t.shipment_id
                        WHERE s.project_id = $1 AND s.id IS DISTINCT FROM $2 AND {OPEN})"
    ))
    .bind(project)
    .bind(except)
    .fetch_one(conn)
    .await?)
}

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    answer(&app, ws.id, project).await
}

#[derive(Deserialize)]
pub struct Input {
    /// The commit the person was shown.
    sha: String,
    channel: Option<String>,
    /// Names of the targets to build; the check comes by itself.
    targets: Vec<String>,
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    lock(&mut tx, ws.id, project).await?;
    if is_open(&mut tx, project, None).await? {
        return Err(E::Conflict(BUSY));
    }
    let plan = plan(&mut tx, ws.id, project, "shipping")
        .await?
        .filter(|plan| plan.error.is_none())
        .ok_or(E::Conflict("Releases are not set up in this project yet."))?;
    if plan.commit.sha != input.sha {
        return Err(E::Conflict(
            "The project has a new commit. Check it and start the release again.",
        ));
    }
    let known = match &input.channel {
        Some(channel) => plan.channels.contains(channel),
        None => plan.channels.is_empty(),
    };
    if !known {
        return Err(E::Bad(
            "Choose where to release. The project file has no such channel.",
        ));
    }
    let chosen: Vec<&Target> = plan
        .targets
        .iter()
        .filter(|t| !t.check && input.targets.contains(&t.name))
        .collect();
    if chosen.is_empty()
        || !input
            .targets
            .iter()
            .all(|n| chosen.iter().any(|t| t.name == *n))
    {
        return Err(E::Bad("Choose platforms from the project file."));
    }
    let (id,): (Uuid,) = sqlx::query_as(
        "INSERT INTO shipments (workspace_id, project_id, creator_id, channel, commit_sha, commit_subject)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(ws.id)
    .bind(project)
    .bind(viewer.id)
    .bind(&input.channel)
    .bind(&plan.commit.sha)
    .bind(&plan.commit.subject)
    .fetch_one(&mut *tx)
    .await?;
    let all = chosen
        .into_iter()
        .chain(plan.targets.iter().filter(|t| t.check));
    for (position, target) in all.enumerate() {
        let computer = builder(&mut tx, ws.id, project, &target.os)
            .await?
            .ok_or(E::Conflict(NOWHERE))?;
        sqlx::query(
            "INSERT INTO shipment_targets (shipment_id, position, name, os, final, computer_id)
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(id)
        .bind(position as i16)
        .bind(&target.name)
        .bind(&target.os)
        .bind(target.check)
        .bind(computer.id)
        .execute(&mut *tx)
        .await?;
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    answer(&app, ws.id, project).await
}

/// The project of a release, locked.
async fn locked(conn: &mut PgConnection, ws: &Ws, id: Uuid) -> R<Uuid> {
    ws.owner()?;
    let project: Uuid =
        sqlx::query_scalar("SELECT project_id FROM shipments WHERE id = $1 AND workspace_id = $2")
            .bind(id)
            .bind(ws.id)
            .fetch_optional(&mut *conn)
            .await?
            .ok_or(E::NotFound(MISSING))?;
    lock(conn, ws.id, project).await?;
    Ok(project)
}

/// Ends what runs and drops what waits; the apps learn of it from their queue.
pub async fn stop(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let project = locked(&mut tx, &ws, id).await?;
    sqlx::query(
        "UPDATE shipment_targets SET state = 'stopped', finished_at = now()
         WHERE shipment_id = $1 AND state IN ('waiting', 'approval', 'running')",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    answer(&app, ws.id, project).await
}

/// Does again whatever failed or was stopped, at the same commit; what is done stays done.
pub async fn retry(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let project = locked(&mut tx, &ws, id).await?;
    if is_open(&mut tx, project, Some(id)).await? {
        return Err(E::Conflict(BUSY));
    }
    let again: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT id, os FROM shipment_targets WHERE shipment_id = $1 AND state IN ('failed', 'stopped') ORDER BY position",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    if again.is_empty() {
        return Err(E::Conflict("This release has nothing to retry."));
    }
    for (target, os) in again {
        let computer = builder(&mut tx, ws.id, project, &os)
            .await?
            .ok_or(E::Conflict(NOWHERE))?;
        sqlx::query(
            "UPDATE shipment_targets SET state = 'waiting', attempt = attempt + 1, computer_id = $2, step = 0, steps = 0,
                 note = '', outputs = '{}', log = '', started_at = NULL, finished_at = NULL WHERE id = $1",
        )
        .bind(target)
        .bind(computer.id)
        .execute(&mut *tx)
        .await?;
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    answer(&app, ws.id, project).await
}

/// Tells of files and commands on the computer, so only owners read it.
pub async fn log(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id, target)): P<(String, Uuid, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let log: String = sqlx::query_scalar(
        "SELECT t.log FROM shipment_targets t JOIN shipments s ON s.id = t.shipment_id
         WHERE t.id = $1 AND s.id = $2 AND s.workspace_id = $3",
    )
    .bind(target)
    .bind(id)
    .bind(ws.id)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::NotFound(MISSING))?;
    Ok(Json(json!({ "log": log })))
}

/* ---------- The app ---------- */

/// What the calling computer has to build now or is building.
pub async fn queue(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let mut conn = app.pool.acquire().await?;
    let own = computers::of(&mut conn, ws.id, &viewer).await?;
    let targets: Vec<Value> = sqlx::query_scalar(&format!(
        "SELECT json_build_object('id', t.id, 'attempt', t.attempt, 'state', t.state, 'projectId', s.project_id,
             'sha', s.commit_sha, 'channel', s.channel, 'name', t.name, 'os', t.os, 'check', t.final,
             'results', (SELECT COALESCE(json_object_agg(b.name, b.outputs), '{{}}') FROM shipment_targets b
                         WHERE b.shipment_id = s.id AND NOT b.final))
         FROM shipment_targets t JOIN shipments s ON s.id = t.shipment_id JOIN projects p ON p.id = s.project_id
         WHERE s.workspace_id = $1 AND t.computer_id = $2 AND p.archived_at IS NULL AND {OPEN}
         ORDER BY s.created_at, t.position"
    ))
    .bind(ws.id)
    .bind(own)
    .fetch_all(&mut *conn)
    .await?;
    Ok(Json(json!({ "targets": targets })))
}

#[derive(Deserialize)]
pub struct Progress {
    attempt: i32,
    state: String,
    #[serde(default)]
    step: i16,
    #[serde(default)]
    steps: i16,
    #[serde(default)]
    note: String,
    #[serde(default)]
    outputs: BTreeMap<String, String>,
    #[serde(default)]
    log: String,
}

/// PostgreSQL keeps no zero bytes in text; of a long log the end matters.
pub(crate) fn tail(log: &str) -> String {
    let log = log.replace('\0', "");
    let extra = log.chars().count().saturating_sub(LOG);
    log.chars().skip(extra).collect()
}

/// How far the computer has got. 409 tells it to stop: the release was stopped or the target is tried anew.
pub async fn progress(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, target)): P<(String, Uuid)>,
    J(input): J<Progress>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let ended = ["done", "failed"].contains(&input.state.as_str());
    if !ended && !["approval", "running"].contains(&input.state.as_str()) {
        return Err(E::Bad("Unknown release state."));
    }
    let outputs = input.outputs.len() <= OUTPUTS
        && input
            .outputs
            .iter()
            .all(|(k, v)| text(k, 60, "").is_ok() && v.chars().count() <= 300);
    if !outputs || input.note.chars().count() > 500 {
        return Err(E::Bad("The release result is recorded incorrectly."));
    }
    let mut tx = app.pool.begin().await?;
    let own = computers::of(&mut tx, ws.id, &viewer).await?;
    let before: Option<(String, i16, String)> = sqlx::query_as(
        "SELECT t.state, t.step, t.note FROM shipment_targets t JOIN shipments s ON s.id = t.shipment_id
         WHERE t.id = $1 AND s.workspace_id = $2 AND t.computer_id = $3 AND t.attempt = $4
           AND t.state IN ('waiting', 'approval', 'running') FOR UPDATE OF t",
    )
    .bind(target)
    .bind(ws.id)
    .bind(own)
    .bind(input.attempt)
    .fetch_optional(&mut *tx)
    .await?;
    let before = before.ok_or(E::Conflict("The release is stopped."))?;
    let note = input.note.replace('\0', "");
    sqlx::query(
        "UPDATE shipment_targets SET state = $2, step = $3, steps = $4, note = $5, outputs = $6, log = $7,
             started_at = CASE WHEN $2 = 'approval' THEN started_at ELSE COALESCE(started_at, now()) END,
             finished_at = CASE WHEN $8 THEN now() END WHERE id = $1",
    )
    .bind(target)
    .bind(&input.state)
    .bind(input.step)
    .bind(input.steps)
    .bind(&note)
    .bind(Stored(&input.outputs))
    .bind(tail(&input.log))
    .bind(ended)
    .execute(&mut *tx)
    .await?;
    // The log alone changes every few seconds: whoever reads it asks for it.
    if before != (input.state, input.step, note) {
        announce(&mut tx, ws.id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- Telegram ---------- */

#[derive(FromRow)]
pub(crate) struct Ended {
    pub user_id: Uuid,
    pub chat_id: i64,
    pub about: Uuid,
    pub at: DateTime<Utc>,
    pub slug: String,
    pub project_id: Uuid,
    pub project: String,
    pub done: bool,
    /// What failed and why, or where the release went.
    pub details: String,
}

/// Releases that have ended since, for whoever started them; one stopped by hand is no news.
pub(crate) async fn ended(app: &App) -> R<Vec<Ended>> {
    Ok(sqlx::query_as(&format!(
        "SELECT l.user_id, l.chat_id, s.id AS about, x.at, w.slug, p.id AS project_id, p.name AS project, x.done,
                CASE WHEN x.done THEN concat_ws(': ', s.channel, x.names) ELSE x.trouble END AS details
         FROM shipments s JOIN workspaces w ON w.id = s.workspace_id
         JOIN projects p ON p.id = s.project_id AND p.archived_at IS NULL
         JOIN members m ON m.workspace_id = w.id AND m.user_id = s.creator_id
         JOIN telegram_links l ON l.user_id = m.user_id AND l.enabled AND l.chat_id IS NOT NULL
         CROSS JOIN LATERAL (
             SELECT bool_or({OPEN}) AS open, bool_and(t.state = 'done') AS done, bool_or(t.state = 'failed') AS failed,
                    max(t.finished_at) AS at, string_agg(t.name, ', ' ORDER BY t.position) FILTER (WHERE NOT t.final) AS names,
                    string_agg(t.name || ': ' || t.note, E'\n' ORDER BY t.position) FILTER (WHERE t.state = 'failed') AS trouble
             FROM shipment_targets t WHERE t.shipment_id = s.id) x
         WHERE NOT x.open AND (x.done OR x.failed) AND x.at > GREATEST(l.since, now() - interval '1 day')
           AND NOT EXISTS (SELECT 1 FROM telegram_notices n
                           WHERE n.user_id = l.user_id AND n.about = s.id AND n.at = x.at)
         ORDER BY x.at"
    ))
    .fetch_all(&app.pool)
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_end_of_a_long_log_is_kept() {
        assert_eq!(tail("a\0b"), "ab");
        let long = format!("{}the end", "я".repeat(LOG));
        assert_eq!(tail(&long).chars().count(), LOG);
        assert!(tail(&long).ends_with("the end"));
    }
}
