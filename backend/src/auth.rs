//! Who is calling: a person with an access token (`accounts.rs`, or the sign-in service of the hosted site) or an agent with a `dmv_` key,
//! and what that caller may do in a workspace.

use crate::{App, E, R, User};
use axum::{
    extract::FromRequestParts,
    http::{HeaderMap, request::Parts},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Utc};
use rand::Rng;
use serde::Serialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::FromRow;
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use uuid::Uuid;

pub const KEY_PREFIX: &str = "dmv_";
const KEY_BODY: usize = 43;
const INSPECT_TTL: Duration = Duration::from_secs(30);
const INSPECT_MAX: usize = 10_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Human,
    /// An agent and the one workspace it belongs to.
    App(Uuid),
}

#[derive(Clone)]
pub struct Viewer {
    pub id: Uuid,
    pub name: String,
    pub kind: Kind,
    /// The computer whose app holds the agent key (`computers.rs`).
    pub computer: Option<Uuid>,
    /// Only of an assistant (`assistants.rs`): all it may see and change. For the rest it is held to what an agent is.
    pub projects: Option<Vec<Uuid>>,
    /// Runs the whole server: the first account, on the hosted site the role `admin` in its sign-in service. Nothing to do with workspaces.
    pub admin: bool,
}

impl Viewer {
    pub fn user(&self) -> User {
        User {
            id: self.id,
            name: self.name.clone(),
            kind: match self.kind {
                Kind::Human => "human",
                Kind::App(_) if self.assistant() => "assistant",
                Kind::App(_) => "app",
            }
            .into(),
        }
    }

    pub fn assistant(&self) -> bool {
        self.projects.is_some()
    }

    pub fn human(&self) -> R<()> {
        match self.kind {
            Kind::Human => Ok(()),
            Kind::App(_) => Err(E::Forbidden),
        }
    }

    pub fn admin(&self) -> R<()> {
        if self.admin {
            Ok(())
        } else {
            Err(E::Forbidden)
        }
    }
}

pub fn bearer(headers: &HeaderMap) -> R<&str> {
    headers
        .get("authorization")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .ok_or(E::Unauth)
}

impl FromRequestParts<App> for Viewer {
    type Rejection = E;
    async fn from_request_parts(parts: &mut Parts, app: &App) -> R<Self> {
        // Only `assistants::guard` lets an assistant in, where it has checked the request.
        if let Some(assistant) = parts.extensions.get::<Viewer>() {
            return Ok(assistant.clone());
        }
        viewer(app, bearer(&parts.headers)?).await
    }
}

pub async fn viewer(app: &App, token: &str) -> R<Viewer> {
    // An agent key never leaves this service.
    if token.starts_with(KEY_PREFIX) {
        return agent(app, token).await;
    }
    // Nor does what an assistant comes with: `assistants::guard` and `connector.rs` have let it in already.
    let assistants = [
        crate::assistants::KEY_PREFIX,
        crate::oauth::ACCESS_PREFIX,
        crate::oauth::REFRESH_PREFIX,
    ];
    if assistants.iter().any(|prefix| token.starts_with(prefix)) {
        return Err(E::Unauth);
    }
    if app.cfg.self_hosted {
        return crate::accounts::viewer(app, token).await;
    }
    let account = match app.inspected.get(token) {
        Some(account) => account,
        None => {
            let account = inspect(app, token).await?;
            app.inspected.put(token, &account);
            account
        }
    };
    human(app, &account).await
}

async fn inspect(app: &App, token: &str) -> R<Account> {
    let response = app
        .http
        .post(format!(
            "{}/api/v1/internal/tokens/inspect",
            app.cfg.auth_url.trim_end_matches('/')
        ))
        .header("X-Service-Token", &app.cfg.auth_token)
        .json(&json!({"token": token}))
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|error| {
            tracing::error!(%error, "auth inspect");
            E::Internal
        })?;
    let status = response.status();
    // Auth being down is not a reason to sign the person out.
    if status.is_server_error() {
        tracing::error!(%status, "auth inspect");
        return Err(E::Internal);
    }
    if !status.is_success() {
        return Err(E::Unauth);
    }
    let value: Value = response.json().await.map_err(|_| E::Internal)?;
    account_from_inspect(&value, &app.cfg.project_code)
}

/// What Auth knows about a person that matters here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Account {
    pub id: String,
    pub admin: bool,
}

/// The account of an active access token of an active profile of this project.
pub fn account_from_inspect(v: &Value, project: &str) -> R<Account> {
    if v["active"] != true || v["claims"]["tokenType"] != "access" {
        return Err(E::Unauth);
    }
    if v["profile"]["projectCode"] != project || v["profile"]["status"] != "active" {
        return Err(E::Forbidden);
    }
    match v["account"]["id"].as_str().map(str::trim) {
        Some(id) if !id.is_empty() => Ok(Account {
            id: id.to_owned(),
            admin: v["profile"]["role"] == "admin",
        }),
        _ => Err(E::Unauth),
    }
}

/// The `users` row of an Auth account; the first request creates it with an empty name.
async fn human(app: &App, account: &Account) -> R<Viewer> {
    const FIND: &str = "SELECT id, name FROM users WHERE account_id = $1";
    let mut row: Option<(Uuid, String)> = sqlx::query_as(FIND)
        .bind(&account.id)
        .fetch_optional(&app.pool)
        .await?;
    if row.is_none() {
        sqlx::query(
            "INSERT INTO users (kind, account_id) VALUES ('human', $1) ON CONFLICT (account_id) DO NOTHING",
        )
        .bind(&account.id)
        .execute(&app.pool)
        .await?;
        row = sqlx::query_as(FIND)
            .bind(&account.id)
            .fetch_optional(&app.pool)
            .await?;
    }
    let (id, name) = row.ok_or(E::Internal)?;
    Ok(Viewer {
        id,
        name,
        kind: Kind::Human,
        computer: None,
        projects: None,
        admin: account.admin,
    })
}

async fn agent(app: &App, token: &str) -> R<Viewer> {
    if !key_shape(token) {
        return Err(E::Unauth);
    }
    let row: Option<AgentKey> = sqlx::query_as(
        "SELECT k.id AS key_id, u.id AS user_id, u.name, u.workspace_id, k.computer_id,
                k.last_used_at
         FROM agent_keys k JOIN users u ON u.id = k.user_id
         WHERE k.key_hash = $1 AND u.disabled_at IS NULL",
    )
    .bind(sha256_hex(token))
    .fetch_optional(&app.pool)
    .await?;
    let key = row.ok_or(E::Unauth)?;
    if key
        .last_used_at
        .is_none_or(|at| Utc::now() - at >= chrono::Duration::minutes(1))
    {
        sqlx::query("UPDATE agent_keys SET last_used_at = now() WHERE id = $1")
            .bind(key.key_id)
            .execute(&app.pool)
            .await?;
    }
    Ok(Viewer {
        id: key.user_id,
        name: key.name,
        kind: Kind::App(key.workspace_id),
        computer: key.computer_id,
        projects: None,
        admin: false,
    })
}

#[derive(FromRow)]
struct AgentKey {
    key_id: Uuid,
    user_id: Uuid,
    name: String,
    workspace_id: Uuid,
    computer_id: Option<Uuid>,
    last_used_at: Option<DateTime<Utc>>,
}

pub fn key_shape(token: &str) -> bool {
    token.strip_prefix(KEY_PREFIX).is_some_and(|body| {
        body.len() == KEY_BODY && body.bytes().all(|b| b.is_ascii_alphanumeric())
    })
}

/// `dmv_` and 43 base62 characters.
pub fn new_key() -> String {
    key_with(KEY_PREFIX)
}

pub fn key_with(prefix: &str) -> String {
    let body: String = rand::rng()
        .sample_iter(rand::distr::Alphanumeric)
        .take(KEY_BODY)
        .map(char::from)
        .collect();
    format!("{prefix}{body}")
}

/// 32 random bytes, base64url without padding.
pub fn invite_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

pub fn sha256_hex(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}

/// Accounts of recently inspected tokens, keyed by the SHA-256 of the token.
#[derive(Default)]
pub struct InspectCache(Mutex<HashMap<[u8; 32], (Account, Instant)>>);

impl InspectCache {
    pub fn get(&self, token: &str) -> Option<Account> {
        let key: [u8; 32] = Sha256::digest(token.as_bytes()).into();
        let entries = self.0.lock().ok()?;
        entries
            .get(&key)
            .filter(|(_, until)| *until > Instant::now())
            .map(|(account, _)| account.clone())
    }

    pub fn put(&self, token: &str, account: &Account) {
        let key: [u8; 32] = Sha256::digest(token.as_bytes()).into();
        let Ok(mut entries) = self.0.lock() else {
            return;
        };
        let now = Instant::now();
        if entries.len() >= INSPECT_MAX {
            entries.retain(|_, (_, until)| *until > now);
        }
        // Still full of live entries: this token is inspected again next time.
        if entries.len() < INSPECT_MAX {
            entries.insert(key, (account.clone(), now + INSPECT_TTL));
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Member,
    App,
}

/// A workspace the caller is in, and the caller's role there.
pub struct Ws {
    pub id: Uuid,
    pub slug: String,
    pub name: String,
    pub role: Role,
}

impl Ws {
    pub fn owner(&self) -> R<()> {
        match self.role {
            Role::Owner => Ok(()),
            _ => Err(E::Forbidden),
        }
    }

    /// People only: agents do not manage members, invites, agents, statuses and projects.
    pub fn human(&self) -> R<()> {
        match self.role {
            Role::App => Err(E::Forbidden),
            _ => Ok(()),
        }
    }

    pub fn brief(&self) -> Value {
        json!({"id": self.id, "slug": self.slug, "name": self.name})
    }
}

/// A workspace where the caller is not a member answers 404, as if it did not exist.
pub async fn access(app: &App, viewer: &Viewer, slug: &str) -> R<Ws> {
    let row: Option<(Uuid, String, String, String)> = match viewer.kind {
        Kind::Human => sqlx::query_as(
            "SELECT w.id, w.slug, w.name, m.role FROM workspaces w
             JOIN members m ON m.workspace_id = w.id AND m.user_id = $2
             WHERE w.slug = $1",
        )
        .bind(slug)
        .bind(viewer.id),
        Kind::App(workspace) => sqlx::query_as(
            "SELECT id, slug, name, 'app'::text FROM workspaces WHERE slug = $1 AND id = $2",
        )
        .bind(slug)
        .bind(workspace),
    }
    .fetch_optional(&app.pool)
    .await?;
    let (id, slug, name, role) = row.ok_or(E::NotFound("Workspace not found."))?;
    Ok(Ws {
        id,
        slug,
        name,
        role: match role.as_str() {
            "owner" => Role::Owner,
            "member" => Role::Member,
            _ => Role::App,
        },
    })
}

/// The workspace of an agent key.
pub async fn agent_ws(app: &App, workspace: Uuid) -> R<Ws> {
    let (id, slug, name): (Uuid, String, String) =
        sqlx::query_as("SELECT id, slug, name FROM workspaces WHERE id = $1")
            .bind(workspace)
            .fetch_one(&app.pool)
            .await?;
    Ok(Ws {
        id,
        slug,
        name,
        role: Role::App,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(project: &str, status: &str) -> Value {
        json!({
            "active": true,
            "claims": {"tokenType": "access"},
            "account": {"id": "acc-google", "emailVerified": false},
            "profile": {"projectCode": project, "status": status, "role": "user", "nickname": ""},
        })
    }

    fn account(admin: bool) -> Account {
        Account {
            id: "acc-google".into(),
            admin,
        }
    }

    #[test]
    fn only_the_role_admin_of_auth_makes_an_admin() {
        for (role, admin) in [
            (json!("admin"), true),
            (json!("moderator"), false),
            (json!("user"), false),
            (Value::Null, false),
        ] {
            let mut value = payload("domovoi", "active");
            value["profile"]["role"] = role;
            assert_eq!(
                account_from_inspect(&value, "domovoi").ok(),
                Some(account(admin))
            );
        }
        // An admin of another project is nobody here.
        let mut other = payload("jourloy", "active");
        other["profile"]["role"] = json!("admin");
        assert!(account_from_inspect(&other, "domovoi").is_err());
    }

    #[test]
    fn any_active_profile_of_the_project_gets_in_without_an_email() {
        assert_eq!(
            account_from_inspect(&payload("domovoi", "active"), "domovoi").ok(),
            Some(account(false))
        );
        for (project, status) in [("jourloy", "active"), ("domovoi", "blocked")] {
            assert!(matches!(
                account_from_inspect(&payload(project, status), "domovoi"),
                Err(E::Forbidden)
            ));
        }
        let mut refresh = payload("domovoi", "active");
        refresh["claims"]["tokenType"] = json!("refresh");
        let mut inactive = payload("domovoi", "active");
        inactive["active"] = json!(false);
        let mut anonymous = payload("domovoi", "active");
        anonymous["account"] = json!({});
        for value in [refresh, inactive, anonymous, json!({"active": false})] {
            assert!(matches!(
                account_from_inspect(&value, "domovoi"),
                Err(E::Unauth)
            ));
        }
    }

    #[test]
    fn keys_have_the_documented_shape() {
        let key = new_key();
        assert_eq!(key.len(), 47);
        assert!(key_shape(&key));
        assert!(!key_shape("dmv_short"));
        assert!(!key_shape(&format!("dmv_{}", "-".repeat(43))));
        assert!(!key_shape(&key.replacen("dmv_", "dmx_", 1)));
        assert_ne!(new_key(), key);
        assert_eq!(sha256_hex("abc").len(), 64);
        let token = invite_token();
        assert_eq!(
            URL_SAFE_NO_PAD.decode(&token).map(|b| b.len()).ok(),
            Some(32)
        );
    }

    #[test]
    fn the_cache_returns_accounts_of_known_tokens_only() {
        let cache = InspectCache::default();
        assert_eq!(cache.get("t"), None);
        cache.put("t", &account(true));
        assert_eq!(cache.get("t"), Some(account(true)));
        assert_eq!(cache.get("u"), None);
    }
}
