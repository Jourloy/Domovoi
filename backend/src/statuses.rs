//! Statuses of a workspace: the columns of its board.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    issues, text, unique,
};
use axum::{Json, body::Bytes, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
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
pub async fn load(pool: &PgPool, workspace: Uuid) -> sqlx::Result<Vec<Status>> {
    sqlx::query_as(
        "SELECT id, name, type, position FROM statuses WHERE workspace_id = $1 ORDER BY position, name",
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
        "SELECT id, name, type, position FROM statuses WHERE workspace_id = $1 ORDER BY position, name",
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
        sqlx::query_as("SELECT id, name, type, position FROM statuses WHERE id = $1")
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

/// The status under an agent's name, added if there is none.
pub(crate) async fn own_status(conn: &mut PgConnection, workspace: Uuid, agent: &str) -> R<Uuid> {
    let statuses = locked(conn, workspace).await?;
    let same = |s: &&Status| s.name.to_lowercase() == agent.to_lowercase();
    match statuses.iter().find(same) {
        Some(status) => Ok(status.id),
        None => {
            add_status(
                conn,
                workspace,
                &statuses,
                &clean_status_name(agent)?,
                "unstarted",
            )
            .await
        }
    }
}

pub async fn status_create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<StatusInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let name = clean_status_name(&input.name)?;
    let kind = clean_type(&input.kind)?;
    // An agent adds only the status it takes its issues from: the one that bears its name.
    if name != viewer.name || kind != "unstarted" {
        ws.human()?;
    }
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

fn last_of_its_type(statuses: &[Status], status: &Status) -> bool {
    REQUIRED_TYPES.contains(&status.kind.as_str())
        && statuses.iter().filter(|s| s.kind == status.kind).count() == 1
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
    if last_of_its_type(&statuses, current) {
        return Err(E::Conflict(
            "The last status of this type cannot be deleted.",
        ));
    }
    let (agents,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM workflow_steps WHERE $1 IN (status_id, to_id, progress_id, return_id))",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if agents {
        return Err(E::Conflict(
            "The status is part of an issue path. Replace it in the agent settings first.",
        ));
    }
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
    sqlx::query("DELETE FROM statuses WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let order: Vec<Uuid> = statuses.iter().map(|s| s.id).filter(|s| *s != id).collect();
    renumber(&mut tx, &order).await?;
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
    }
}
