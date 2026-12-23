//! MCP servers of Tripo Studio and Meshy (Streamable HTTP), each with an OAuth public client and PKCE.
//! https://www.tripo3d.ai/product-doc/studio/mcp/mcp-guide
//! https://docs.meshy.ai/en/api/remote-mcp
use super::{Cost, Permit, Request, Services, UNAVAILABLE, secrets};
use crate::{
    App, E, J, P, R,
    auth::{Viewer, access, invite_token, sha256_hex},
};
use axum::{Json, extract::State, http::StatusCode};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::time::Duration;
use uuid::Uuid;

const EXPIRED: E = E::Conflict("This link no longer works. Ask the workspace owner for a new one.");

/// Where a provider signs in and serves its tools.
#[derive(Clone)]
pub struct Remote {
    pub register: String,
    pub authorize: String,
    pub token: String,
    pub mcp: String,
    pub redirect: Option<String>,
}

impl Remote {
    pub fn tripo(oauth: &str, mcp: &str) -> Self {
        Self {
            register: format!("{oauth}/oauth2/register"),
            authorize: format!("{oauth}/oauth2/auth"),
            token: format!("{oauth}/oauth2/token"),
            mcp: mcp.into(),
            redirect: None,
        }
    }

    pub fn meshy(api: &str, site: &str, mcp: &str) -> Self {
        Self {
            register: format!("{api}/openapi/oauth/register"),
            authorize: format!("{site}/oauth/authorize"),
            token: format!("{api}/openapi/oauth/token"),
            mcp: mcp.into(),
            redirect: None,
        }
    }
}

/// What differs between the providers. Agents see a tool as `prefix` + its name on the server.
struct Provider {
    name: &'static str,
    client: &'static str,
    scope: Option<&'static str>,
    prefix: &'static str,
    login: &'static str,
    unconfigured: &'static str,
    connected: &'static str,
    /// None when an invited account holder cannot sign in: why not.
    uninvitable: Option<&'static str>,
    price: fn(&str) -> Option<Cost<'static>>,
}

const TRIPO: Provider = Provider {
    name: "tripo",
    client: "Domovoi (Tripo)",
    scope: Some(
        "offline_access asset:read asset:download asset:upload asset:create asset:edit task:read",
    ),
    prefix: "",
    login: "Could not sign in to Tripo. Connect Tripo again.",
    unconfigured: "Signing in to Tripo is not set up on the server.",
    connected: "Tripo is already connected. Refresh the list of services.",
    uninvitable: None,
    price: tripo_price,
};

// Meshy publishes no scopes for its tools: the sign-in grants the account's MCP access. It registers clients only with
// a return address on the computer, so the redirect is the Domovoi app's local server (`desktop/src/mcp.js`), which
// sends the browser on to the site: an invited account holder has no such app.
const MESHY: Provider = Provider {
    name: "meshy",
    client: "Domovoi (Meshy)",
    scope: None,
    prefix: "meshy_",
    login: "Could not sign in to Meshy. Connect Meshy again.",
    unconfigured: "Signing in to Meshy is not set up on the server.",
    connected: "Meshy is already connected. Refresh the list of services.",
    uninvitable: Some(
        "Meshy can be connected only on a computer with the Domovoi app running. Sign in to Meshy yourself.",
    ),
    price: meshy_price,
};

pub(super) fn remote(service: &str) -> bool {
    matches!(service, "tripo" | "meshy")
}

fn provider<'a>(cfg: &'a Services, service: &str) -> R<(&'static Provider, &'a Remote)> {
    match service {
        "tripo" => Ok((&TRIPO, &cfg.tripo)),
        "meshy" => Ok((&MESHY, &cfg.meshy)),
        _ => Err(E::Bad("Check the service name.")),
    }
}

impl Provider {
    fn login(&self) -> E {
        E::Conflict(self.login)
    }

    fn redirect<'a>(&self, remote: &'a Remote) -> R<&'a str> {
        remote
            .redirect
            .as_deref()
            .ok_or(E::Conflict(self.unconfigured))
    }
}

pub async fn start(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, service)): P<(String, String)>,
) -> R<Json<Value>> {
    prepare(&app, &viewer, &slug, &service, false).await
}

pub async fn invite(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, service)): P<(String, String)>,
) -> R<Json<Value>> {
    prepare(&app, &viewer, &slug, &service, true).await
}

async fn prepare(
    app: &App,
    viewer: &Viewer,
    slug: &str,
    service: &str,
    invited: bool,
) -> R<Json<Value>> {
    let (provider, remote) = provider(&app.services, service)?;
    let ws = access(app, viewer, slug).await?;
    ws.owner()?;
    let keys = secrets(app)?;
    if let Some(reason) = provider.uninvitable.filter(|_| invited) {
        return Err(E::Conflict(reason));
    }
    if invited
        && sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS (SELECT 1 FROM agent_services WHERE workspace_id=$1 AND service=$2)",
        )
        .bind(ws.id)
        .bind(service)
        .fetch_one(&app.pool)
        .await?
    {
        return Err(E::Conflict(provider.connected));
    }
    let redirect = provider.redirect(remote)?;
    let mut registration = json!({"client_name":provider.client, "redirect_uris":[redirect],
        "grant_types":["authorization_code","refresh_token"], "response_types":["code"],
        "token_endpoint_auth_method":"none"});
    if let Some(scope) = provider.scope {
        registration["scope"] = json!(scope);
    }
    let client: Value = app
        .services
        .http
        .post(&remote.register)
        .json(&registration)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| provider.login())?
        .json()
        .await
        .map_err(|_| provider.login())?;
    let id = client["client_id"].as_str().ok_or(provider.login())?;
    let token = invite_token();
    let verifier = invite_token();
    sqlx::query("INSERT INTO service_logins(workspace_id,user_id,service,state_hash,invite_hash,client_id,verifier,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,now()+interval '10 minutes') ON CONFLICT(workspace_id,user_id,service) DO UPDATE SET
        state_hash=excluded.state_hash, invite_hash=excluded.invite_hash, client_id=excluded.client_id,
        verifier=excluded.verifier, expires_at=excluded.expires_at")
        .bind(ws.id).bind(viewer.id).bind(service).bind((!invited).then(||sha256_hex(&token)))
        .bind(invited.then(||sha256_hex(&token))).bind(id).bind(keys.seal(ws.id,&verifier)).execute(&app.pool).await?;
    if invited {
        return Ok(Json(json!({"token":token})));
    }
    authorize(provider, remote, id, &verifier, &token)
}

#[derive(Deserialize)]
pub struct Invite {
    token: String,
}

pub async fn preview(
    State(app): State<App>,
    P(service): P<String>,
    J(input): J<Invite>,
) -> R<Json<Value>> {
    provider(&app.services, &service)?;
    let info: Value = sqlx::query_scalar(
        "SELECT json_build_object('name',w.name,'slug',w.slug,'owner',u.name)
         FROM service_logins l JOIN workspaces w ON w.id=l.workspace_id JOIN users u ON u.id=l.user_id
         JOIN members m ON m.workspace_id=l.workspace_id AND m.user_id=l.user_id
         WHERE l.invite_hash=$1 AND l.service=$2 AND l.state_hash IS NULL AND l.expires_at>now() AND m.role='owner'
         AND NOT EXISTS (SELECT 1 FROM agent_services WHERE workspace_id=l.workspace_id AND service=$2)",
    )
    .bind(sha256_hex(&input.token))
    .bind(&service)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(EXPIRED)?;
    Ok(Json(info))
}

pub async fn guest_start(
    State(app): State<App>,
    P(service): P<String>,
    J(input): J<Invite>,
) -> R<Json<Value>> {
    let (provider, remote) = provider(&app.services, &service)?;
    let keys = secrets(&app)?;
    let state = invite_token();
    // Spend the link atomically. Only the tab starting OAuth receives the replacement secret.
    let proof = invite_token();
    let (ws, id, sealed): (Uuid, String, Vec<u8>) = sqlx::query_as(
        "UPDATE service_logins l SET state_hash=$2, invite_hash=$3 FROM members m
         WHERE l.invite_hash=$1 AND l.service=$4 AND l.state_hash IS NULL AND l.expires_at>now()
         AND m.workspace_id=l.workspace_id AND m.user_id=l.user_id AND m.role='owner'
         AND NOT EXISTS (SELECT 1 FROM agent_services WHERE workspace_id=l.workspace_id AND service=$4)
         RETURNING l.workspace_id,l.client_id,l.verifier",
    )
    .bind(sha256_hex(&input.token))
    .bind(sha256_hex(&state))
    .bind(sha256_hex(&proof))
    .bind(&service)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(EXPIRED)?;
    let verifier = keys.open(ws, &sealed).ok_or(provider.login())?;
    let Json(mut login) = authorize(provider, remote, &id, &verifier, &state)?;
    login["proof"] = json!(proof);
    Ok(Json(login))
}

fn authorize(
    provider: &Provider,
    remote: &Remote,
    id: &str,
    verifier: &str,
    state: &str,
) -> R<Json<Value>> {
    let redirect = provider.redirect(remote)?;
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut params = vec![
        ("client_id", id),
        ("response_type", "code"),
        ("redirect_uri", redirect),
        ("resource", &remote.mcp),
        ("state", state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ];
    if let Some(scope) = provider.scope {
        params.push(("scope", scope));
    }
    let url =
        reqwest::Url::parse_with_params(&remote.authorize, &params).map_err(|_| E::Internal)?;
    Ok(Json(json!({"url":url.as_str(),"state":state})))
}

// A provider may not issue a refresh token: then the account signs in again once the access token expires.
#[derive(Serialize, Deserialize)]
struct Tokens {
    client: String,
    access: String,
    refresh: Option<String>,
    expires: i64,
}

async fn exchange(
    cfg: &Services,
    provider: &Provider,
    remote: &Remote,
    client: &str,
    grant: &[(&str, &str)],
    previous: Option<&str>,
) -> R<Tokens> {
    let mut params = vec![("client_id", client), ("resource", remote.mcp.as_str())];
    params.extend_from_slice(grant);
    let data: Value = cfg
        .http
        .post(&remote.token)
        .form(&params)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| provider.login())?
        .json()
        .await
        .map_err(|_| provider.login())?;
    Ok(Tokens {
        client: client.into(),
        access: data["access_token"]
            .as_str()
            .ok_or(provider.login())?
            .into(),
        refresh: data["refresh_token"].as_str().or(previous).map(Into::into),
        expires: Utc::now().timestamp() + data["expires_in"].as_i64().ok_or(provider.login())?,
    })
}

#[derive(Deserialize)]
pub struct Code {
    state: String,
    code: String,
}

pub async fn connect(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, service)): P<(String, String)>,
    J(input): J<Code>,
) -> R<StatusCode> {
    let (provider, _) = provider(&app.services, &service)?;
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let (id, sealed): (String, Vec<u8>) = sqlx::query_as(
        "DELETE FROM service_logins WHERE workspace_id=$1 AND user_id=$2 AND service=$3 AND state_hash=$4
         AND invite_hash IS NULL AND expires_at>now() RETURNING client_id, verifier",
    )
    .bind(ws.id)
    .bind(viewer.id)
    .bind(&service)
    .bind(sha256_hex(&input.state))
    .fetch_optional(&app.pool)
    .await?
    .ok_or(provider.login())?;
    let secret = exchange_code(&app, provider, ws.id, &id, &sealed, &input.code).await?;
    // Reconnecting a different account must never inherit access or spending permissions.
    let mut tx = app.pool.begin().await?;
    sqlx::query("INSERT INTO agent_services(workspace_id,service,secret) VALUES ($1,$2,$3)
         ON CONFLICT (workspace_id,service) DO UPDATE SET secret=excluded.secret,agents='{}',max_calls=0,used=0,budget=0,per_project=0,per_issue=0,per_call=0")
        .bind(ws.id).bind(&service).bind(secret).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct GuestCode {
    proof: String,
    state: String,
    code: String,
}

pub async fn guest_connect(
    State(app): State<App>,
    P(service): P<String>,
    J(input): J<GuestCode>,
) -> R<StatusCode> {
    let (provider, _) = provider(&app.services, &service)?;
    // Spend the proof before contacting the provider, including when the code is rejected.
    let (ws, owner, id, sealed): (Uuid, Uuid, String, Vec<u8>) = sqlx::query_as(
        "DELETE FROM service_logins l USING members m
         WHERE l.invite_hash=$1 AND l.state_hash=$2 AND l.service=$3 AND l.expires_at>now()
         AND m.workspace_id=l.workspace_id AND m.user_id=l.user_id AND m.role='owner'
         AND NOT EXISTS (SELECT 1 FROM agent_services WHERE workspace_id=l.workspace_id AND service=$3)
         RETURNING l.workspace_id,l.user_id,l.client_id,l.verifier",
    )
    .bind(sha256_hex(&input.proof))
    .bind(sha256_hex(&input.state))
    .bind(&service)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(EXPIRED)?;
    let secret = exchange_code(&app, provider, ws, &id, &sealed, &input.code).await?;
    // The inviter may have lost access or another owner may have connected the service during the exchange.
    let saved = sqlx::query(
        "INSERT INTO agent_services(workspace_id,service,secret)
         SELECT workspace_id,$3,$4 FROM members WHERE workspace_id=$1 AND user_id=$2 AND role='owner'
         ON CONFLICT DO NOTHING",
    )
    .bind(ws)
    .bind(owner)
    .bind(&service)
    .bind(secret)
    .execute(&app.pool)
    .await?;
    if saved.rows_affected() == 0 {
        return Err(EXPIRED);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn exchange_code(
    app: &App,
    provider: &Provider,
    ws: Uuid,
    id: &str,
    sealed: &[u8],
    code: &str,
) -> R<Vec<u8>> {
    let (_, remote) = self::provider(&app.services, provider.name)?;
    let keys = secrets(app)?;
    let verifier = keys.open(ws, sealed).ok_or(provider.login())?;
    let tokens = exchange(
        &app.services,
        provider,
        remote,
        id,
        &[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", provider.redirect(remote)?),
            ("code_verifier", &verifier),
        ],
        None,
    )
    .await?;
    Ok(keys.seal(ws, &json!(tokens).to_string()))
}

/// The access token of the connected account. A refresh token can rotate: refresh in a transaction of its own,
/// so that a rolled back reservation cannot lose it. Never call it while holding the account's row lock.
pub(super) async fn token(app: &App, ws: Uuid, service: &str) -> R<String> {
    let (provider, remote) = provider(&app.services, service)?;
    let keys = secrets(app)?;
    let mut tx = app.pool.begin().await?;
    let sealed: Vec<u8> = sqlx::query_scalar(
        "SELECT secret FROM agent_services WHERE workspace_id=$1 AND service=$2 FOR UPDATE",
    )
    .bind(ws)
    .bind(service)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(super::DENIED)?;
    let secret = keys.open(ws, &sealed).ok_or(provider.login())?;
    let mut tokens: Tokens = serde_json::from_str(&secret).map_err(|_| provider.login())?;
    if tokens.expires <= Utc::now().timestamp() + 60 {
        let refresh = tokens.refresh.ok_or(provider.login())?;
        tokens = exchange(
            &app.services,
            provider,
            remote,
            &tokens.client,
            &[("grant_type", "refresh_token"), ("refresh_token", &refresh)],
            Some(&refresh),
        )
        .await?;
        sqlx::query("UPDATE agent_services SET secret=$3 WHERE workspace_id=$1 AND service=$2")
            .bind(ws)
            .bind(service)
            .bind(keys.seal(ws, &json!(tokens).to_string()))
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(tokens.access)
}

// Never trust readOnlyHint or implicitly enable a new tool. Exports also use a plan quota.
fn tripo_price(name: &str) -> Option<Cost<'static>> {
    // Studio estimates (Tripo-Studio-MCP/references/credit-rules.md). Reserve for add-ons.
    Some(match name {
        "tripo_text_to_model" | "tripo_image_to_model" | "tripo_multiview_to_model" => {
            Cost::Estimate(200)
        }
        "tripo_texture_model" => Cost::Estimate(40),
        "tripo_rig_model" => Cost::Estimate(20),
        "tripo_text_to_motion" => Cost::Estimate(20),
        "tripo_retarget_model" => Cost::Estimate(10),
        "tripo_smart_low_poly_model" => Cost::Estimate(30),
        "tripo_generate_pbr" => Cost::Estimate(5),
        "tripo_uv_unwrap" => Cost::Estimate(20),
        "tripo_segment_model" => Cost::Estimate(40),
        "tripo_texture_upscale" => Cost::Estimate(10),
        "tripo_complete_model" | "tripo_export_model" | "tripo_create_image_upload_grant" => {
            Cost::Estimate(0)
        }
        "tripo_list_model_assets"
        | "tripo_list_motion_presets"
        | "tripo_list_motion_assets"
        | "tripo_get_motion_asset"
        | "tripo_get_model_task"
        | "tripo_get_model_task_progress"
        | "tripo_get_model_task_by_idempotency_key"
        | "tripo_get_model_asset"
        | "tripo_get_model_export" => Cost::Read,
        _ => return None,
    })
}

// https://docs.meshy.ai/en/api/pricing — the arguments are the agent's, so reserve the most the options can cost:
// 8K textures, ultra geometry (+5), a low-poly mesh (+10), ten animation actions, the prime motion and the dearest
// image model. Downloads use the plan's monthly allowance. Uploads are not offered: references go by HTTPS address.
fn meshy_price(name: &str) -> Option<Cost<'static>> {
    Some(match name {
        "image_to_3d" | "multi_image_to_3d" => Cost::Estimate(50),
        "text_to_3d_preview" => Cost::Estimate(35),
        "text_to_3d_refine" | "texture_model" => Cost::Estimate(15),
        "animate_model" => Cost::Estimate(30),
        "image_to_relief" => Cost::Estimate(20),
        "image_to_image" => Cost::Estimate(12),
        "text_to_motion" => Cost::Estimate(10),
        "text_to_image" => Cost::Estimate(9),
        "remesh_model" | "rig_model" => Cost::Estimate(5),
        "check_rigging" | "resize_model" => Cost::Estimate(1),
        "download_model" => Cost::Estimate(0),
        "get_balance" | "get_account" | "get_task" | "list_tasks" | "list_animations" => Cost::Read,
        _ => return None,
    })
}

struct Session<'a> {
    cfg: &'a Services,
    remote: &'a Remote,
    access: String,
    session: Option<reqwest::header::HeaderValue>,
    protocol: String,
    login: &'static str,
}

impl Session<'_> {
    async fn send(&mut self, message: Value) -> R<Value> {
        let mut post = self
            .cfg
            .http
            .post(&self.remote.mcp)
            .bearer_auth(&self.access)
            .header("accept", "application/json, text/event-stream")
            .json(&message);
        if message["method"] != "initialize" {
            post = post.header("mcp-protocol-version", &self.protocol);
            if let Some(id) = &self.session {
                post = post.header("mcp-session-id", id);
            }
        }
        let mut response = post.send().await.map_err(|_| UNAVAILABLE)?;
        if response.status() == StatusCode::UNAUTHORIZED {
            return Err(E::Conflict(self.login));
        }
        if !response.status().is_success() {
            return Err(UNAVAILABLE);
        }
        if message["id"].is_null() {
            return Ok(Value::Null);
        }
        if message["method"] == "initialize" {
            self.session = response.headers().get("mcp-session-id").cloned();
        }
        let sse = response
            .headers()
            .get("content-type")
            .is_some_and(|s| s.as_bytes().starts_with(b"text/event-stream"));
        let mut data = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| UNAVAILABLE)? {
            data.extend_from_slice(&chunk);
            if data.len() > 4 * 1024 * 1024 {
                return Err(UNAVAILABLE);
            }
            if sse {
                while let Some(end) = data.windows(2).enumerate().find_map(|(i, p)| {
                    (p == b"\n\n" || data[i..].starts_with(b"\r\n\r\n")).then_some(i)
                }) {
                    let len = if data[end] == b'\r' { 4 } else { 2 };
                    let event = String::from_utf8_lossy(&data[..end])
                        .lines()
                        .filter_map(|s| s.strip_prefix("data:"))
                        .collect::<Vec<_>>()
                        .join("\n");
                    data.drain(..end + len);
                    if let Ok(reply) = serde_json::from_str::<Value>(&event)
                        && reply["id"] == message["id"]
                    {
                        return result(reply);
                    }
                }
            }
        }
        let reply: Value = serde_json::from_slice(&data).map_err(|_| UNAVAILABLE)?;
        if reply["id"] != message["id"] {
            return Err(UNAVAILABLE);
        }
        result(reply)
    }

    async fn call(&mut self, name: &str, arguments: Map<String, Value>) -> R<Value> {
        self.send(json!({
            "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": {"name": name, "arguments": arguments}
        }))
        .await
    }
}

fn result(mut reply: Value) -> R<Value> {
    if reply["result"].is_object() {
        Ok(reply["result"].take())
    } else {
        Err(UNAVAILABLE)
    }
}

pub(super) async fn request(
    app: &App,
    ws: Uuid,
    agent: Uuid,
    request: &Request,
    service: &str,
    call: Option<(String, Map<String, Value>)>,
) -> R<Json<Value>> {
    let (provider, remote) = provider(&app.services, service)?;
    let listing = format!("{service}_tools");
    let (operation, cost) = if let Some((name, args)) = &call {
        if name == "tripo_create_image_upload_grant"
            && !(matches!(
                args.get("content_type").and_then(Value::as_str),
                Some("image/png" | "image/jpeg")
            ) && matches!(
                args.get("size_bytes").and_then(Value::as_u64),
                Some(1..=10_485_760)
            ) && args.len() == 2)
        {
            return Err(E::Bad("Upload a PNG or JPEG of up to 10 MiB."));
        }
        let native = name.strip_prefix(provider.prefix).ok_or(E::Forbidden)?;
        (name.as_str(), (provider.price)(native).ok_or(E::Forbidden)?)
    } else {
        (listing.as_str(), Cost::Read)
    };
    let access = match request
        .authorize(app, ws, agent, service, operation, cost)
        .await?
    {
        Permit::Notice(result) => return Ok(result),
        Permit::Key(access) => access,
    };
    if let Some((name, arguments)) = call {
        let mut rpc = open(&app.services, provider, remote, access).await?;
        let reply = rpc.call(&name[provider.prefix.len()..], arguments).await?;
        return Ok(Json(reply));
    }
    let tools = tools(&app.services, service, access).await?;
    Ok(Json(json!({"tools":tools})))
}

async fn open<'a>(
    cfg: &'a Services,
    provider: &Provider,
    remote: &'a Remote,
    access: String,
) -> R<Session<'a>> {
    let mut rpc = Session {
        cfg,
        remote,
        access,
        session: None,
        protocol: "2025-11-25".into(),
        login: provider.login,
    };
    let init = rpc
        .send(json!({
            "jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {
                "protocolVersion": rpc.protocol, "capabilities": {},
                "clientInfo": {"name": "Domovoi", "version": env!("CARGO_PKG_VERSION")}
            }
        }))
        .await?;
    rpc.protocol = init["protocolVersion"]
        .as_str()
        .ok_or(UNAVAILABLE)?
        .to_owned();
    rpc.send(json!({"jsonrpc":"2.0","method":"notifications/initialized"}))
        .await?;
    Ok(rpc)
}

pub(super) async fn tools(cfg: &Services, service: &str, access: String) -> R<Vec<Value>> {
    let (provider, remote) = provider(cfg, service)?;
    let mut rpc = open(cfg, provider, remote, access).await?;
    let mut tools = Vec::new();
    let mut params = json!({});
    for id in 2..=11 {
        let page = rpc
            .send(json!({"jsonrpc":"2.0","id":id,"method":"tools/list","params":params}))
            .await?;
        for item in page["tools"].as_array().ok_or(UNAVAILABLE)? {
            let Some(native) = item["name"].as_str() else {
                continue;
            };
            // The tray wraps this grant in a local file transfer and keeps the signed URL out of chat.
            if native == "tripo_create_image_upload_grant" {
                continue;
            }
            if let Some(cost) = (provider.price)(native) {
                let charge = !matches!(cost, Cost::Read);
                let prefix = if charge {
                    "Consumes one Domovoi attempt. "
                } else {
                    ""
                };
                tools.push(json!({"name":format!("{}{native}",provider.prefix),"inputSchema":item["inputSchema"],
                    "description":format!("{prefix}{}",item["description"].as_str().unwrap_or_default()),
                    "annotations":{"readOnlyHint":!charge}}));
            }
        }
        let Some(next) = page["nextCursor"].as_str() else {
            break;
        };
        params = json!({"cursor":next});
    }
    Ok(tools)
}

/// Meshy credits of the connected account. Reading them is free.
pub(super) async fn balance(cfg: &Services, access: String) -> R<i64> {
    let mut rpc = open(cfg, &MESHY, &cfg.meshy, access).await?;
    let reply = rpc.call("get_balance", Map::new()).await?;
    if reply["isError"] == true {
        return Err(UNAVAILABLE);
    }
    let data: Value = if reply["structuredContent"].is_object() {
        reply["structuredContent"].clone()
    } else {
        reply["content"]
            .as_array()
            .and_then(|parts| parts.iter().find_map(|p| p["text"].as_str()))
            .and_then(|text| serde_json::from_str(text).ok())
            .ok_or(UNAVAILABLE)?
    };
    data["balance"].as_i64().ok_or(UNAVAILABLE)
}
