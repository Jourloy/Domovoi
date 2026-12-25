//! The computers of a workspace: each tray app that signed in is one, with its system, a name people may change and the
//! projects its agents work in: `projects.computer_id` comes first, `project_helpers` join it (`works_on` in the
//! database). The key an app calls with says which computer it is.

use crate::{
    App, E, J, P, R,
    auth::{self, Role, Viewer, access, bearer},
    automation::{AWAY, announce},
    rules, text,
};
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{PgConnection, types::Json};
use std::collections::HashMap;
use uuid::Uuid;

const MISSING: &str = "Device not found. It may have been disconnected.";
const UNKNOWN: &str = "No computer in the workspace has what the issue requires. Give the system of one of them or a tag from its card in the agent settings.";

#[derive(Deserialize)]
pub struct Computer {
    /// Made up by the app once: signing in again finds the same computer.
    installation: Uuid,
    os: Os,
    name: String,
    /// Apps before this field do not tell.
    specs: Option<Specs>,
}

/// The hardware and the version of the system, as far as the app could find out. People only look at it.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[derive(Default)]
struct Specs {
    os_version: String,
    arch: String,
    cpu: String,
    cores: u32,
    /// Bytes.
    memory: u64,
    gpu: String,
}

impl Specs {
    /// Long names are cut: a strange device must not keep the app from signing in.
    fn clean(&self) -> Self {
        let short = |text: &str| text.trim().chars().take(120).collect();
        Self {
            os_version: short(&self.os_version),
            arch: short(&self.arch),
            cpu: short(&self.cpu),
            gpu: short(&self.gpu),
            ..*self
        }
    }
}

#[derive(Deserialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum Os {
    Macos,
    Windows,
    Linux,
}

fn clean_name(name: &str) -> R<String> {
    text(name, 80, "Enter a device name, up to 80 characters.")
}

/// What an owner says the computer has. The same tag twice, also in other letters, counts once.
fn clean_tags(tags: &[String]) -> R<Vec<String>> {
    if tags.len() > 20 {
        return Err(E::Bad("A computer takes up to 20 tags."));
    }
    let mut clean: Vec<String> = Vec::new();
    for tag in tags {
        let tag = text(tag, 40, "A tag takes 1 to 40 characters.")?;
        if !clean.iter().any(|t| same(t, &tag)) {
            clean.push(tag);
        }
    }
    Ok(clean)
}

fn same(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// Checks what an issue requires: each has to be the system or a tag of a computer of the workspace, or a typo would keep the
/// issue waiting for good. `kept` is what it has required so far: that may stay after the computer is gone.
pub async fn requirements(
    conn: &mut PgConnection,
    workspace: Uuid,
    wanted: Vec<String>,
    kept: &[String],
) -> R<Vec<String>> {
    if wanted.is_empty() {
        return Ok(wanted);
    }
    let mut known: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT tag FROM computers c, unnest(c.tags || CASE c.os
             WHEN 'macos' THEN 'macOS' WHEN 'windows' THEN 'Windows' WHEN 'linux' THEN 'Linux' END) tag
         WHERE c.workspace_id = $1 AND tag IS NOT NULL ORDER BY tag",
    )
    .bind(workspace)
    .fetch_all(conn)
    .await?;
    known.extend_from_slice(kept);
    let mut found: Vec<String> = Vec::new();
    for tag in wanted {
        let tag = known
            .iter()
            .find(|k| same(k, tag.trim()))
            .ok_or(E::Bad(UNKNOWN))?;
        if !found.contains(tag) {
            found.push(tag.clone());
        }
    }
    Ok(found)
}

/// The computer of this installation, made if there is none. The name it brings is only its first one.
pub async fn connect(conn: &mut PgConnection, workspace: Uuid, input: &Computer) -> R<Uuid> {
    Ok(sqlx::query_scalar(
        "INSERT INTO computers (workspace_id, installation, os, name) VALUES ($1, $2, $3, $4)
         ON CONFLICT (workspace_id, installation) DO UPDATE SET os = $3 RETURNING id",
    )
    .bind(workspace)
    .bind(input.installation)
    .bind(&input.os)
    .bind(clean_name(&input.name)?)
    .fetch_one(conn)
    .await?)
}

/// Keeps what the app has found out about the hardware. Returns whether there was anything new.
pub async fn describe(conn: &mut PgConnection, computer: Uuid, input: &Computer) -> R<bool> {
    let Some(specs) = &input.specs else {
        return Ok(false);
    };
    let done =
        sqlx::query("UPDATE computers SET specs = $2 WHERE id = $1 AND specs IS DISTINCT FROM $2")
            .bind(computer)
            .bind(Json(specs.clean()))
            .execute(conn)
            .await?;
    Ok(done.rows_affected() > 0)
}

/// The app says where it runs, with each of its keys. One updated from a version that did not say takes over the row it
/// has been reporting to, and the projects given to it.
pub async fn register(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    headers: HeaderMap,
    J(input): J<Computer>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let mut tx = app.pool.begin().await?;
    if viewer.computer.is_none() {
        sqlx::query(
            "UPDATE computers SET installation = $2, os = $3,
                 name = CASE WHEN name = 'Computer' THEN $4 ELSE name END
             WHERE workspace_id = $1 AND installation IS NULL
               AND NOT EXISTS (SELECT 1 FROM computers WHERE workspace_id = $1 AND installation = $2)",
        )
        .bind(ws.id)
        .bind(input.installation)
        .bind(&input.os)
        .bind(clean_name(&input.name)?)
        .execute(&mut *tx)
        .await?;
    }
    let computer = connect(&mut tx, ws.id, &input).await?;
    // A new graphics card or a newer system since the last start.
    if describe(&mut tx, computer, &input).await? {
        announce(&mut tx, ws.id).await?;
    }
    if viewer.computer != Some(computer) {
        sqlx::query("UPDATE agent_keys SET computer_id = $2 WHERE key_hash = $1")
            .bind(auth::sha256_hex(bearer(&headers)?))
            .bind(computer)
            .execute(&mut *tx)
            .await?;
        announce(&mut tx, ws.id).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The computer an agent calls from. An app that does not tell is the one without an installation.
pub async fn of(conn: &mut PgConnection, workspace: Uuid, viewer: &Viewer) -> R<Option<Uuid>> {
    if viewer.computer.is_some() {
        return Ok(viewer.computer);
    }
    Ok(sqlx::query_scalar(
        "SELECT id FROM computers WHERE workspace_id = $1 AND installation IS NULL",
    )
    .bind(workspace)
    .fetch_optional(conn)
    .await?)
}

/// Every computer with its last report, the main one first.
pub async fn list(conn: &mut PgConnection, workspace: Uuid) -> R<Vec<Value>> {
    Ok(sqlx::query_scalar(
        r#"SELECT COALESCE(report, '{"version": "", "agents": [], "projects": []}')
             || jsonb_build_object('id', id, 'name', name, 'os', os, 'main', id = main_computer($1),
                                   'pausedAt', paused_at, 'notes', notes,
                                   'specs', specs, 'tags', tags,
                                   'reportedAt', reported_at,
                                   'online', COALESCE(reported_at > now() - $2::interval, false))
         FROM computers WHERE workspace_id = $1 ORDER BY id = main_computer($1) DESC, created_at, id"#,
    )
    .bind(workspace)
    .bind(AWAY)
    .fetch_all(conn)
    .await?)
}

/// Pauses or resumes this computer alone. Returns whether that changed anything.
pub async fn pause(conn: &mut PgConnection, computer: Uuid, paused: bool) -> sqlx::Result<bool> {
    let done = sqlx::query(
        "UPDATE computers SET paused_at = CASE WHEN $2 THEN now() END
         WHERE id = $1 AND (paused_at IS NOT NULL) <> $2",
    )
    .bind(computer)
    .bind(paused)
    .execute(conn)
    .await?;
    Ok(done.rows_affected() > 0)
}

/// What is not given stays as it is.
#[derive(Deserialize)]
pub struct Changes {
    name: Option<String>,
    paused: Option<bool>,
    /// What its agents have to know of it (`rules.rs`).
    notes: Option<String>,
    /// Replace all of them.
    tags: Option<Vec<String>>,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Changes>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let name = input.name.as_deref().map(clean_name).transpose()?;
    let notes = input
        .notes
        .as_deref()
        .map(|notes| rules::clean(notes, 2_000, "Notes take up to 2,000 characters."))
        .transpose()?;
    let tags = input.tags.as_deref().map(clean_tags).transpose()?;
    let done = sqlx::query(
        "UPDATE computers SET name = COALESCE($3, name), notes = COALESCE($4, notes), tags = COALESCE($5, tags)
         WHERE id = $1 AND workspace_id = $2",
    )
    .bind(id)
    .bind(ws.id)
    .bind(name)
    .bind(notes)
    .bind(tags)
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    if let Some(paused) = input.paused {
        pause(&mut tx, id, paused).await?;
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Its keys stop working, so its app has to sign in again; its projects go to the main computer.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let found: Option<(Uuid,)> =
        sqlx::query_as("SELECT id FROM computers WHERE id = $1 AND workspace_id = $2")
            .bind(id)
            .bind(ws.id)
            .fetch_optional(&mut *tx)
            .await?;
    found.ok_or(E::NotFound(MISSING))?;
    // The last key takes the computer with it; one whose app has not told of itself has no keys here.
    for query in [
        "DELETE FROM agent_keys WHERE computer_id = $1",
        "DELETE FROM computers WHERE id = $1",
    ] {
        sqlx::query(query).bind(id).execute(&mut *tx).await?;
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Gives projects to computers: those not named here go to the main one. `helpers` join them.
pub async fn share(
    conn: &mut PgConnection,
    workspace: Uuid,
    main: Option<Uuid>,
    projects: Option<&HashMap<Uuid, Uuid>>,
    helpers: Option<&HashMap<Uuid, Vec<Uuid>>>,
) -> R<()> {
    let mut named: Vec<Uuid> = projects
        .into_iter()
        .flat_map(|p| p.values().copied())
        .collect();
    named.extend(helpers.into_iter().flat_map(|h| h.values().flatten()));
    named.extend(main);
    named.sort_unstable();
    named.dedup();
    let known: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM computers WHERE workspace_id = $1 AND id = ANY($2)",
    )
    .bind(workspace)
    .bind(&named)
    .fetch_one(&mut *conn)
    .await?;
    if known as usize != named.len() {
        return Err(E::Bad(MISSING));
    }
    if let Some(main) = main {
        sqlx::query("UPDATE automation SET computer_id = $2 WHERE workspace_id = $1")
            .bind(workspace)
            .bind(main)
            .execute(&mut *conn)
            .await?;
    }
    if let Some(projects) = projects {
        let (ids, computers): (Vec<Uuid>, Vec<Uuid>) =
            projects.iter().map(|(p, c)| (*p, *c)).unzip();
        sqlx::query(
            "UPDATE projects p SET computer_id =
                 (SELECT g.computer FROM unnest($2::uuid[], $3::uuid[]) g(project, computer) WHERE g.project = p.id)
             WHERE workspace_id = $1 AND archived_at IS NULL",
        )
        .bind(workspace)
        .bind(ids)
        .bind(computers)
        .execute(&mut *conn)
        .await?;
    }
    if let Some(helpers) = helpers {
        let (ids, computers): (Vec<Uuid>, Vec<Uuid>) = helpers
            .iter()
            .flat_map(|(p, list)| list.iter().map(|c| (*p, *c)))
            .unzip();
        sqlx::query(
            "DELETE FROM project_helpers WHERE project_id IN
                 (SELECT id FROM projects WHERE workspace_id = $1 AND archived_at IS NULL)",
        )
        .bind(workspace)
        .execute(&mut *conn)
        .await?;
        sqlx::query(
            "INSERT INTO project_helpers (project_id, computer_id)
             SELECT DISTINCT p.id, g.computer FROM unnest($2::uuid[], $3::uuid[]) g(project, computer)
             JOIN projects p ON p.id = g.project AND p.workspace_id = $1 AND p.archived_at IS NULL
             WHERE g.computer IS DISTINCT FROM first_computer(p.id)",
        )
        .bind(workspace)
        .bind(ids)
        .bind(computers)
        .execute(&mut *conn)
        .await?;
    }
    // Computers meet only on the server: work left on one of them would never reach the others.
    let apart: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM projects p JOIN project_helpers h ON h.project_id = p.id
         WHERE p.workspace_id = $1 AND p.archived_at IS NULL AND NOT p.push_main
           AND h.computer_id IS DISTINCT FROM first_computer(p.id))",
    )
    .bind(workspace)
    .fetch_one(&mut *conn)
    .await?;
    if apart {
        return Err(E::Bad(
            "A project on several computers has to finish work in the main branch on the server. Turn it on for the project.",
        ));
    }
    Ok(())
}
