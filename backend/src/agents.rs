//! Agents of a workspace and their API keys. Only owners manage them.

use crate::{
    App, E, J, P, R, User,
    auth::{self, Viewer, access},
    issues, text, unique,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

const MISSING: &str = "Agent not found.";
const TAKEN: &str = "An agent with this name already exists.";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Key {
    #[serde(skip)]
    user_id: Uuid,
    id: Uuid,
    prefix: String,
    created_at: DateTime<Utc>,
    last_used_at: Option<DateTime<Utc>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Agent {
    #[serde(flatten)]
    user: User,
    created_at: DateTime<Utc>,
    keys: Vec<Key>,
}

pub fn clean_name(name: &str) -> R<String> {
    text(name, 80, "Enter an agent name, up to 80 characters.")
}

/// A new key; only its hash and first 12 characters are kept.
/// `by`, the person who gives it out: the runs made with the key count as theirs. `computer`, whose app gets it.
async fn issue_key(
    conn: &mut PgConnection,
    agent: Uuid,
    by: Uuid,
    computer: Option<Uuid>,
) -> R<String> {
    let key = auth::new_key();
    sqlx::query(
        "INSERT INTO agent_keys (user_id, key_hash, prefix, created_by, computer_id)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(agent)
    .bind(auth::sha256_hex(&key))
    .bind(&key[..12])
    .bind(by)
    .bind(computer)
    .execute(conn)
    .await?;
    Ok(key)
}

async fn insert(conn: &mut PgConnection, workspace: Uuid, name: &str) -> R<User> {
    sqlx::query_as(
        "INSERT INTO users (kind, name, workspace_id) VALUES ('app', $1, $2) RETURNING id, name, kind",
    )
    .bind(name)
    .bind(workspace)
    .fetch_one(conn)
    .await
    .map_err(|e| unique(e, TAKEN))
}

/// The enabled agent of this name, made if there is none, and a new key for it.
pub async fn connect(
    conn: &mut PgConnection,
    workspace: Uuid,
    name: &str,
    by: Uuid,
    computer: Option<Uuid>,
) -> R<(User, String)> {
    let found: Option<User> = sqlx::query_as(
        "SELECT id, name, kind FROM users
         WHERE workspace_id = $1 AND lower(name) = lower($2) AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(workspace)
    .bind(name)
    .fetch_optional(&mut *conn)
    .await?;
    let agent = match found {
        Some(agent) => agent,
        None => insert(conn, workspace, name).await?,
    };
    let key = issue_key(conn, agent.id, by, computer).await?;
    Ok((agent, key))
}

/// An enabled agent of the workspace.
async fn enabled(conn: &mut PgConnection, workspace: Uuid, agent: Uuid) -> R<()> {
    let found: Option<(Uuid,)> = sqlx::query_as(
        "SELECT id FROM users WHERE id = $1 AND workspace_id = $2 AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(agent)
    .bind(workspace)
    .fetch_optional(conn)
    .await?;
    found.map(|_| ()).ok_or(E::NotFound(MISSING))
}

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let agents: Vec<(Uuid, String, String, DateTime<Utc>)> = sqlx::query_as(
        "SELECT id, name, kind, created_at FROM users
         WHERE workspace_id = $1 AND kind = 'app' AND disabled_at IS NULL ORDER BY created_at, id",
    )
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    let mut keys: Vec<Key> = sqlx::query_as(
        "SELECT k.user_id, k.id, k.prefix, k.created_at, k.last_used_at
         FROM agent_keys k JOIN users u ON u.id = k.user_id
         WHERE u.workspace_id = $1 ORDER BY k.created_at, k.id",
    )
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    let agents: Vec<Agent> = agents
        .into_iter()
        .map(|(id, name, kind, created_at)| {
            let (own, rest) = std::mem::take(&mut keys)
                .into_iter()
                .partition(|key: &Key| key.user_id == id);
            keys = rest;
            Agent {
                user: User { id, name, kind },
                created_at,
                keys: own,
            }
        })
        .collect();
    Ok(Json(json!({"agents": agents})))
}

#[derive(Deserialize)]
pub struct AgentInput {
    name: String,
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<AgentInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let name = clean_name(&input.name)?;
    let mut tx = app.pool.begin().await?;
    let agent = insert(&mut tx, ws.id, &name).await?;
    let key = issue_key(&mut tx, agent.id, viewer.id, None).await?;
    tx.commit().await?;
    Ok(Json(json!({"agent": agent, "key": key})))
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<AgentInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let agent: Option<User> = sqlx::query_as(
        "UPDATE users SET name = $3
         WHERE id = $1 AND workspace_id = $2 AND kind = 'app' AND disabled_at IS NULL
         RETURNING id, name, kind",
    )
    .bind(id)
    .bind(ws.id)
    .bind(clean_name(&input.name)?)
    .fetch_optional(&app.pool)
    .await
    .map_err(|e| unique(e, TAKEN))?;
    Ok(Json(json!({"agent": agent.ok_or(E::NotFound(MISSING))?})))
}

/// Disables the agent: its keys are revoked, its issues and comments keep their author.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let done = sqlx::query(
        "UPDATE users SET disabled_at = now()
         WHERE id = $1 AND workspace_id = $2 AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(id)
    .bind(ws.id)
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    sqlx::query("DELETE FROM agent_keys WHERE user_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM agent_settings WHERE agent_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    // Its steps leave the paths, and so does a council left without members. Nobody's issues go to it any more.
    for query in [
        "UPDATE agent_settings SET fallback_id = NULL
         WHERE fallback_id = $2 AND agent_id IN (SELECT id FROM users WHERE workspace_id = $1)",
        "DELETE FROM workflow_steps WHERE workspace_id = $1 AND (agent_id = $2 OR member_ids = ARRAY[$2]::uuid[])",
        "UPDATE workflow_steps SET member_ids = array_remove(member_ids, $2)
         WHERE workspace_id = $1 AND $2 = ANY(member_ids)",
    ] {
        sqlx::query(query)
            .bind(ws.id)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    issues::unassign(&mut tx, ws.id, id, viewer.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn key_create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    enabled(&mut tx, ws.id, id).await?;
    let key = issue_key(&mut tx, id, viewer.id, None).await?;
    tx.commit().await?;
    Ok(Json(json!({"key": key})))
}

pub async fn key_delete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id, key)): P<(String, Uuid, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let done = sqlx::query(
        "DELETE FROM agent_keys k USING users u
         WHERE k.id = $1 AND k.user_id = $2 AND u.id = k.user_id AND u.workspace_id = $3",
    )
    .bind(key)
    .bind(id)
    .bind(ws.id)
    .execute(&app.pool)
    .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound("Key not found."));
    }
    Ok(StatusCode::NO_CONTENT)
}
