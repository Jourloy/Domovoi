//! Signing the tray app in through the browser. The owner confirms on the site and gets a one-time
//! code; the browser hands it to the app on this computer, and the app trades it for agent keys.

use crate::{
    App, E, J, P, R, agents,
    auth::{self, Viewer, access, bearer},
    automation::announce,
    computers::{self, Computer},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

const MAX_AGENTS: usize = 10;

#[derive(Deserialize)]
pub struct CodeInput {
    agents: Vec<String>,
    challenge: String,
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<CodeInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    if input.agents.is_empty() || input.agents.len() > MAX_AGENTS || !is_sha256(&input.challenge) {
        return Err(E::Bad("Invalid request data."));
    }
    let names = input
        .agents
        .iter()
        .map(|name| agents::clean_name(name))
        .collect::<R<Vec<String>>>()?;
    let code = auth::invite_token();
    sqlx::query("DELETE FROM connection_codes WHERE expires_at < now()")
        .execute(&app.pool)
        .await?;
    sqlx::query(
        "INSERT INTO connection_codes (code_hash, challenge, workspace_id, created_by, agents, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + interval '5 minutes')",
    )
    .bind(auth::sha256_hex(&code))
    .bind(&input.challenge)
    .bind(ws.id)
    .bind(viewer.id)
    .bind(names)
    .execute(&app.pool)
    .await?;
    Ok(Json(json!({"code": code})))
}

#[derive(Deserialize)]
pub struct ExchangeInput {
    verifier: String,
    /// Where the app runs; apps before several computers do not say.
    computer: Option<Computer>,
}

/// The code comes as the bearer token. Any attempt spends it, also one with a wrong verifier.
pub async fn exchange(
    State(app): State<App>,
    headers: HeaderMap,
    J(input): J<ExchangeInput>,
) -> R<Json<Value>> {
    let row: Option<(String, Uuid, Uuid, Vec<String>)> = sqlx::query_as(
        "DELETE FROM connection_codes WHERE code_hash = $1 AND expires_at > now()
         RETURNING challenge, workspace_id, created_by, agents",
    )
    .bind(auth::sha256_hex(bearer(&headers)?))
    .fetch_optional(&app.pool)
    .await?;
    let (challenge, workspace, owner, names) = row.ok_or(E::Unauth)?;
    if auth::sha256_hex(&input.verifier) != challenge {
        return Err(E::Unauth);
    }
    let mut tx = app.pool.begin().await?;
    // The person may have stopped being an owner since the code was given out.
    let (person, slug, name): (String, String, String) = sqlx::query_as(
        "SELECT u.name, w.slug, w.name FROM members m
         JOIN users u ON u.id = m.user_id JOIN workspaces w ON w.id = m.workspace_id
         WHERE m.workspace_id = $1 AND m.user_id = $2 AND m.role = 'owner'",
    )
    .bind(workspace)
    .bind(owner)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::Forbidden)?;
    let computer = match &input.computer {
        Some(computer) => {
            let id = computers::connect(&mut tx, workspace, computer).await?;
            computers::describe(&mut tx, id, computer).await?;
            Some(id)
        }
        None => None,
    };
    let mut connected = Vec::with_capacity(names.len());
    for name in &names {
        let (agent, key) = agents::connect(&mut tx, workspace, name, owner, computer).await?;
        connected.push(json!({"agent": agent, "key": key}));
    }
    announce(&mut tx, workspace).await?;
    tx.commit().await?;
    Ok(Json(json!({
        "user": {"name": person},
        "workspace": {"id": workspace, "slug": slug, "name": name},
        "agents": connected,
    })))
}

/// Signing out: an agent revokes the key it called with.
pub async fn key_revoke(
    viewer: Viewer,
    State(app): State<App>,
    headers: HeaderMap,
) -> R<StatusCode> {
    if viewer.human().is_ok() {
        return Err(E::Forbidden);
    }
    if viewer.assistant() {
        crate::assistants::sign_out(&app, bearer(&headers)?).await?;
        return Ok(StatusCode::NO_CONTENT);
    }
    sqlx::query("DELETE FROM agent_keys WHERE key_hash = $1")
        .bind(auth::sha256_hex(bearer(&headers)?))
        .execute(&app.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}
