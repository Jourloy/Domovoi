//! Builds for a person to try ("Test builds" in `docs/api.md`): an issue comes to a status, one of the computers builds the
//! main branch, and its app hands the result to the computers that want it over their local network. The database puts a build
//! in line (`build_for_test`), whoever moved the issue. The commands and the result never come here: only who builds, who
//! waits for it and where it listens.

use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, Ws, access},
    automation::{AWAY, announce},
    computers, issues,
    shipments::{self, Commit, Plan},
    text,
};
use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, types::Json as Stored};
use std::{collections::BTreeMap, net::Ipv4Addr};
use uuid::Uuid;

/// The page shows this many, the last ones; the logs of older ones are not kept.
const SHOWN: i64 = 30;
const BUILDS: usize = 9;
const ADDRESSES: usize = 20;
const MISSING: &str = "Build not found.";
const NOWHERE: &str = "There is no computer to make this build. Connect the Domovoi app on a computer with the right system and choose the project folder in it.";
/// Whether the computer `c` can make a build for the system $3 of the project $2: it has the folder and an app that knows how.
const BUILDER: &str =
    "c.workspace_id = $1 AND c.os = $3 AND jsonb_typeof(c.report -> 'testBuilds') = 'array'
    AND c.report -> 'projects' ? $2::text";

async fn plan(conn: &mut PgConnection, workspace: Uuid, project: Uuid) -> R<Option<Plan>> {
    shipments::plan(conn, workspace, project, "testBuilds").await
}

/* ---------- The site ---------- */

fn view(filter: &str) -> String {
    format!(
        "SELECT json_build_object('id', b.id, 'projectId', b.project_id, 'name', b.name, 'state', b.state,
             'commit', CASE WHEN b.commit_sha IS NOT NULL THEN json_build_object('sha', b.commit_sha, 'subject', b.commit_subject) END,
             'computer', CASE WHEN c.id IS NOT NULL THEN json_build_object('id', c.id, 'name', c.name,
                 'online', COALESCE(c.reported_at > now() - '{AWAY}'::interval, false)) END,
             'step', b.step, 'steps', b.steps, 'note', b.note, 'size', b.size,
             'createdAt', b.created_at, 'startedAt', b.started_at, 'finishedAt', b.finished_at,
             'issues', (SELECT COALESCE(json_agg(json_build_object('identifier', w.key || '-' || i.number, 'title', i.title)
                                                 ORDER BY i.number), '[]')
                        FROM test_build_issues x JOIN issues i ON i.id = x.issue_id AND i.archived_at IS NULL
                        JOIN workspaces w ON w.id = i.workspace_id WHERE x.build_id = b.id),
             'copies', (SELECT COALESCE(json_agg(json_build_object('state', x.state, 'received', x.received, 'note', x.note,
                            'finishedAt', x.finished_at, 'computer', json_build_object('id', d.id, 'name', d.name,
                                'online', COALESCE(d.reported_at > now() - '{AWAY}'::interval, false))) ORDER BY d.name, d.id), '[]')
                        FROM test_build_copies x JOIN computers d ON d.id = x.computer_id WHERE x.build_id = b.id))
         FROM test_builds b LEFT JOIN computers c ON c.id = b.computer_id
         WHERE b.workspace_id = $1 AND {filter} ORDER BY b.created_at DESC, b.id LIMIT $3"
    )
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Rule {
    status_id: Option<Uuid>,
    /// The name of a build → the computers that get it.
    #[sqlx(json)]
    builds: Value,
}

async fn answer(app: &App, workspace: Uuid, project: Uuid) -> R<Json<Value>> {
    let mut conn = app.pool.acquire().await?;
    let builds: Vec<Value> = sqlx::query_scalar(&view("b.project_id = $2"))
        .bind(workspace)
        .bind(project)
        .bind(SHOWN)
        .fetch_all(&mut *conn)
        .await?;
    let rule: Option<Rule> = sqlx::query_as(
        "SELECT r.status_id, r.builds FROM test_build_rules r JOIN projects p ON p.id = r.project_id
         WHERE r.project_id = $2 AND p.workspace_id = $1",
    )
    .bind(workspace)
    .bind(project)
    .fetch_optional(&mut *conn)
    .await?;
    let plan = match plan(&mut conn, workspace, project).await? {
        Some(plan) => {
            let mut targets = Vec::new();
            for t in &plan.targets {
                let computers: Vec<Value> = sqlx::query_scalar(&format!(
                    "SELECT json_build_object('id', c.id, 'name', c.name,
                         'online', COALESCE(c.reported_at > now() - $4::interval, false))
                     FROM computers c WHERE {BUILDER} ORDER BY c.name, c.id"
                ))
                .bind(workspace)
                .bind(project)
                .bind(&t.os)
                .bind(AWAY)
                .fetch_all(&mut *conn)
                .await?;
                targets.push(json!({"name": t.name, "os": t.os, "computers": computers}));
            }
            Some(json!({"commit": plan.commit, "builds": targets, "error": plan.error}))
        }
        None => None,
    };
    Ok(Json(json!({"plan": plan, "rule": rule, "builds": builds})))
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

/// The last builds an issue is in, newest first.
pub async fn of_issue(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let filter = "b.id IN (SELECT build_id FROM test_build_issues WHERE issue_id = $2)";
    let builds: Vec<Value> = sqlx::query_scalar(&view(filter))
        .bind(ws.id)
        .bind(issue)
        .bind(SHOWN)
        .fetch_all(&app.pool)
        .await?;
    Ok(Json(json!({ "builds": builds })))
}

/// The project, unless it is in the archive, locked: whether its work ends in the main branch on the server.
async fn lock(conn: &mut PgConnection, workspace: Uuid, project: Uuid) -> R<bool> {
    sqlx::query_scalar(
        "SELECT push_main FROM projects WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL FOR UPDATE",
    )
    .bind(project)
    .bind(workspace)
    .fetch_optional(conn)
    .await?
    .ok_or(E::NotFound("Project not found."))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleInput {
    status_id: Option<Uuid>,
    builds: BTreeMap<String, Vec<Uuid>>,
}

/// What is built and when, and who gets it. No builds: nothing is.
pub async fn set(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<RuleInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    if input.builds.len() > BUILDS || input.builds.keys().any(|name| text(name, 60, "").is_err()) {
        return Err(E::Bad("Choose builds from the project file."));
    }
    let mut tx = app.pool.begin().await?;
    let push_main = lock(&mut tx, ws.id, project).await?;
    if input.builds.is_empty() {
        sqlx::query("DELETE FROM test_build_rules WHERE project_id = $1")
            .bind(project)
            .execute(&mut *tx)
            .await?;
    } else {
        if let Some(status) = input.status_id {
            let known: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM statuses WHERE id = $1 AND workspace_id = $2 AND type <> 'canceled')",
            )
            .bind(status)
            .bind(ws.id)
            .fetch_one(&mut *tx)
            .await?;
            if !known {
                return Err(E::Bad(
                    "Choose a status of the workspace, but not a canceled one.",
                ));
            }
            // Otherwise the work may be only on the computer of the agent, and the build would be without it.
            if !push_main {
                return Err(E::Bad(
                    "A build by status takes the main branch on the server. Turn on finishing work there for the project in the agent settings.",
                ));
            }
        }
        let mut ids: Vec<Uuid> = input.builds.values().flatten().copied().collect();
        ids.sort_unstable();
        ids.dedup();
        let known: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM computers WHERE workspace_id = $1 AND id = ANY($2)",
        )
        .bind(ws.id)
        .bind(&ids)
        .fetch_one(&mut *tx)
        .await?;
        if known as usize != ids.len() {
            return Err(E::Bad("Device not found. It may have been disconnected."));
        }
        sqlx::query(
            "INSERT INTO test_build_rules (project_id, status_id, builds) VALUES ($1, $2, $3)
             ON CONFLICT (project_id) DO UPDATE SET status_id = $2, builds = $3",
        )
        .bind(project)
        .bind(input.status_id)
        .bind(Stored(&input.builds))
        .execute(&mut *tx)
        .await?;
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    answer(&app, ws.id, project).await
}

#[derive(Deserialize)]
pub struct Input {
    name: String,
}

/// By hand: also what failed or was stopped, for the same issues.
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
    let plan = plan(&mut tx, ws.id, project)
        .await?
        .filter(|plan| plan.error.is_none())
        .ok_or(E::Conflict(
            "Test builds are not set up in this project yet.",
        ))?;
    let target = plan
        .targets
        .iter()
        .find(|t| t.name == input.name)
        .ok_or(E::Bad("The project file has no such build."))?;
    let able: bool = sqlx::query_scalar(&format!(
        "SELECT EXISTS (SELECT 1 FROM computers c WHERE {BUILDER})"
    ))
    .bind(ws.id)
    .bind(project)
    .bind(&target.os)
    .fetch_one(&mut *tx)
    .await?;
    if !able {
        return Err(E::Conflict(NOWHERE));
    }
    sqlx::query("SELECT queue_test_build($1, $2)")
        .bind(project)
        .bind(&target.name)
        .execute(&mut *tx)
        .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    answer(&app, ws.id, project).await
}

pub async fn stop(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let project: Uuid = sqlx::query_scalar(
        "UPDATE test_builds SET state = 'stopped', finished_at = now()
         WHERE id = $1 AND workspace_id = $2 AND state IN ('waiting', 'approval', 'running') RETURNING project_id",
    )
    .bind(id)
    .bind(ws.id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::Conflict("The build has already ended."))?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    answer(&app, ws.id, project).await
}

/// Tells of files and commands on the computer, so only owners read it.
pub async fn log(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let log: String =
        sqlx::query_scalar("SELECT log FROM test_builds WHERE id = $1 AND workspace_id = $2")
            .bind(id)
            .bind(ws.id)
            .fetch_optional(&app.pool)
            .await?
            .ok_or(E::NotFound(MISSING))?;
    Ok(Json(json!({ "log": log })))
}

/* ---------- The apps ---------- */

/// The workspace and the computer that calls.
async fn caller(app: &App, viewer: &Viewer, slug: &str) -> R<(Ws, Uuid)> {
    let ws = access(app, viewer, slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let mut conn = app.pool.acquire().await?;
    let own = computers::of(&mut conn, ws.id, viewer)
        .await?
        .ok_or(E::Forbidden)?;
    Ok((ws, own))
}

#[derive(FromRow)]
struct Waiting {
    id: Uuid,
    project_id: Uuid,
    name: String,
    state: String,
}

/// What the calling computer may build, has to hand over and is to get.
pub async fn queue(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let (ws, own) = caller(&app, &viewer, &slug).await?;
    let mut conn = app.pool.acquire().await?;
    let found: Vec<Waiting> = sqlx::query_as(
        "SELECT b.id, b.project_id, b.name, b.state FROM test_builds b
         JOIN projects p ON p.id = b.project_id AND p.archived_at IS NULL JOIN computers c ON c.id = $2
         WHERE b.workspace_id = $1 AND (b.state IN ('approval', 'running') AND b.computer_id = $2
             OR b.state = 'waiting' AND c.report -> 'projects' ? b.project_id::text)
         ORDER BY b.created_at, b.id",
    )
    .bind(ws.id)
    .bind(own)
    .fetch_all(&mut *conn)
    .await?;
    let os: Option<String> = sqlx::query_scalar("SELECT os FROM computers WHERE id = $1")
        .bind(own)
        .fetch_one(&mut *conn)
        .await?;
    let mut builds = Vec::new();
    for b in found {
        // The file says which system builds it; a build that is not in it any more waits for a file that has it.
        let ours = b.state != "waiting"
            || plan(&mut conn, ws.id, b.project_id)
                .await?
                .is_some_and(|plan| {
                    plan.targets
                        .iter()
                        .any(|t| t.name == b.name && Some(&t.os) == os.as_ref())
                });
        if ours {
            builds.push(json!({"id": b.id, "projectId": b.project_id, "name": b.name, "os": os, "state": b.state}));
        }
    }
    // A computer that made the build itself takes the result from its own disk: nothing is sent.
    let sends: Vec<Value> = sqlx::query_scalar(
        "SELECT json_build_object('id', b.id, 'computer', json_build_object('id', d.id, 'name', d.name),
             'to', CASE WHEN x.state = 'ready' AND d.id <> $2 AND d.report ->> 'peer' IS NOT NULL
                        THEN json_build_object('addresses', x.addresses, 'port', x.port, 'peer', d.report ->> 'peer') END)
         FROM test_build_copies x JOIN test_builds b ON b.id = x.build_id JOIN computers d ON d.id = x.computer_id
         WHERE b.workspace_id = $1 AND b.computer_id = $2 AND x.state <> 'done' ORDER BY b.created_at, d.id",
    )
    .bind(ws.id)
    .bind(own)
    .fetch_all(&mut *conn)
    .await?;
    let receives: Vec<Value> = sqlx::query_scalar(
        "SELECT json_build_object('id', b.id, 'projectId', p.id, 'project', p.name, 'name', b.name, 'size', b.size,
             'commit', b.commit_sha, 'issues', (SELECT COALESCE(json_agg(w.key || '-' || i.number ORDER BY i.number), '[]')
                 FROM test_build_issues y JOIN issues i ON i.id = y.issue_id JOIN workspaces w ON w.id = i.workspace_id
                 WHERE y.build_id = b.id),
             'from', json_build_object('id', c.id, 'name', c.name, 'peer', c.report ->> 'peer',
                 'online', COALESCE(c.reported_at > now() - $3::interval, false)))
         FROM test_build_copies x JOIN test_builds b ON b.id = x.build_id
         JOIN projects p ON p.id = b.project_id AND p.archived_at IS NULL JOIN computers c ON c.id = b.computer_id
         WHERE b.workspace_id = $1 AND x.computer_id = $2 AND x.state <> 'done' ORDER BY b.created_at, b.id",
    )
    .bind(ws.id)
    .bind(own)
    .bind(AWAY)
    .fetch_all(&mut *conn)
    .await?;
    Ok(Json(
        json!({"builds": builds, "sends": sends, "receives": receives}),
    ))
}

#[derive(Deserialize)]
pub struct Progress {
    state: String,
    #[serde(default)]
    step: i16,
    #[serde(default)]
    steps: i16,
    #[serde(default)]
    note: String,
    #[serde(default)]
    log: String,
    commit: Option<Commit>,
    /// Bytes of the result.
    #[serde(default)]
    size: i64,
}

/// How far a build has got; with the first word of it the computer takes it. 409 tells it to stop: the build was stopped or
/// another computer has it.
pub async fn progress(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Progress>,
) -> R<StatusCode> {
    let (ws, own) = caller(&app, &viewer, &slug).await?;
    let ended = ["done", "failed"].contains(&input.state.as_str());
    if !ended && !["approval", "running"].contains(&input.state.as_str()) {
        return Err(E::Bad("Unknown build state."));
    }
    let commit = input.commit.as_ref().is_none_or(Commit::valid);
    if !commit || input.note.chars().count() > 500 || input.size < 0 {
        return Err(E::Bad("The build result is recorded incorrectly."));
    }
    let mut tx = app.pool.begin().await?;
    let before: Option<(String, i16, String)> = sqlx::query_as(
        "SELECT state, step, note FROM test_builds WHERE id = $1 AND workspace_id = $2
           AND (state = 'waiting' OR state IN ('approval', 'running') AND computer_id = $3) FOR UPDATE",
    )
    .bind(id)
    .bind(ws.id)
    .bind(own)
    .fetch_optional(&mut *tx)
    .await?;
    let before = before.ok_or(E::Conflict("The build is stopped."))?;
    let note = input.note.replace('\0', "");
    sqlx::query(
        "UPDATE test_builds SET state = $2, step = $3, steps = $4, note = $5, log = $6, computer_id = $7, size = $8,
             commit_sha = COALESCE($9, commit_sha), commit_subject = COALESCE($10, commit_subject),
             started_at = CASE WHEN $2 = 'approval' THEN started_at ELSE COALESCE(started_at, now()) END,
             finished_at = CASE WHEN $11 THEN now() END WHERE id = $1",
    )
    .bind(id)
    .bind(&input.state)
    .bind(input.step)
    .bind(input.steps)
    .bind(&note)
    .bind(shipments::tail(&input.log))
    .bind(own)
    .bind(input.size)
    .bind(input.commit.as_ref().map(|c| &c.sha))
    .bind(input.commit.as_ref().map(|c| c.subject.replace('\0', "")))
    .bind(ended)
    .execute(&mut *tx)
    .await?;
    if input.state == "done" {
        hand_out(&mut tx, id).await?;
    }
    // The log alone changes every few seconds: whoever reads it asks for it.
    if before != (input.state, input.step, note) {
        announce(&mut tx, ws.id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The result goes to whoever wants it now, instead of what is still on its way from older builds.
async fn hand_out(conn: &mut PgConnection, id: Uuid) -> R<()> {
    for query in [
        "DELETE FROM test_build_copies x USING test_builds b, test_builds n WHERE n.id = $1 AND b.id = x.build_id
           AND b.project_id = n.project_id AND b.name = n.name AND b.created_at < n.created_at AND x.state <> 'done'",
        "INSERT INTO test_build_copies (build_id, computer_id)
         SELECT DISTINCT n.id, c.id FROM test_builds n JOIN test_build_rules r ON r.project_id = n.project_id
         CROSS JOIN LATERAL jsonb_array_elements_text(r.builds -> n.name) x(id)
         JOIN computers c ON c.id = x.id::uuid AND c.workspace_id = n.workspace_id
         WHERE n.id = $1 AND NOT EXISTS (SELECT 1 FROM test_builds b WHERE b.project_id = n.project_id AND b.name = n.name
                                         AND b.created_at > n.created_at AND b.state = 'done')",
        "UPDATE test_builds b SET log = '' FROM test_builds n WHERE n.id = $1 AND b.project_id = n.project_id AND b.log <> ''
           AND b.id NOT IN (SELECT id FROM test_builds WHERE project_id = n.project_id ORDER BY created_at DESC LIMIT 30)",
    ] {
        sqlx::query(query).bind(id).execute(&mut *conn).await?;
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct Copy {
    state: String,
    #[serde(default)]
    addresses: Vec<String>,
    #[serde(default)]
    port: u16,
    #[serde(default)]
    received: i64,
    #[serde(default)]
    note: String,
}

/// The app only connects to computers beside it.
fn local(address: &str) -> bool {
    address
        .parse::<Ipv4Addr>()
        .is_ok_and(|ip| ip.is_private() || ip.is_link_local())
}

/// What the computer that gets the result tells: where it listens, how much it has got, what is in the way. 409: the result
/// is not for it any more.
pub async fn receive(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Copy>,
) -> R<StatusCode> {
    let (ws, own) = caller(&app, &viewer, &slug).await?;
    let ready = input.state == "ready";
    if !["waiting", "ready", "done"].contains(&input.state.as_str())
        || ready && (input.addresses.is_empty() || input.port == 0)
        || input.addresses.len() > ADDRESSES
        || !input.addresses.iter().all(|a| local(a))
        || input.received < 0
        || input.note.chars().count() > 500
    {
        return Err(E::Bad("The state of the copy is recorded incorrectly."));
    }
    let mut tx = app.pool.begin().await?;
    let changed: Option<bool> = sqlx::query_scalar(
        "WITH old AS (SELECT x.* FROM test_build_copies x JOIN test_builds b ON b.id = x.build_id
                      WHERE x.build_id = $1 AND x.computer_id = $2 AND b.workspace_id = $3 AND x.state <> 'done' FOR UPDATE OF x)
         UPDATE test_build_copies x SET state = $4, addresses = $5, port = $6, received = $7, note = $8,
             finished_at = CASE WHEN $4 = 'done' THEN now() END
         FROM old WHERE x.build_id = old.build_id AND x.computer_id = old.computer_id
         RETURNING (old.state, old.addresses, old.port, old.note) IS DISTINCT FROM (x.state, x.addresses, x.port, x.note)",
    )
    .bind(id)
    .bind(own)
    .bind(ws.id)
    .bind(&input.state)
    .bind(if ready { &input.addresses[..] } else { &[] })
    .bind(if ready { i32::from(input.port) } else { 0 })
    .bind(input.received)
    .bind(input.note.replace('\0', ""))
    .fetch_optional(&mut *tx)
    .await?;
    if changed.ok_or(E::Conflict("This build is not needed here any more."))? {
        announce(&mut tx, ws.id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct Trouble {
    note: String,
}

/// Why the computer that has the result could not hand it over; it tries again.
pub async fn send(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id, computer)): P<(String, Uuid, Uuid)>,
    J(input): J<Trouble>,
) -> R<StatusCode> {
    let (ws, own) = caller(&app, &viewer, &slug).await?;
    if input.note.chars().count() > 500 {
        return Err(E::Bad("The state of the copy is recorded incorrectly."));
    }
    let mut tx = app.pool.begin().await?;
    let done = sqlx::query(
        "UPDATE test_build_copies x SET note = $5 FROM test_builds b
         WHERE b.id = x.build_id AND x.build_id = $1 AND x.computer_id = $2 AND b.computer_id = $3 AND b.workspace_id = $4
           AND x.state <> 'done' AND x.note <> $5",
    )
    .bind(id)
    .bind(computer)
    .bind(own)
    .bind(ws.id)
    .bind(input.note.replace('\0', ""))
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() > 0 {
        announce(&mut tx, ws.id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_addresses_of_a_local_network_are_passed_on() {
        for good in ["192.168.1.7", "10.0.0.2", "172.16.4.1", "169.254.3.3"] {
            assert!(local(good), "{good}");
        }
        for bad in [
            "127.0.0.1",
            "8.8.8.8",
            "172.32.0.1",
            "0.0.0.0",
            "fe80::1",
            "mac.local",
            "",
        ] {
            assert!(!local(bad), "{bad}");
        }
    }
}
