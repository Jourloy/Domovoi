//! The archive. Closed issues and finished reports get there by themselves, projects when a person sends them. From there they
//! come back or, when the term is over, go for good with their files.

use crate::{
    App, E, J, P, R, analyses,
    auth::{Viewer, access},
    automation, issues, projects,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use uuid::Uuid;

/// When an archived issue is deleted, for a query with the issue `i`, its project `p` and the workspace `t`. The term
/// does not run while the whole project is archived, and starts anew when the project is back.
pub(crate) const ISSUE_DELETES: &str = "CASE WHEN i.archived_at IS NOT NULL THEN
    GREATEST(i.archived_at, p.restored_at) + make_interval(days => t.delete_after) END";

/// The same for a report; the query reads only `idea_analyses`.
pub(crate) const ANALYSIS_DELETES: &str = "archived_at + make_interval(days =>
    (SELECT delete_after FROM workspaces WHERE id = idea_analyses.workspace_id))";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct ArchivedProject {
    id: Uuid,
    name: String,
    color: String,
    icon: String,
    /// Everything that goes with the project: issues, videos and 3D models.
    issue_count: i64,
    deletes_at: DateTime<Utc>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct ArchivedIssue {
    id: Uuid,
    identifier: String,
    kind: String,
    title: String,
    project: Option<String>,
    deletes_at: DateTime<Utc>,
}

/// What was archived last comes first. Issues of an archived project come back only with it, so they are not listed.
pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let projects: Vec<ArchivedProject> = sqlx::query_as(
        "SELECT p.id, p.name, p.color, p.icon,
                (SELECT count(*) FROM issues i WHERE i.project_id = p.id) AS issue_count,
                p.archived_at + make_interval(days => w.delete_after) AS deletes_at
         FROM projects p JOIN workspaces w ON w.id = p.workspace_id
         WHERE w.id = $1 AND p.archived_at IS NOT NULL ORDER BY p.archived_at DESC, p.id",
    )
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    let issues: Vec<ArchivedIssue> = sqlx::query_as(&format!(
        "SELECT i.id, t.key || '-' || i.number AS identifier, {} AS kind, i.title, p.name AS project,
                {ISSUE_DELETES} AS deletes_at
         FROM issues i JOIN workspaces t ON t.id = i.workspace_id LEFT JOIN projects p ON p.id = i.project_id
         LEFT JOIN videos vid ON vid.issue_id = i.id LEFT JOIN models md ON md.issue_id = i.id
         WHERE t.id = $1 AND i.archived_at IS NOT NULL AND p.archived_at IS NULL
         ORDER BY i.archived_at DESC, i.number DESC",
        issues::KIND
    ))
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({
        "projects": projects,
        "issues": issues,
        "analyses": analyses::summaries(&app, ws.id, true).await?,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Terms {
    archive_after: i32,
    delete_after: i32,
}

pub async fn terms(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Terms>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    if !(1..=30).contains(&input.archive_after) {
        return Err(E::Bad("Items can move to the archive after 1 to 30 days."));
    }
    if !(1..=180).contains(&input.delete_after) {
        return Err(E::Bad("Items can stay in the archive for 1 to 180 days."));
    }
    sqlx::query("UPDATE workspaces SET archive_after = $2, delete_after = $3 WHERE id = $1")
        .bind(ws.id)
        .bind(input.archive_after)
        .bind(input.delete_after)
        .execute(&app.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The project disappears with everything in it, and agents stop working on it. Sending it twice changes nothing.
pub async fn project(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut tx = app.pool.begin().await?;
    let found = sqlx::query(
        "UPDATE projects SET archived_at = COALESCE(archived_at, now()) WHERE id = $1 AND workspace_id = $2",
    )
    .bind(id)
    .bind(ws.id)
    .execute(&mut *tx)
    .await?;
    if found.rows_affected() == 0 {
        return Err(E::NotFound("Project not found."));
    }
    automation::announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// A set of 3D assets comes back with its assets.
pub async fn restore(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, kind, id)): P<(String, String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let table = match kind.as_str() {
        "projects" => "projects",
        "issues" => "issues",
        "analyses" => "idea_analyses",
        _ => return Err(E::NotFound("Not found.")),
    };
    let mut tx = app.pool.begin().await?;
    let found = sqlx::query(&format!(
        "UPDATE {table} SET archived_at = NULL, restored_at = now()
         WHERE (id = $1 OR id IN (SELECT issue_id FROM models WHERE set_id = $1))
             AND workspace_id = $2 AND archived_at IS NOT NULL"
    ))
    .bind(id)
    .bind(ws.id)
    .execute(&mut *tx)
    .await?;
    if found.rows_affected() == 0 {
        return Err(E::NotFound(
            "This is no longer in the archive: it was restored or its time ran out.",
        ));
    }
    automation::announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Archives what has been closed long enough and deletes what has been archived long enough. The files go with the next
/// `storage::sweep`.
pub async fn run(app: &App) -> sqlx::Result<()> {
    // A video, an article and a deal leave only with their project. A 3D model ordered by a set or a build is needed until that is finished.
    sqlx::query(
        "UPDATE issues i SET archived_at = now() FROM workspaces w
         WHERE w.id = i.workspace_id AND i.archived_at IS NULL
             AND GREATEST(COALESCE(i.completed_at, i.canceled_at), i.restored_at,
                          (SELECT restored_at FROM projects WHERE id = i.project_id),
                          (SELECT max(o.completed_at) FROM models m JOIN issues o ON o.id IN (m.set_id, m.build_id)
                           WHERE m.issue_id = i.id))
                 < now() - make_interval(days => w.archive_after)
             AND COALESCE(i.completed_at, i.canceled_at) IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = i.project_id AND p.archived_at IS NOT NULL)
             AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = i.id)
             AND NOT EXISTS (SELECT 1 FROM articles a WHERE a.issue_id = i.id)
             AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.issue_id = i.id)
             AND NOT EXISTS (SELECT 1 FROM models m JOIN issues o ON o.id IN (m.set_id, m.build_id)
                             WHERE m.issue_id = i.id AND o.completed_at IS NULL)",
    )
    .execute(&app.pool)
    .await?;
    sqlx::query(
        "UPDATE idea_analyses a SET archived_at = now() FROM workspaces w
         WHERE w.id = a.workspace_id AND a.stage = 'done' AND a.archived_at IS NULL
             AND GREATEST(a.finished_at, a.restored_at) < now() - make_interval(days => w.archive_after)",
    )
    .execute(&app.pool)
    .await?;

    let mut tx = app.pool.begin().await?;
    let expired: Vec<Uuid> = sqlx::query_scalar(
        "SELECT p.id FROM projects p JOIN workspaces w ON w.id = p.workspace_id
         WHERE p.archived_at < now() - make_interval(days => w.delete_after) FOR UPDATE OF p SKIP LOCKED",
    )
    .fetch_all(&mut *tx)
    .await?;
    for id in expired {
        projects::delete(&mut tx, id).await?;
    }
    tx.commit().await?;
    // A set and a build go after the models they ordered, and an asset waits while its set is in use.
    sqlx::query(
        "DELETE FROM issues i USING workspaces w
         WHERE w.id = i.workspace_id AND i.archived_at IS NOT NULL
             AND GREATEST(i.archived_at, (SELECT restored_at FROM projects WHERE id = i.project_id))
                 < now() - make_interval(days => w.delete_after)
             AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = i.project_id AND p.archived_at IS NOT NULL)
             AND NOT EXISTS (SELECT 1 FROM models m WHERE i.id IN (m.set_id, m.build_id))
             AND NOT EXISTS (SELECT 1 FROM models m JOIN issues o ON o.id = m.set_id
                             WHERE m.issue_id = i.id AND o.archived_at IS NULL)",
    )
    .execute(&app.pool)
    .await?;
    analyses::expire(app).await
}
