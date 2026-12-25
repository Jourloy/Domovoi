//! Leases of issues ("Leases of issues" in `docs/api.md`): the computer that works on an issue holds it, prolongs that every
//! minute and gives it back with marks of what its agents have done. One that goes silent loses the issue only to another
//! computer that asks for it.

use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, access},
    automation::announce,
    computers, issues,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::collections::HashMap;
use uuid::Uuid;

/// Long enough for the server to be updated or the network to be away for a while.
const SECONDS: i32 = 15 * 60;
/// A closed issue still gets comments, so its marks are given out for this long after they were made.
const RECENT: &str = "14 days";
const MOST: usize = 200;
/// After a person has stopped a run other computers wait for this long, so that the issue can be moved.
const STOPPED: i32 = 60;
/// The longest order of the queue.
const ORDER: usize = 2000;
const TAKEN: &str = "Another computer works on this issue.";
const LOST: &str = "This computer no longer holds the issue.";

#[derive(Serialize, Deserialize, FromRow)]
pub struct Key {
    /// DOM-12
    issue: String,
    #[serde(default)]
    part: String,
}

impl Key {
    fn check(&self) -> R<()> {
        if self.part.len() > 10 || !self.part.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Err(E::Bad("Unknown part of an issue."));
        }
        Ok(())
    }
}

/// What the home of an issue has of its work.
#[derive(Deserialize)]
pub struct Home {
    /// Its commits are on the git server, where another computer finds them.
    saved: bool,
    /// The status the work was taken from, until it is done.
    unfinished: Option<String>,
}

impl Home {
    async fn save(&self, conn: &mut PgConnection, issue: Uuid, computer: Uuid) -> R<()> {
        if self.unfinished.as_ref().is_some_and(|s| s.len() > 200) {
            return Err(E::Bad("Unknown status."));
        }
        sqlx::query(
            "UPDATE issue_homes SET saved = $3, unfinished = $4 WHERE issue_id = $1 AND computer_id = $2",
        )
        .bind(issue)
        .bind(computer)
        .bind(self.saved)
        .bind(&self.unfinished)
        .execute(conn)
        .await?;
        Ok(())
    }
}

/// The workspace and the computer whose app asks.
async fn caller(app: &App, viewer: &Viewer, slug: &str) -> R<(Uuid, Uuid)> {
    let ws = access(app, viewer, slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let mut conn = app.pool.acquire().await?;
    let computer = computers::of(&mut conn, ws.id, viewer).await?;
    Ok((ws.id, computer.ok_or(E::Forbidden)?))
}

async fn find(conn: &mut PgConnection, workspace: Uuid, key: &Key) -> R<Uuid> {
    key.check()?;
    issues::find_id(conn, workspace, &key.issue)
        .await?
        .ok_or(E::NotFound("Issue not found."))
}

/// What other computers work on, the marks of issues in the projects of this one, those whose work is on another, those
/// another has left unfinished, what this one lacks for issues, and the order of the queue.
pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let (ws, computer) = caller(&app, &viewer, &slug).await?;
    let mut conn = app.pool.acquire().await?;
    // First, so that whatever is given back from here on counts as unread.
    let now: DateTime<Utc> = sqlx::query_scalar("SELECT clock_timestamp()")
        .fetch_one(&mut *conn)
        .await?;
    let leases: Vec<Value> = sqlx::query_scalar(
        "SELECT json_build_object('issue', w.key || '-' || i.number, 'part', l.part, 'computer', c.name, 'until', l.until)
         FROM issue_leases l JOIN issues i ON i.id = l.issue_id JOIN workspaces w ON w.id = i.workspace_id
         JOIN computers c ON c.id = l.computer_id
         WHERE i.workspace_id = $1 AND l.computer_id <> $2 AND l.until > now() ORDER BY i.number, l.part",
    )
    .bind(ws)
    .bind(computer)
    .fetch_all(&mut *conn)
    .await?;
    let marks: Value = sqlx::query_scalar(
        "SELECT COALESCE(jsonb_object_agg(x.issue, x.marks), '{}') FROM (
             SELECT w.key || '-' || i.number AS issue, jsonb_object_agg(m.name, m.value) AS marks
             FROM issue_marks m JOIN issues i ON i.id = m.issue_id JOIN workspaces w ON w.id = i.workspace_id
             JOIN projects p ON p.id = i.project_id JOIN statuses s ON s.id = i.status_id
             WHERE i.workspace_id = $1 AND p.agents AND p.archived_at IS NULL AND i.archived_at IS NULL
               AND works_on(p.id, $2)
               AND (s.type NOT IN ('completed', 'canceled') OR m.updated_at > now() - $3::interval)
             GROUP BY w.key, i.number) x",
    )
    .bind(ws)
    .bind(computer)
    .bind(RECENT)
    .fetch_one(&mut *conn)
    .await?;
    let homes: Value = sqlx::query_scalar(
        "SELECT COALESCE(jsonb_object_agg(w.key || '-' || i.number, h.computer_id), '{}')
         FROM issue_homes h JOIN issues i ON i.id = h.issue_id
         JOIN workspaces w ON w.id = i.workspace_id JOIN projects p ON p.id = i.project_id
         JOIN statuses s ON s.id = i.status_id
         WHERE i.workspace_id = $1 AND p.agents AND p.archived_at IS NULL AND i.archived_at IS NULL
           AND h.computer_id <> $2 AND works_on(p.id, $2) AND keeps_home(p.id, h)
           AND (s.type NOT IN ('completed', 'canceled') OR i.updated_at > now() - $3::interval)",
    )
    .bind(ws)
    .bind(computer)
    .bind(RECENT)
    .fetch_one(&mut *conn)
    .await?;
    let unfinished: Value = sqlx::query_scalar(
        "SELECT COALESCE(jsonb_object_agg(w.key || '-' || i.number, h.unfinished), '{}')
         FROM issue_homes h JOIN issues i ON i.id = h.issue_id
         JOIN workspaces w ON w.id = i.workspace_id JOIN projects p ON p.id = i.project_id
         JOIN statuses s ON s.id = i.status_id
         WHERE i.workspace_id = $1 AND p.agents AND p.archived_at IS NULL AND i.archived_at IS NULL
           AND h.unfinished IS NOT NULL AND h.computer_id <> $2 AND works_on(p.id, $2) AND NOT keeps_home(p.id, h)
           AND s.type NOT IN ('completed', 'canceled')",
    )
    .bind(ws)
    .bind(computer)
    .fetch_one(&mut *conn)
    .await?;
    let lacks: Value = sqlx::query_scalar(
        "SELECT COALESCE(jsonb_object_agg(w.key || '-' || i.number, lacks(i.id, $2)), '{}')
         FROM issues i JOIN workspaces w ON w.id = i.workspace_id JOIN projects p ON p.id = i.project_id
         JOIN statuses s ON s.id = i.status_id
         WHERE i.workspace_id = $1 AND p.agents AND p.archived_at IS NULL AND i.archived_at IS NULL
           AND i.requires <> '{}' AND works_on(p.id, $2) AND lacks(i.id, $2) <> '{}'
           AND (s.type NOT IN ('completed', 'canceled') OR i.updated_at > now() - $3::interval)",
    )
    .bind(ws)
    .bind(computer)
    .bind(RECENT)
    .fetch_one(&mut *conn)
    .await?;
    let order: Option<Option<Vec<String>>> =
        sqlx::query_scalar("SELECT queue_order FROM automation WHERE workspace_id = $1")
            .bind(ws)
            .fetch_optional(&mut *conn)
            .await?;
    Ok(Json(
        json!({"now": now, "leases": leases, "marks": marks, "homes": homes, "unfinished": unfinished, "lacks": lacks, "order": order.flatten()}),
    ))
}

#[derive(Deserialize)]
pub struct Order {
    order: Vec<String>,
}

/// The order of the queue all computers take issues in; it replaces the one before.
pub async fn reorder(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Order>,
) -> R<StatusCode> {
    if input.order.len() > ORDER || input.order.iter().any(|id| id.len() > 60) {
        return Err(E::Bad("The order of the queue is recorded incorrectly."));
    }
    let (ws, _) = caller(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    sqlx::query("UPDATE automation SET queue_order = $2 WHERE workspace_id = $1")
        .bind(ws)
        .bind(input.order)
        .execute(&mut *tx)
        .await?;
    announce(&mut tx, ws).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Take {
    #[serde(flatten)]
    key: Key,
    /// `now` of the list the computer goes by.
    read_at: Option<DateTime<Utc>>,
    /// The run leaves work that later ones go on from: the issue stays with this computer.
    #[serde(default)]
    begins: bool,
    /// A person starts it here although its work is on another computer.
    #[serde(default)]
    moves: bool,
    /// With `begins`. Without it the work cannot go on elsewhere: an older app, a video or a 3D model.
    home: Option<Home>,
}

/// Takes the issue for this computer; its own lease it takes again. One that another computer has given back since `readAt`
/// is refused: that work may be done, which this computer has not read yet.
pub async fn take(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Take>,
) -> R<Json<Value>> {
    let (ws, computer) = caller(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let issue = find(&mut tx, ws, &input.key).await?;
    let ours: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM issues i JOIN projects p ON p.id = i.project_id
         WHERE i.id = $1 AND p.agents AND p.archived_at IS NULL AND i.archived_at IS NULL
           AND works_on(p.id, $2))",
    )
    .bind(issue)
    .bind(computer)
    .fetch_one(&mut *tx)
    .await?;
    if !ours {
        return Err(E::NotFound("This computer does not work on this issue."));
    }
    if input.begins {
        // The app does not ask for these; one from before the requirements would.
        let able: bool = sqlx::query_scalar("SELECT lacks($1, $2) = '{}'")
            .bind(issue)
            .bind(computer)
            .fetch_one(&mut *tx)
            .await?;
        if !able {
            return Err(E::Conflict(
                "This computer does not have what the issue requires.",
            ));
        }
        let home = sqlx::query(
            "INSERT INTO issue_homes (issue_id, computer_id) VALUES ($1, $2)
             ON CONFLICT (issue_id) DO UPDATE SET computer_id = excluded.computer_id, saved = false, unfinished = NULL
             WHERE issue_homes.computer_id = excluded.computer_id
                OR NOT keeps_home((SELECT project_id FROM issues WHERE id = $1), issue_homes)
                OR ($3 AND NOT EXISTS (SELECT 1 FROM issue_leases l
                                       WHERE l.issue_id = $1 AND l.computer_id <> $2 AND l.until > now()))",
        )
        .bind(issue)
        .bind(computer)
        .bind(input.moves)
        .execute(&mut *tx)
        .await?;
        if home.rows_affected() == 0 {
            return Err(E::Conflict(
                "The work on this issue is on another computer.",
            ));
        }
        if let Some(home) = &input.home {
            home.save(&mut tx, issue, computer).await?;
        }
    }
    let taken = sqlx::query(
        "INSERT INTO issue_leases (issue_id, part, computer_id, until)
         VALUES ($1, $2, $3, now() + make_interval(secs => $4))
         ON CONFLICT (issue_id, part) DO UPDATE SET computer_id = excluded.computer_id, until = excluded.until
         WHERE issue_leases.computer_id = excluded.computer_id OR issue_leases.until < LEAST($5, now())",
    )
    .bind(issue)
    .bind(&input.key.part)
    .bind(computer)
    .bind(f64::from(SECONDS))
    .bind(input.read_at)
    .execute(&mut *tx)
    .await?;
    if taken.rows_affected() == 0 {
        return Err(E::Conflict(TAKEN));
    }
    tx.commit().await?;
    Ok(Json(json!({ "seconds": SECONDS })))
}

#[derive(Deserialize)]
pub struct Keep {
    leases: Vec<Key>,
}

/// Prolongs the leases. One that is not in the answer belongs to another computer now, or its issue is gone.
pub async fn keep(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Keep>,
) -> R<Json<Value>> {
    if input.leases.len() > MOST {
        return Err(E::Bad("Too many issues at once."));
    }
    let (ws, computer) = caller(&app, &viewer, &slug).await?;
    let (issues, parts): (Vec<String>, Vec<String>) =
        input.leases.into_iter().map(|k| (k.issue, k.part)).unzip();
    let kept: Vec<Key> = sqlx::query_as(
        "UPDATE issue_leases l SET until = now() + make_interval(secs => $5)
         FROM unnest($3::text[], $4::text[]) k(issue, part), issues i JOIN workspaces w ON w.id = i.workspace_id
         WHERE i.workspace_id = $1 AND l.computer_id = $2 AND l.issue_id = i.id AND l.part = k.part
           AND w.key || '-' || i.number = k.issue
         RETURNING k.issue, k.part",
    )
    .bind(ws)
    .bind(computer)
    .bind(issues)
    .bind(parts)
    .bind(f64::from(SECONDS))
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({ "kept": kept })))
}

#[derive(Deserialize)]
pub struct Release {
    #[serde(flatten)]
    key: Key,
    #[serde(default)]
    marks: HashMap<String, String>,
    home: Option<Home>,
    /// A person has just stopped the run.
    #[serde(default)]
    stopped: bool,
}

/// Gives the issue back. Marks are taken only from the computer that held it: the work of any other is not wanted.
pub async fn release(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Release>,
) -> R<StatusCode> {
    let fits =
        |(name, value): (&String, &String)| (1..=60).contains(&name.len()) && value.len() <= 60;
    if input.marks.len() > 20 || !input.marks.iter().all(fits) {
        return Err(E::Bad("The marks of the issue are recorded incorrectly."));
    }
    let (ws, computer) = caller(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let issue = find(&mut tx, ws, &input.key).await?;
    let held = sqlx::query(
        "SELECT 1 FROM issue_leases WHERE issue_id = $1 AND part = $2 AND computer_id = $3 FOR UPDATE",
    )
    .bind(issue)
    .bind(&input.key.part)
    .bind(computer)
    .fetch_optional(&mut *tx)
    .await?;
    if held.is_none() {
        return Err(E::Conflict(LOST));
    }
    let (names, values): (Vec<String>, Vec<String>) = input.marks.into_iter().unzip();
    sqlx::query(
        "INSERT INTO issue_marks (issue_id, name, value) SELECT $1, * FROM unnest($2::text[], $3::text[])
         ON CONFLICT (issue_id, name) DO UPDATE SET value = excluded.value, updated_at = now()",
    )
    .bind(issue)
    .bind(names)
    .bind(values)
    .execute(&mut *tx)
    .await?;
    if let Some(home) = &input.home {
        home.save(&mut tx, issue, computer).await?;
    }
    // Another computer may be waiting for it.
    let several: bool =
        sqlx::query_scalar("SELECT count(*) > 1 FROM computers WHERE workspace_id = $1")
            .bind(ws)
            .fetch_one(&mut *tx)
            .await?;
    if several {
        announce(&mut tx, ws).await?;
    }
    sqlx::query(
        "UPDATE issue_leases SET until = clock_timestamp() + make_interval(secs => $3) WHERE issue_id = $1 AND part = $2",
    )
    .bind(issue)
    .bind(&input.key.part)
    .bind(f64::from(if input.stopped { STOPPED } else { 0 }))
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
