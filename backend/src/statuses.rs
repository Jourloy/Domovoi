//! Statuses of a workspace: the columns of its board.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    automation, issues, text, unique,
};
use axum::{Json, body::Bytes, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

/// Names are English, as in Linear: agents' prompts rely on them.
const DEFAULT_STATUSES: [(&str, &str); 7] = [
    ("Backlog", "backlog"),
    ("Todo", "unstarted"),
    ("In Progress", "started"),
    ("Testing", "started"),
    ("In Review", "started"),
    ("Done", "completed"),
    ("Canceled", "canceled"),
];
pub const STATUS_TYPES: [&str; 5] = ["backlog", "unstarted", "started", "completed", "canceled"];
/// A workspace never runs out of these: the last one is not deleted and keeps its type.
const REQUIRED_TYPES: [&str; 3] = ["unstarted", "completed", "canceled"];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub id: Uuid,
    pub name: String,
    #[serde(rename = "type")]
    #[sqlx(rename = "type")]
    pub kind: String,
    pub position: i32,
    /// The agent that takes issues from it; only in the statuses of a workspace, not in those of issues.
    #[sqlx(default)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_id: Option<Uuid>,
}

fn clean_status_name(name: &str) -> R<String> {
    text(name, 40, "Enter a status name, up to 40 characters.")
}

fn clean_type(kind: &str) -> R<String> {
    if !STATUS_TYPES.contains(&kind) {
        return Err(E::Bad("Unknown status type."));
    }
    Ok(kind.to_owned())
}

fn rank(kind: &str) -> usize {
    STATUS_TYPES
        .iter()
        .position(|t| *t == kind)
        .unwrap_or(STATUS_TYPES.len())
}

/// Where a new status of `kind` goes: after the last status of its type, or, without one,
/// after the last status of an earlier type.
pub fn insert_position(statuses: &[Status], kind: &str) -> i32 {
    let after = |same: bool| {
        statuses
            .iter()
            .filter(|s| {
                if same {
                    s.kind == kind
                } else {
                    rank(&s.kind) < rank(kind)
                }
            })
            .map(|s| s.position + 1)
            .max()
    };
    after(true).or_else(|| after(false)).unwrap_or(0)
}

/// By position.
pub async fn load(pool: impl PgExecutor<'_>, workspace: Uuid) -> sqlx::Result<Vec<Status>> {
    sqlx::query_as(
        "SELECT id, name, type, position, agent_id FROM statuses WHERE workspace_id = $1 ORDER BY position, name",
    )
    .bind(workspace)
    .fetch_all(pool)
    .await
}

/// The statuses of a new workspace.
pub async fn insert_defaults(conn: &mut PgConnection, workspace: Uuid) -> R<()> {
    for (position, (status, kind)) in DEFAULT_STATUSES.iter().enumerate() {
        sqlx::query(
            "INSERT INTO statuses (workspace_id, name, type, position) VALUES ($1, $2, $3, $4)",
        )
        .bind(workspace)
        .bind(status)
        .bind(kind)
        .bind(position as i32)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// Locks the workspace (status changes go one at a time) and reads its statuses.
pub(crate) async fn locked(conn: &mut PgConnection, workspace: Uuid) -> R<Vec<Status>> {
    sqlx::query("SELECT id FROM workspaces WHERE id = $1 FOR UPDATE")
        .bind(workspace)
        .execute(&mut *conn)
        .await?;
    Ok(sqlx::query_as(
        "SELECT id, name, type, position, agent_id FROM statuses WHERE workspace_id = $1 ORDER BY position, name",
    )
    .bind(workspace)
    .fetch_all(&mut *conn)
    .await?)
}

/// Writes positions 0..n-1 in the given order.
async fn renumber(conn: &mut PgConnection, order: &[Uuid]) -> R<()> {
    for (position, id) in order.iter().enumerate() {
        sqlx::query("UPDATE statuses SET position = $2 WHERE id = $1 AND position <> $2")
            .bind(id)
            .bind(position as i32)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

async fn status(pool: &PgPool, id: Uuid) -> R<Status> {
    Ok(
        sqlx::query_as("SELECT id, name, type, position, agent_id FROM statuses WHERE id = $1")
            .bind(id)
            .fetch_one(pool)
            .await?,
    )
}

#[derive(Deserialize)]
pub struct StatusInput {
    name: String,
    #[serde(rename = "type")]
    kind: String,
}

async fn add_status(
    conn: &mut PgConnection,
    workspace: Uuid,
    statuses: &[Status],
    name: &str,
    kind: &str,
) -> R<Uuid> {
    let position = insert_position(statuses, kind);
    sqlx::query(
        "UPDATE statuses SET position = position + 1 WHERE workspace_id = $1 AND position >= $2",
    )
    .bind(workspace)
    .bind(position)
    .execute(&mut *conn)
    .await?;
    let (id,): (Uuid,) = sqlx::query_as(
        "INSERT INTO statuses (workspace_id, name, type, position) VALUES ($1, $2, $3, $4) RETURNING id",
    )
    .bind(workspace)
    .bind(name)
    .bind(kind)
    .bind(position)
    .fetch_one(conn)
    .await
    .map_err(|e| unique(e, "A status with this name already exists."))?;
    Ok(id)
}

pub async fn status_create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<StatusInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let name = clean_status_name(&input.name)?;
    let kind = clean_type(&input.kind)?;
    let mut tx = app.pool.begin().await?;
    let statuses = locked(&mut tx, ws.id).await?;
    let id = add_status(&mut tx, ws.id, &statuses, &name, &kind).await?;
    tx.commit().await?;
    Ok(Json(json!({"status": status(&app.pool, id).await?})))
}

#[derive(Deserialize)]
pub struct StatusPatch {
    name: Option<String>,
    #[serde(rename = "type")]
    kind: Option<String>,
    position: Option<i32>,
}

/// Statuses of agents do not count: an issue put there does not wait, it starts.
fn last_of_its_type(statuses: &[Status], status: &Status) -> bool {
    REQUIRED_TYPES.contains(&status.kind.as_str())
        && !statuses
            .iter()
            .any(|s| s.id != status.id && s.kind == status.kind && s.agent_id.is_none())
}

const AGENT_S: E = E::Conflict(
    "Issues are given to an agent in this status. It changes and goes together with the agent.",
);

/// A name for the status of an agent that no other status has.
fn free_name(statuses: &[Status], name: &str) -> String {
    let taken = |name: &str| {
        statuses
            .iter()
            .any(|s| s.name.to_lowercase() == name.to_lowercase())
    };
    let cut = |most: usize| name.chars().take(most).collect::<String>();
    std::iter::once(cut(40))
        .chain((2..).map(|n| format!("{} {n}", cut(36))))
        .find(|name| !taken(name))
        .unwrap()
}

/// A new agent gets the status it takes issues from.
pub(crate) async fn add_agent(
    conn: &mut PgConnection,
    workspace: Uuid,
    agent: Uuid,
    name: &str,
) -> R<()> {
    let statuses = locked(conn, workspace).await?;
    let name = free_name(&statuses, name);
    let id = add_status(conn, workspace, &statuses, &name, "unstarted").await?;
    sqlx::query("UPDATE statuses SET agent_id = $2 WHERE id = $1")
        .bind(id)
        .bind(agent)
        .execute(&mut *conn)
        .await?;
    automation::with_agent(conn, workspace, id).await
}

/// The status goes by the new name of its agent.
pub(crate) async fn rename_agent(
    conn: &mut PgConnection,
    workspace: Uuid,
    agent: Uuid,
    name: &str,
) -> R<()> {
    let mut statuses = locked(conn, workspace).await?;
    statuses.retain(|s| s.agent_id != Some(agent));
    sqlx::query("UPDATE statuses SET name = $2 WHERE agent_id = $1")
        .bind(agent)
        .bind(free_name(&statuses, name))
        .execute(conn)
        .await?;
    Ok(())
}

/// The agent is gone, and its status with it: its issues wait where nobody takes them.
pub(crate) async fn remove_agent(
    conn: &mut PgConnection,
    workspace: Uuid,
    agent: Uuid,
    actor: Uuid,
) -> R<()> {
    let statuses = locked(conn, workspace).await?;
    let waiting = |s: &&Status| s.kind == "unstarted" && s.agent_id.is_none();
    let (Some(own), Some(rest)) = (
        statuses.iter().find(|s| s.agent_id == Some(agent)),
        statuses.iter().find(waiting),
    ) else {
        return Ok(());
    };
    issues::move_status(conn, own, rest, actor).await?;
    for table in ["bug_intakes", "recurrences"] {
        sqlx::query(&format!(
            "UPDATE {table} SET status_id = $2 WHERE status_id = $1"
        ))
        .bind(own.id)
        .bind(rest.id)
        .execute(&mut *conn)
        .await?;
    }
    let left: Vec<Status> = statuses
        .iter()
        .filter(|s| s.id != own.id)
        .cloned()
        .collect();
    drop_status(conn, workspace, own.id, &left).await
}

/// Nothing is in the status and nothing leads there but the way of issues; `rest` are the others.
async fn drop_status(conn: &mut PgConnection, workspace: Uuid, id: Uuid, rest: &[Status]) -> R<()> {
    automation::without(conn, workspace, id, rest).await?;
    sqlx::query("DELETE FROM statuses WHERE id = $1")
        .bind(id)
        .execute(&mut *conn)
        .await?;
    let order: Vec<Uuid> = rest.iter().map(|s| s.id).collect();
    renumber(conn, &order).await
}

pub async fn status_patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<StatusPatch>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut tx = app.pool.begin().await?;
    let statuses = locked(&mut tx, ws.id).await?;
    let current = statuses
        .iter()
        .find(|s| s.id == id)
        .ok_or(E::NotFound("Status not found."))?;
    if current.agent_id.is_some() && (input.name.is_some() || input.kind.is_some()) {
        return Err(AGENT_S);
    }
    if let Some(name) = &input.name {
        sqlx::query("UPDATE statuses SET name = $2 WHERE id = $1")
            .bind(id)
            .bind(clean_status_name(name)?)
            .execute(&mut *tx)
            .await
            .map_err(|e| unique(e, "A status with this name already exists."))?;
    }
    if let Some(kind) = &input.kind {
        let kind = clean_type(kind)?;
        if kind != current.kind {
            if last_of_its_type(&statuses, current) {
                return Err(E::Conflict("At least one status of this type must remain."));
            }
            sqlx::query("UPDATE statuses SET type = $2 WHERE id = $1")
                .bind(id)
                .bind(&kind)
                .execute(&mut *tx)
                .await?;
            issues::stamp_status(&mut tx, id, &kind).await?;
            // Agents take nothing from a finished status.
            if ["completed", "canceled"].contains(&kind.as_str()) {
                let rest: Vec<Status> = statuses.iter().filter(|s| s.id != id).cloned().collect();
                automation::without(&mut tx, ws.id, id, &rest).await?;
            }
        }
    }
    if let Some(position) = input.position {
        let mut order: Vec<Uuid> = statuses.iter().map(|s| s.id).filter(|s| *s != id).collect();
        order.insert(position.clamp(0, order.len() as i32) as usize, id);
        renumber(&mut tx, &order).await?;
    }
    tx.commit().await?;
    Ok(Json(json!({"status": status(&app.pool, id).await?})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StatusDelete {
    move_to: Option<Uuid>,
}

pub async fn status_delete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    body: Bytes,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let input: StatusDelete = if body.iter().all(u8::is_ascii_whitespace) {
        StatusDelete { move_to: None }
    } else {
        serde_json::from_slice(&body).map_err(|_| E::Bad("Invalid request data."))?
    };
    let mut tx = app.pool.begin().await?;
    let statuses = locked(&mut tx, ws.id).await?;
    let current = statuses
        .iter()
        .find(|s| s.id == id)
        .ok_or(E::NotFound("Status not found."))?;
    if current.agent_id.is_some() {
        return Err(AGENT_S);
    }
    if last_of_its_type(&statuses, current) {
        return Err(E::Conflict(
            "The last status of this type cannot be deleted.",
        ));
    }
    let rest: Vec<Status> = statuses.iter().filter(|s| s.id != id).cloned().collect();
    let (intake,): (bool,) =
        sqlx::query_as("SELECT EXISTS (SELECT 1 FROM bug_intakes WHERE status_id = $1)")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if intake {
        return Err(E::Conflict(
            "The status is used for bug intake. Replace it in the project settings first.",
        ));
    }
    let (recurring,): (bool,) =
        sqlx::query_as("SELECT EXISTS (SELECT 1 FROM recurrences WHERE status_id = $1)")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if recurring {
        return Err(E::Conflict(
            "The status is used for recurring issues. Replace it in the Recurring section first.",
        ));
    }
    let (used,): (bool,) =
        sqlx::query_as("SELECT EXISTS (SELECT 1 FROM issues WHERE status_id = $1)")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if used {
        let target = input
            .move_to
            .ok_or(E::Conflict(
                "The status has issues. Choose where to move them.",
            ))
            .and_then(|to| {
                statuses
                    .iter()
                    .find(|s| s.id == to && s.id != id)
                    .ok_or(E::Bad(
                        "Issues can move only to another status of the workspace.",
                    ))
            })?;
        issues::move_status(&mut tx, current, target, viewer.id).await?;
    }
    drop_status(&mut tx, ws.id, id, &rest).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn statuses(kinds: &[&str]) -> Vec<Status> {
        kinds
            .iter()
            .enumerate()
            .map(|(position, kind)| Status {
                id: Uuid::new_v4(),
                name: format!("s{position}"),
                kind: (*kind).into(),
                position: position as i32,
                agent_id: None,
            })
            .collect()
    }

    #[test]
    fn a_new_status_goes_to_the_end_of_its_group() {
        let defaults: Vec<&str> = DEFAULT_STATUSES.iter().map(|(_, kind)| *kind).collect();
        let board = statuses(&defaults);
        assert_eq!(insert_position(&board, "started"), 5);
        assert_eq!(insert_position(&board, "backlog"), 1);
        assert_eq!(insert_position(&board, "canceled"), 7);
        let without_backlog = statuses(&["unstarted", "completed", "canceled"]);
        assert_eq!(insert_position(&without_backlog, "backlog"), 0);
        assert_eq!(insert_position(&without_backlog, "started"), 1);
    }

    #[test]
    fn the_last_required_status_is_kept() {
        let board = statuses(&["backlog", "unstarted", "completed", "canceled", "canceled"]);
        assert!(!last_of_its_type(&board, &board[0]));
        assert!(last_of_its_type(&board, &board[1]));
        assert!(last_of_its_type(&board, &board[2]));
        assert!(!last_of_its_type(&board, &board[3]));
        let mut board = statuses(&["unstarted", "unstarted"]);
        assert!(!last_of_its_type(&board, &board[0]));
        board[1].agent_id = Some(Uuid::new_v4());
        assert!(
            last_of_its_type(&board, &board[0]),
            "nothing waits in the status of an agent"
        );
    }

    #[test]
    fn the_status_of_an_agent_gets_a_name_nobody_has() {
        let board = statuses(&["backlog", "unstarted"]);
        assert_eq!(free_name(&board, "Claude"), "Claude");
        assert_eq!(free_name(&board, "S1"), "S1 2");
        assert_eq!(free_name(&board, &"я".repeat(80)).chars().count(), 40);
    }
}
