//! Projects of a workspace.

use crate::{
    App, E, J, P, R, User,
    auth::{Viewer, access},
    labels::{COLORS, ICONS},
    present, text, unique,
    videos::clean_url,
    workspaces,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

const STATES: [&str; 5] = ["planned", "started", "paused", "completed", "canceled"];
pub(crate) const TYPES: [&str; 4] = ["game", "app", "site", "other"];
/// Where a game comes out. The site names them (`lib/format.ts` there, the lists below in `lib/stack.ts`): a new one is
/// added in both places.
const PLATFORMS: [&str; 11] = [
    "steam",
    "roblox",
    "epic",
    "gog",
    "itch",
    "playstation",
    "xbox",
    "nintendo",
    "app_store",
    "google_play",
    "browser",
];
/// What a game is made with.
const ENGINES: [&str; 14] = [
    "godot",
    "unity",
    "unreal",
    "roblox",
    "gamemaker",
    "construct",
    "defold",
    "cocos",
    "bevy",
    "phaser",
    "three_js",
    "renpy",
    "rpg_maker",
    "custom",
];
/// What an app or a site is made with.
const FRAMEWORKS: [&str; 17] = [
    "next_js",
    "react",
    "vue",
    "nuxt",
    "svelte",
    "angular",
    "astro",
    "flutter",
    "react_native",
    "electron",
    "tauri",
    "swiftui",
    "jetpack_compose",
    "django",
    "laravel",
    "rails",
    "wordpress",
];
const LANGUAGES: [&str; 18] = [
    "typescript",
    "javascript",
    "python",
    "rust",
    "go",
    "c_sharp",
    "cpp",
    "c",
    "java",
    "kotlin",
    "swift",
    "dart",
    "gdscript",
    "luau",
    "lua",
    "php",
    "ruby",
    "elixir",
];
const TAKEN: &str = "A project with this name already exists. It may be in the archive.";
const MISSING: &str = "Project not found.";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub state: String,
    #[serde(rename = "type")]
    #[sqlx(rename = "type")]
    pub kind: Option<String>,
    /// Only a game has them.
    pub platforms: Vec<String>,
    /// Only a game has it.
    pub engine: Option<String>,
    /// Only an app or a site has it.
    pub framework: Option<String>,
    pub languages: Vec<String>,
    pub repository: Option<String>,
    pub color: String,
    pub icon: String,
    #[sqlx(json(nullable))]
    pub lead: Option<User>,
    pub target_date: Option<NaiveDate>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub build: Option<Value>,
    pub issue_count: i64,
    pub completed_issue_count: i64,
    /// It has a file that says how to release it, or was released before.
    pub ships: bool,
    /// It has a file that says how to build it for a person to try, or this is set up.
    pub test_builds: bool,
    /// A computer has told of its branches (`branches.rs`).
    pub branches: bool,
    /// The agents that take issues here: only their statuses are of use in the project.
    pub agent_ids: Vec<Uuid>,
}

/// Canceled issues count neither as issues nor as completed ones; the build is part of the project itself.
/// An archived project is found only by its id.
pub async fn load(pool: &PgPool, workspace: Uuid, id: Option<Uuid>) -> sqlx::Result<Vec<Project>> {
    sqlx::query_as(
        "SELECT p.id, p.name, p.description, p.state, p.type, p.platforms, p.engine, p.framework,
                p.languages, p.repository, p.color, p.icon,
                CASE WHEN u.id IS NULL THEN NULL
                     ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END AS lead,
                p.target_date, p.created_at, p.updated_at,
                (SELECT json_build_object('identifier', t.key || '-' || i.number, 'stage', b.stage,
                        'awaitedBy', CASE WHEN b.stage = 'done' AND NOT b.seen THEN i.creator_id END)
                 FROM project_builds b JOIN issues i ON i.id = b.issue_id JOIN workspaces t ON t.id = i.workspace_id
                 WHERE b.project_id = p.id) AS build,
                (SELECT count(*) FROM issues i JOIN statuses s ON s.id = i.status_id
                 WHERE i.project_id = p.id AND s.type <> 'canceled'
                   AND NOT EXISTS (SELECT FROM videos v WHERE v.issue_id = i.id AND v.imported)
                   AND NOT EXISTS (SELECT 1 FROM project_builds b WHERE b.issue_id = i.id)) AS issue_count,
                (SELECT count(*) FROM issues i JOIN statuses s ON s.id = i.status_id
                 WHERE i.project_id = p.id AND s.type = 'completed'
                   AND NOT EXISTS (SELECT FROM videos v WHERE v.issue_id = i.id AND v.imported)
                   AND NOT EXISTS (SELECT 1 FROM project_builds b WHERE b.issue_id = i.id)) AS completed_issue_count,
                EXISTS (SELECT 1 FROM shipments s WHERE s.project_id = p.id)
                    OR EXISTS (SELECT 1 FROM computers c WHERE c.workspace_id = p.workspace_id
                               AND c.report -> 'shipping' @> jsonb_build_array(jsonb_build_object('project', p.id))) AS ships,
                EXISTS (SELECT 1 FROM test_build_rules r WHERE r.project_id = p.id)
                    OR EXISTS (SELECT 1 FROM computers c WHERE c.workspace_id = p.workspace_id
                               AND c.report -> 'testBuilds' @> jsonb_build_array(jsonb_build_object('project', p.id))) AS test_builds,
                EXISTS (SELECT 1 FROM project_branches b WHERE b.project_id = p.id) AS branches,
                ARRAY(SELECT s.agent_id FROM statuses s WHERE s.workspace_id = p.workspace_id AND s.agent_id IS NOT NULL
                      AND takes(p.id, s.agent_id) ORDER BY s.position) AS agent_ids
         FROM projects p LEFT JOIN users u ON u.id = p.lead_id
         WHERE p.workspace_id = $1 AND (p.id = $2 OR $2::uuid IS NULL AND p.archived_at IS NULL)
         ORDER BY p.updated_at DESC, p.id",
    )
    .bind(workspace)
    .bind(id)
    .fetch_all(pool)
    .await
}

async fn one(pool: &PgPool, workspace: Uuid, id: Uuid) -> R<Project> {
    load(pool, workspace, Some(id))
        .await?
        .pop()
        .ok_or(E::NotFound(MISSING))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInput {
    build: Option<crate::builds::Setup>,
    name: Option<String>,
    #[serde(default, deserialize_with = "present")]
    description: Option<Option<String>>,
    state: Option<String>,
    #[serde(default, rename = "type", deserialize_with = "present")]
    kind: Option<Option<String>>,
    platforms: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present")]
    engine: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    framework: Option<Option<String>>,
    languages: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present")]
    repository: Option<Option<String>>,
    color: Option<String>,
    icon: Option<String>,
    #[serde(default, deserialize_with = "present")]
    lead_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "present")]
    target_date: Option<Option<NaiveDate>>,
}

struct Clean {
    name: String,
    description: String,
    state: String,
    kind: Option<String>,
    platforms: Vec<String>,
    engine: Option<String>,
    framework: Option<String>,
    languages: Vec<String>,
    repository: Option<String>,
    color: String,
    icon: String,
    lead_id: Option<Uuid>,
    target_date: Option<NaiveDate>,
}

/// Known names in our order and without repeats; nothing when one of them is unknown.
fn known(given: &[String], names: &[&str]) -> Option<Vec<String>> {
    given
        .iter()
        .all(|name| names.contains(&name.as_str()))
        .then(|| {
            names
                .iter()
                .filter(|name| given.iter().any(|g| g == *name))
                .map(|name| (*name).to_owned())
                .collect()
        })
}

/// Fields of the input over the current values; `null` clears a field that can be empty.
async fn clean(app: &App, workspace: Uuid, input: ProjectInput, current: Clean) -> R<Clean> {
    let name = match input.name {
        Some(name) => text(&name, 80, "Enter a project name, up to 80 characters.")?,
        None => current.name,
    };
    let description = match input.description {
        Some(value) => value.unwrap_or_default().trim().to_owned(),
        None => current.description,
    };
    if description.chars().count() > 10_000 {
        return Err(E::Bad(
            "A project description takes up to 10,000 characters.",
        ));
    }
    let state = input.state.unwrap_or(current.state);
    if !STATES.contains(&state.as_str()) {
        return Err(E::Bad("Unknown project state."));
    }
    let kind = input.kind.unwrap_or(current.kind);
    if kind.as_deref().is_some_and(|kind| !TYPES.contains(&kind)) {
        return Err(E::Bad("Unknown project type."));
    }
    let game = kind.as_deref() == Some("game");
    let software = matches!(kind.as_deref(), Some("app" | "site"));
    let platforms = match input.platforms {
        Some(given) => {
            let platforms = known(&given, &PLATFORMS).ok_or(E::Bad("Unknown platform."))?;
            if !platforms.is_empty() && !game {
                return Err(E::Bad("Only a game has platforms."));
            }
            platforms
        }
        // A project that is no longer a game loses its platforms, and so it goes with the engine and the framework.
        None if game => current.platforms,
        None => Vec::new(),
    };
    let engine = match input.engine {
        Some(Some(engine)) if !ENGINES.contains(&engine.as_str()) => {
            return Err(E::Bad("Unknown engine."));
        }
        Some(Some(_)) if !game => return Err(E::Bad("Only a game has an engine.")),
        Some(engine) => engine,
        None => current.engine.filter(|_| game),
    };
    let framework = match input.framework {
        Some(Some(framework)) if !FRAMEWORKS.contains(&framework.as_str()) => {
            return Err(E::Bad("Unknown framework."));
        }
        Some(Some(_)) if !software => {
            return Err(E::Bad("Only an app or a site has a framework."));
        }
        Some(framework) => framework,
        None => current.framework.filter(|_| software),
    };
    let languages = match input.languages {
        Some(given) => known(&given, &LANGUAGES).ok_or(E::Bad("Unknown programming language."))?,
        None => current.languages,
    };
    let repository = match input.repository {
        Some(url) => {
            clean_url(url).map_err(|_| E::Bad("The repository link must start with https://."))?
        }
        None => current.repository,
    };
    let color = input.color.unwrap_or(current.color);
    if !COLORS.contains(&color.as_str()) {
        return Err(E::Bad("There is no such project color."));
    }
    let icon = input.icon.unwrap_or(current.icon);
    if !ICONS.contains(&icon.as_str()) {
        return Err(E::Bad("There is no such project icon."));
    }
    let lead_id = input.lead_id.unwrap_or(current.lead_id);
    if let Some(lead) = lead_id {
        let mut conn = app.pool.acquire().await?;
        if !workspaces::participant(&mut conn, workspace, lead).await? {
            return Err(E::Bad(
                "The lead must be a member or an agent of the workspace.",
            ));
        }
    }
    Ok(Clean {
        name,
        description,
        state,
        kind,
        platforms,
        engine,
        framework,
        languages,
        repository,
        color,
        icon,
        lead_id,
        target_date: input.target_date.unwrap_or(current.target_date),
    })
}

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    Ok(Json(
        json!({"projects": load(&app.pool, ws.id, None).await?}),
    ))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    Ok(Json(json!({"project": one(&app.pool, ws.id, id).await?})))
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(mut input): J<ProjectInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    if input.name.is_none() {
        return Err(E::Bad("Enter a project name, up to 80 characters."));
    }
    let empty = Clean {
        name: String::new(),
        description: String::new(),
        state: "planned".into(),
        kind: None,
        platforms: Vec::new(),
        engine: None,
        framework: None,
        languages: Vec::new(),
        repository: None,
        color: "gray".into(),
        icon: "project".into(),
        lead_id: None,
        target_date: None,
    };
    let build = input.build.take();
    let project = clean(&app, ws.id, input, empty).await?;
    if build.is_some() && (project.kind.is_none() || project.description.is_empty()) {
        return Err(E::Bad(
            "Choose the project type and describe what you want to get.",
        ));
    }
    let mut tx = app.pool.begin().await?;
    let (id,): (Uuid,) = sqlx::query_as(
        "INSERT INTO projects (workspace_id, name, description, state, lead_id, target_date, type, platforms,
                               color, icon, engine, framework, languages, repository)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id",
    )
    .bind(ws.id)
    .bind(&project.name)
    .bind(&project.description)
    .bind(&project.state)
    .bind(project.lead_id)
    .bind(project.target_date)
    .bind(&project.kind)
    .bind(&project.platforms)
    .bind(&project.color)
    .bind(&project.icon)
    .bind(&project.engine)
    .bind(&project.framework)
    .bind(&project.languages)
    .bind(&project.repository)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| unique(e, TAKEN))?;
    if let Some(setup) = build {
        crate::builds::start(
            &mut tx,
            &ws,
            viewer.id,
            id,
            &project.name,
            &project.description,
            setup,
        )
        .await?;
    }
    tx.commit().await?;
    Ok(Json(json!({"project": one(&app.pool, ws.id, id).await?})))
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<ProjectInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    if input.build.is_some() {
        return Err(E::Bad(
            "Agents can create a project only on its first start.",
        ));
    }
    let current = one(&app.pool, ws.id, id).await?;
    let current = Clean {
        name: current.name,
        description: current.description,
        state: current.state,
        kind: current.kind,
        platforms: current.platforms,
        engine: current.engine,
        framework: current.framework,
        languages: current.languages,
        repository: current.repository,
        color: current.color,
        icon: current.icon,
        lead_id: current.lead.map(|lead| lead.id),
        target_date: current.target_date,
    };
    let project = clean(&app, ws.id, input, current).await?;
    sqlx::query(
        "UPDATE projects SET name = $3, description = $4, state = $5, lead_id = $6,
                target_date = $7, type = $8, platforms = $9, color = $10, icon = $11,
                engine = $12, framework = $13, languages = $14, repository = $15, updated_at = now()
         WHERE id = $1 AND workspace_id = $2",
    )
    .bind(id)
    .bind(ws.id)
    .bind(&project.name)
    .bind(&project.description)
    .bind(&project.state)
    .bind(project.lead_id)
    .bind(project.target_date)
    .bind(&project.kind)
    .bind(&project.platforms)
    .bind(&project.color)
    .bind(&project.icon)
    .bind(&project.engine)
    .bind(&project.framework)
    .bind(&project.languages)
    .bind(&project.repository)
    .execute(&app.pool)
    .await
    .map_err(|e| unique(e, TAKEN))?;
    Ok(Json(json!({"project": one(&app.pool, ws.id, id).await?})))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut tx = app.pool.begin().await?;
    // The lock keeps new issues out of the project until it is gone.
    sqlx::query("SELECT FROM projects WHERE id = $1 AND workspace_id = $2 FOR UPDATE")
        .bind(id)
        .bind(ws.id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(E::NotFound(MISSING))?;
    delete(&mut tx, id).await?;
    tx.commit().await?;
    tokio::spawn(crate::storage::sweep(app));
    Ok(StatusCode::NO_CONTENT)
}

/// The projects of the workspace that the person keeps at the top of the menu.
pub async fn pinned(pool: &PgPool, workspace: Uuid, user: Uuid) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar(
        "SELECT p.id FROM project_pins s JOIN projects p ON p.id = s.project_id
         WHERE s.user_id = $2 AND p.workspace_id = $1 AND p.archived_at IS NULL ORDER BY p.id",
    )
    .bind(workspace)
    .bind(user)
    .fetch_all(pool)
    .await
}

/// Everyone pins for themselves. Pinning twice changes nothing.
pub async fn pin(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    // DO UPDATE, unlike DO NOTHING, counts the row that is already there: none means there is no such project.
    let found = sqlx::query(
        "INSERT INTO project_pins (user_id, project_id)
         SELECT $3, id FROM projects WHERE id = $1 AND workspace_id = $2
         ON CONFLICT (user_id, project_id) DO UPDATE SET user_id = EXCLUDED.user_id",
    )
    .bind(id)
    .bind(ws.id)
    .bind(viewer.id)
    .execute(&app.pool)
    .await?;
    if found.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn unpin(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    sqlx::query(
        "DELETE FROM project_pins WHERE user_id = $3
         AND project_id = (SELECT id FROM projects WHERE id = $1 AND workspace_id = $2)",
    )
    .bind(id)
    .bind(ws.id)
    .bind(viewer.id)
    .execute(&app.pool)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Deletes a locked project with all that is in it.
pub(crate) async fn delete(conn: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    // Videos, 3D models and the build are issues too. Triggers list the files for `storage::sweep`.
    for query in [
        "DELETE FROM issues WHERE project_id = $1",
        "DELETE FROM conversations WHERE project_id = $1",
        "DELETE FROM projects WHERE id = $1",
    ] {
        sqlx::query(query).bind(id).execute(&mut *conn).await?;
    }
    Ok(())
}
