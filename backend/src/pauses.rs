//! Pauses of agent work: of everything, of a project, of a kind of work or of one issue. The tray app starts no run a
//! pause covers, and with `stop` ends the runs started before it. A pause with `until` ends by itself then.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    issues,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Duration, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

/// The kinds of work a pause can cover. Assets are the 3D models of a set or of a game build; `models` are the others.
const WORK: [&str; 7] = [
    "issues", "videos", "models", "assets", "builds", "analyses", "articles",
];
/// The longest pause with an end.
const LONGEST_DAYS: i64 = 30;

/// The pauses in force, oldest first.
pub async fn list(conn: &mut PgConnection, workspace: Uuid) -> sqlx::Result<Value> {
    sqlx::query_scalar(
        "SELECT COALESCE(json_agg(json_build_object(
                    'id', p.id, 'projectId', p.project_id, 'work', p.work,
                    'issue', CASE WHEN i.id IS NULL THEN NULL
                             ELSE json_build_object('id', i.id, 'identifier', w.key || '-' || i.number, 'title', i.title) END,
                    'stop', p.stop, 'until', p.until, 'createdAt', p.created_at) ORDER BY p.created_at, p.id), '[]')
         FROM agent_pauses p
         LEFT JOIN issues i ON i.id = p.issue_id LEFT JOIN workspaces w ON w.id = i.workspace_id
         WHERE p.workspace_id = $1 AND (p.until IS NULL OR p.until > now())
             AND NOT EXISTS (SELECT 1 FROM projects WHERE id = p.project_id AND archived_at IS NOT NULL)",
    )
    .bind(workspace)
    .fetch_one(conn)
    .await
}

/// A pause that has run out does not stand in the way of a new one.
async fn expire(conn: &mut PgConnection, workspace: Uuid) -> sqlx::Result<()> {
    sqlx::query("DELETE FROM agent_pauses WHERE workspace_id = $1 AND until <= now()")
        .bind(workspace)
        .execute(conn)
        .await?;
    Ok(())
}

/// Whether everything is paused.
pub async fn all(conn: &mut PgConnection, workspace: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM agent_pauses WHERE workspace_id = $1 AND project_id IS NULL AND work IS NULL
             AND issue_id IS NULL AND (until IS NULL OR until > now()))",
    )
    .bind(workspace)
    .fetch_one(conn)
    .await
}

/// The pause of everything as the site's button and the settings form set it: runs started finish, no end.
/// The caller makes sure the workspace has settings.
pub async fn set_all(conn: &mut PgConnection, workspace: Uuid, paused: bool) -> sqlx::Result<()> {
    expire(conn, workspace).await?;
    let sql = if paused {
        "INSERT INTO agent_pauses (workspace_id, stop) VALUES ($1, false) ON CONFLICT DO NOTHING"
    } else {
        "DELETE FROM agent_pauses
         WHERE workspace_id = $1 AND project_id IS NULL AND work IS NULL AND issue_id IS NULL"
    };
    sqlx::query(sql).bind(workspace).execute(conn).await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    /// At most one of these three; none — everything.
    project_id: Option<Uuid>,
    work: Option<String>,
    /// DOM-12 or the issue's id.
    issue: Option<String>,
    #[serde(default)]
    stop: bool,
    until: Option<DateTime<Utc>>,
}

/// Pauses work again with the same target: the new choice of `stop` and `until` replaces the old one.
pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Input>,
) -> R<(StatusCode, Json<Value>)> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let targets = [
        input.project_id.is_some(),
        input.work.is_some(),
        input.issue.is_some(),
    ];
    if targets.into_iter().filter(|t| *t).count() > 1 {
        return Err(E::Bad(
            "A pause applies to one project, kind of work or issue, not to several at once.",
        ));
    }
    if input.work.as_deref().is_some_and(|w| !WORK.contains(&w)) {
        return Err(E::Bad("There is no such kind of work."));
    }
    if let Some(until) = input.until
        && (until <= Utc::now() || until > Utc::now() + Duration::days(LONGEST_DAYS))
    {
        return Err(E::Bad("A pause can last from a minute to 30 days."));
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
    if let Some(project) = input.project_id {
        let ours: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2)",
        )
        .bind(project)
        .bind(ws.id)
        .fetch_one(&mut *tx)
        .await?;
        if !ours {
            return Err(E::Bad("There is no such project in the workspace."));
        }
    }
    let issue = match &input.issue {
        Some(reference) => Some(
            issues::find_id(&mut *tx, ws.id, reference)
                .await?
                .ok_or(E::NotFound("Issue not found."))?,
        ),
        None => None,
    };
    expire(&mut tx, ws.id).await?;
    // Made again, it counts from now: runs started in between are not stopped.
    sqlx::query(
        "INSERT INTO agent_pauses (workspace_id, project_id, work, issue_id, stop, until)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (workspace_id, project_id, work, issue_id)
         DO UPDATE SET stop = $5, until = $6, created_at = now()",
    )
    .bind(ws.id)
    .bind(input.project_id)
    .bind(&input.work)
    .bind(issue)
    .bind(input.stop)
    .bind(input.until)
    .execute(&mut *tx)
    .await?;
    crate::automation::announce(&mut tx, ws.id).await?;
    let pauses = list(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({ "pauses": pauses }))))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let done = sqlx::query("DELETE FROM agent_pauses WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(ws.id)
        .execute(&mut *tx)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound("There is no such pause."));
    }
    crate::automation::announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
