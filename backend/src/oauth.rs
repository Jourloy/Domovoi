//! Signing in the assistants that live in a browser, such as Claude or ChatGPT: a connector (`connector.rs`) finds here, by
//! OAuth 2.1, whom to ask and how, the owner allows it on the site and chooses the projects, and it gets short-lived tokens.
//! What it becomes is an assistant (`assistants.rs`) like one with an app of its own.
//!
//! Every client is public (PKCE instead of a secret) and none is kept: one is named by the address of its own description, or
//! by an id that `register` makes out of what the client has said about itself. Neither proves who it is, so the site shows
//! where the answer goes, and it goes only to an address of that client.

use crate::{
    App, E, J, R,
    assistants::{self, BY_TOKEN},
    auth::{self, Viewer, access},
    outside, text,
};
use axum::{
    Json,
    extract::{RawQuery, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, PgConnection};
use std::time::Duration;
use uuid::Uuid;

pub const ACCESS_PREFIX: &str = "dmo_";
pub const REFRESH_PREFIX: &str = "dmr_";
const CLIENT_PREFIX: &str = "dmc_";
const ACCESS_SECONDS: i64 = 60 * 60;
const MAX_REDIRECTS: usize = 10;
const MAX_ADDRESS: usize = 1000;
/// It travels in an address.
const MAX_CLIENT: usize = 4000;
const MAX_DOCUMENT: usize = 64 * 1024;
fn broken() -> E {
    E::Bad("This request to connect is broken. Start again where you add the connector.")
}
fn unknown() -> E {
    E::Bad("Domovoi could not check who wants to connect. Start again where you add the connector.")
}
/// What a browser runs or opens by itself, so it is nobody's address to come back to.
const NOT_APPS: &[&str] = &[
    "about",
    "blob",
    "chrome",
    "data",
    "file",
    "filesystem",
    "ftp",
    "intent",
    "javascript",
    "vbscript",
    "view-source",
    "ws",
    "wss",
];

/// Where the site is for others. Without it nobody can be told where to come, so there are no connectors.
fn site(app: &App) -> R<&str> {
    app.site.as_deref().ok_or(E::NotFound("Not found."))
}

pub(crate) fn address(site: &str) -> String {
    format!("{site}/mcp")
}

/// What a request without a token, or with a dead one, is told: where to learn how to sign in.
pub(crate) fn challenge(site: &str, dead: bool) -> String {
    let error = if dead {
        "error=\"invalid_token\", "
    } else {
        ""
    };
    format!(
        "Bearer {error}resource_metadata=\"{site}/.well-known/oauth-protected-resource/mcp\", scope=\"read write\""
    )
}

/* ---------- What a client reads first ---------- */

pub async fn resource(State(app): State<App>) -> R<Json<Value>> {
    let site = site(&app)?;
    Ok(Json(json!({
        "resource": address(site),
        "authorization_servers": [site],
        "scopes_supported": ["read", "write"],
        "bearer_methods_supported": ["header"],
        "resource_name": "Domovoi",
    })))
}

pub async fn server(State(app): State<App>) -> R<Json<Value>> {
    let site = site(&app)?;
    Ok(Json(json!({
        "issuer": site,
        "authorization_endpoint": format!("{site}/oauth/authorize"),
        "token_endpoint": format!("{site}/oauth/token"),
        "registration_endpoint": format!("{site}/oauth/register"),
        "revocation_endpoint": format!("{site}/oauth/revoke"),
        "scopes_supported": ["read", "write", "offline_access"],
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "client_id_metadata_document_supported": true,
        "authorization_response_iss_parameter_supported": true,
    })))
}

/* ---------- Clients ---------- */

/// An error as OAuth has it: a code from its list and a sentence for whoever reads the log.
#[derive(Debug)]
pub struct Refusal(StatusCode, &'static str, &'static str);

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        let Refusal(status, error, about) = self;
        (
            status,
            Json(json!({"error": error, "error_description": about})),
        )
            .into_response()
    }
}

fn refuse(error: &'static str, about: &'static str) -> Refusal {
    Refusal(StatusCode::BAD_REQUEST, error, about)
}

impl From<sqlx::Error> for Refusal {
    fn from(error: sqlx::Error) -> Self {
        tracing::error!(%error, "database");
        Refusal(
            StatusCode::INTERNAL_SERVER_ERROR,
            "server_error",
            "Could not complete the request.",
        )
    }
}

/// Both of a description at an address and of a registration.
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Client {
    #[serde(default)]
    client_name: String,
    redirect_uris: Vec<String>,
}

/// Only this computer hears what is sent there.
fn loopback(url: &Url) -> bool {
    url.scheme() == "http" && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
}

/// An address a client may get its answer at: a site, a program on this computer that listens or one with a scheme of its own.
fn redirect(address: &str) -> Option<Url> {
    let url = Url::parse(address).ok()?;
    let sound = address.len() <= MAX_ADDRESS
        && url.fragment().is_none()
        && url.username().is_empty()
        && url.password().is_none();
    let kind = match url.scheme() {
        "https" => url.has_host(),
        "http" => loopback(&url),
        scheme => !NOT_APPS.contains(&scheme),
    };
    (sound && kind).then_some(url)
}

/// A program on a computer listens on whatever port is free, so there the port says nothing.
fn portless(url: &Url) -> Url {
    let mut url = url.clone();
    if loopback(&url) {
        _ = url.set_port(None);
    }
    url
}

fn own_redirect(client: &Client, asked: &str) -> Option<Url> {
    let url = redirect(asked)?;
    client
        .redirect_uris
        .iter()
        .any(|own| {
            own == asked
                || (loopback(&url)
                    && redirect(own).is_some_and(|own| portless(&own) == portless(&url)))
        })
        .then_some(url)
}

fn client_name(name: &str) -> String {
    let name: String = name.chars().filter(|c| !c.is_control()).take(80).collect();
    name.trim().to_owned()
}

/// The host the answer goes to, '' for a program on the person's computer.
fn host(redirect: &Url) -> String {
    match redirect.scheme() {
        "https" => redirect.host_str().unwrap_or_default().to_owned(),
        _ => String::new(),
    }
}

/// Registration by RFC 7591, for clients without a description at an address. Nothing is kept: the id holds what was said, so
/// the same client always gets the same one.
pub async fn register(
    State(app): State<App>,
    input: Result<J<Client>, E>,
) -> Result<Response, Refusal> {
    if app.site.is_none() {
        return Ok(E::NotFound("Not found.").into_response());
    }
    let Ok(J(client)) = input else {
        return Err(refuse(
            "invalid_client_metadata",
            "Send JSON with redirect_uris and client_name.",
        ));
    };
    let addresses: Option<Vec<Url>> = client.redirect_uris.iter().map(|a| redirect(a)).collect();
    let addresses = addresses
        .filter(|a| (1..=MAX_REDIRECTS).contains(&a.len()))
        .ok_or(refuse(
            "invalid_redirect_uri",
            "Send 1 to 10 redirect_uris: https, http on this computer, or a scheme of your app.",
        ))?;
    let kept = Client {
        client_name: client_name(&client.client_name),
        redirect_uris: addresses
            .iter()
            .zip(&client.redirect_uris)
            .map(|(url, given)| {
                if loopback(url) {
                    portless(url).into()
                } else {
                    given.clone()
                }
            })
            .collect(),
    };
    let id = client_id(&kept);
    if id.len() > MAX_CLIENT {
        return Err(refuse(
            "invalid_client_metadata",
            "The redirect_uris are too long.",
        ));
    }
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "client_id": id,
            "client_id_issued_at": chrono::Utc::now().timestamp(),
            "client_name": kept.client_name,
            "redirect_uris": client.redirect_uris,
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
        })),
    )
        .into_response())
}

fn client_id(client: &Client) -> String {
    let said = json!([client.client_name, client.redirect_uris]);
    format!(
        "{CLIENT_PREFIX}{}",
        URL_SAFE_NO_PAD.encode(said.to_string())
    )
}

fn registered(id: &str) -> Option<Client> {
    let said = URL_SAFE_NO_PAD
        .decode(id.strip_prefix(CLIENT_PREFIX)?)
        .ok()?;
    let (name, redirect_uris): (String, Vec<String>) = serde_json::from_slice(&said).ok()?;
    Some(Client {
        client_name: client_name(&name),
        redirect_uris,
    })
}

/// The client of an id. One with a description is asked for it: only here, where a signed-in person waits for the answer.
async fn client(id: &str) -> R<Client> {
    if id.is_empty() || id.len() > MAX_CLIENT {
        return Err(broken());
    }
    if id.starts_with(CLIENT_PREFIX) {
        return registered(id).ok_or_else(broken);
    }
    let own = Url::parse(id)
        .is_ok_and(|url| url.as_str() == id && url.path().len() > 1 && url.fragment().is_none());
    if !own {
        return Err(broken());
    }
    let (http, url) = outside::client(id, Duration::from_secs(5), &[])
        .await
        .map_err(|_| unknown())?;
    let answer = http
        .get(url)
        .header("accept", "application/json")
        .send()
        .await
        .map_err(|_| unknown())?;
    if answer.status() != StatusCode::OK {
        return Err(unknown());
    }
    let document: Value = outside::body(answer, MAX_DOCUMENT)
        .await
        .and_then(|body| serde_json::from_str(&body).ok())
        .ok_or_else(unknown)?;
    if document["client_id"] != id {
        return Err(unknown());
    }
    let mut client: Client = serde_json::from_value(document).map_err(|_| unknown())?;
    client.client_name = client_name(&client.client_name);
    Ok(client)
}

/* ---------- Asking the owner ---------- */

/// Parameters of an address or of a form, where none may come twice but `resource`.
fn pairs(query: &str) -> Option<Vec<(String, String)>> {
    let url = Url::parse(&format!("http://localhost/?{query}")).ok()?;
    let pairs: Vec<(String, String)> = url.query_pairs().into_owned().collect();
    let twice = |i: usize, name: &str| pairs[..i].iter().any(|(other, _)| other == name);
    let sound = pairs
        .iter()
        .enumerate()
        .all(|(i, (name, _))| name == "resource" || !twice(i, name));
    sound.then_some(pairs)
}

fn one<'a>(pairs: &'a [(String, String)], name: &str) -> &'a str {
    pairs
        .iter()
        .find(|(key, _)| key == name)
        .map_or("", |(_, value)| value)
}

/// The tokens are for the MCP server here and nothing else.
fn is_ours(site: &str, pairs: &[(String, String)]) -> bool {
    pairs
        .iter()
        .filter(|(name, _)| name == "resource")
        .all(|(_, resource)| {
            let rest = resource.strip_prefix(site);
            matches!(rest, Some("" | "/" | "/mcp" | "/mcp/"))
        })
}

fn is_base64url(value: &str) -> bool {
    value
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// A request to connect from a client that is known, with an address that is its own.
struct Ask {
    client_id: String,
    client: Client,
    redirect: Url,
    given: Vec<(String, String)>,
}

impl Ask {
    async fn read(query: &str) -> R<Self> {
        let given = pairs(query).ok_or_else(broken)?;
        let client_id = one(&given, "client_id").to_owned();
        let client = client(&client_id).await?;
        // Nothing is sent to an address the client has not named: neither a code nor an error.
        let redirect = own_redirect(&client, one(&given, "redirect_uri")).ok_or_else(broken)?;
        Ok(Ask {
            client_id,
            client,
            redirect,
            given,
        })
    }

    /// The address with the answer.
    fn back(&self, site: &str, answer: &[(&str, &str)]) -> String {
        let mut url = self.redirect.clone();
        let state = one(&self.given, "state");
        url.query_pairs_mut()
            .extend_pairs(answer)
            .extend_pairs((!state.is_empty()).then_some(("state", state)))
            .append_pair("iss", site);
        url.into()
    }

    fn wrong(&self, site: &str) -> Option<&'static str> {
        let given = |name| one(&self.given, name);
        if given("response_type") != "code" {
            Some("unsupported_response_type")
        } else if given("code_challenge_method") != "S256"
            || given("code_challenge").len() != 43
            || !is_base64url(given("code_challenge"))
        {
            Some("invalid_request")
        } else if !is_ours(site, &self.given) {
            Some("invalid_target")
        } else {
            None
        }
    }

    /// Whether it asks for no more than reading.
    fn reads(&self) -> bool {
        let scopes: Vec<&str> = one(&self.given, "scope").split_whitespace().collect();
        scopes.contains(&"read") && !scopes.contains(&"write")
    }
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Before {
    workspace: String,
    name: String,
    project_ids: Vec<Uuid>,
    read_only: bool,
}

/// What the page of the site shows a person before they allow it. An address in `redirect` is where to go at once: the client
/// gets the error itself.
pub async fn ask(
    viewer: Viewer,
    State(app): State<App>,
    RawQuery(query): RawQuery,
) -> R<Json<Value>> {
    viewer.human()?;
    let site = site(&app)?;
    let ask = Ask::read(&query.unwrap_or_default()).await?;
    if let Some(error) = ask.wrong(site) {
        return Ok(Json(
            json!({"redirect": ask.back(site, &[("error", error)])}),
        ));
    }
    let before: Vec<Before> = sqlx::query_as(
        "SELECT w.slug AS workspace, u.name, a.read_only,
                COALESCE((SELECT array_agg(p.id) FROM assistant_projects x JOIN projects p ON p.id = x.project_id
                          WHERE x.assistant_id = u.id AND p.archived_at IS NULL), '{}') AS project_ids
         FROM assistants a JOIN users u ON u.id = a.user_id JOIN workspaces w ON w.id = u.workspace_id
         JOIN members m ON m.workspace_id = w.id AND m.user_id = a.invited_by AND m.role = 'owner'
         WHERE a.client_id = $1 AND a.invited_by = $2 ORDER BY a.last_used_at DESC NULLS LAST",
    )
    .bind(&ask.client_id)
    .bind(viewer.id)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({
        "client": {"name": ask.client.client_name, "host": host(&ask.redirect)},
        "readOnly": ask.reads(),
        "before": before,
        "back": ask.back(site, &[("error", "access_denied")]),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Allowed {
    /// The parameters the client has come to the site with, as they were.
    request: String,
    workspace: String,
    name: String,
    project_ids: Vec<Uuid>,
    read_only: bool,
}

/// The owner allows it. The same client of the same person stays the same assistant: its access is what was chosen last.
pub async fn allow(viewer: Viewer, State(app): State<App>, J(input): J<Allowed>) -> R<Json<Value>> {
    viewer.human()?;
    let site = site(&app)?;
    let ws = access(&app, &viewer, &input.workspace).await?;
    ws.owner()?;
    let name = text(&input.name, 80, assistants::NAME_ERROR)?;
    let ask = Ask::read(&input.request).await?;
    if let Some(error) = ask.wrong(site) {
        return Ok(Json(
            json!({"redirect": ask.back(site, &[("error", error)])}),
        ));
    }
    let code = auth::invite_token();
    let mut tx = app.pool.begin().await?;
    tidy(&mut tx).await?;
    let known: Option<Uuid> = sqlx::query_scalar(
        "SELECT a.user_id FROM assistants a JOIN users u ON u.id = a.user_id
         WHERE a.client_id = $1 AND a.invited_by = $2 AND u.workspace_id = $3 ORDER BY u.created_at LIMIT 1 FOR UPDATE OF a",
    )
    .bind(&ask.client_id)
    .bind(viewer.id)
    .bind(ws.id)
    .fetch_optional(&mut *tx)
    .await?;
    let id = match known {
        Some(id) => {
            assistants::rename(&mut tx, id, &name).await?;
            id
        }
        None => assistants::insert(&mut tx, ws.id, &name).await?,
    };
    sqlx::query(
        "INSERT INTO assistants (user_id, invited_by, client_id, client_host, read_only) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id) DO UPDATE SET client_host = EXCLUDED.client_host, read_only = EXCLUDED.read_only",
    )
    .bind(id)
    .bind(viewer.id)
    .bind(&ask.client_id)
    .bind(host(&ask.redirect))
    .bind(input.read_only || ask.reads())
    .execute(&mut *tx)
    .await?;
    assistants::set_projects(&mut tx, ws.id, id, &input.project_ids).await?;
    sqlx::query(
        "INSERT INTO oauth_grants (assistant_id, client_id, redirect_uri, challenge, code_hash, code_expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + interval '5 minutes')",
    )
    .bind(id)
    .bind(&ask.client_id)
    .bind(one(&ask.given, "redirect_uri"))
    .bind(one(&ask.given, "code_challenge"))
    .bind(auth::sha256_hex(&code))
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(
        json!({"redirect": ask.back(site, &[("code", &code)])}),
    ))
}

/// Tokens past their time, and the sign-ins nothing is left of.
async fn tidy(conn: &mut PgConnection) -> R<()> {
    sqlx::query("DELETE FROM oauth_tokens WHERE expires_at < now()")
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "DELETE FROM oauth_grants g WHERE code_expires_at < now()
         AND NOT EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id)",
    )
    .execute(conn)
    .await?;
    Ok(())
}

/* ---------- Tokens ---------- */

const DEAD: Refusal = Refusal(
    StatusCode::BAD_REQUEST,
    "invalid_grant",
    "It is not valid any more. Connect again.",
);

pub async fn token(State(app): State<App>, body: String) -> Result<Response, Refusal> {
    let Some(site) = app.site.as_deref() else {
        return Ok(E::NotFound("Not found.").into_response());
    };
    let given = pairs(&body).ok_or(refuse("invalid_request", "A parameter comes twice."))?;
    let kind = one(&given, "grant_type");
    if !["authorization_code", "refresh_token"].contains(&kind) {
        return Err(refuse(
            "unsupported_grant_type",
            "Send grant_type authorization_code or refresh_token as a form.",
        ));
    }
    if one(&given, "client_id").is_empty() {
        return Err(refuse("invalid_request", "client_id is missing."));
    }
    if !is_ours(site, &given) {
        return Err(refuse(
            "invalid_target",
            "Tokens are given only for the MCP server of this site.",
        ));
    }
    let mut tx = app.pool.begin().await?;
    let grant = if kind == "refresh_token" {
        refreshed(&mut tx, &given).await?
    } else {
        redeemed(&mut tx, &given).await?
    };
    // What a wrong attempt has ended stays ended.
    let Some(grant) = grant else {
        tx.commit().await?;
        return Err(DEAD);
    };
    let access = auth::key_with(ACCESS_PREFIX);
    let refresh = auth::key_with(REFRESH_PREFIX);
    sqlx::query(
        "INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at)
         VALUES ($1, $3, 'access', now() + make_interval(secs => $4)), ($2, $3, 'refresh', now() + interval '90 days')",
    )
    .bind(auth::sha256_hex(&access))
    .bind(auth::sha256_hex(&refresh))
    .bind(grant)
    .bind(ACCESS_SECONDS as f64)
    .execute(&mut *tx)
    .await?;
    // Only while whoever has allowed it owns the workspace: otherwise the client would come for new tokens for ever.
    let read_only: Option<bool> = sqlx::query_scalar(&format!(
        "SELECT a.read_only FROM assistants a JOIN users u ON u.id = a.user_id
         JOIN members m ON m.user_id = a.invited_by AND m.workspace_id = u.workspace_id AND m.role = 'owner'
         WHERE u.disabled_at IS NULL AND a.user_id = ({BY_TOKEN})"
    ))
    .bind(auth::sha256_hex(&access))
    .fetch_optional(&mut *tx)
    .await?;
    let read_only = read_only.ok_or(DEAD)?;
    tx.commit().await?;
    Ok(Json(json!({
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": ACCESS_SECONDS,
        "refresh_token": refresh,
        "scope": if read_only { "read" } else { "read write" },
    }))
    .into_response())
}

async fn end(conn: &mut PgConnection, grant: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM oauth_grants WHERE id = $1")
        .bind(grant)
        .execute(conn)
        .await?;
    Ok(())
}

#[derive(FromRow)]
struct Code {
    id: Uuid,
    client_id: String,
    redirect_uri: String,
    challenge: String,
    code_used: bool,
    late: bool,
}

/// The sign-in of a code. It works once: whoever comes with it again, or without the verifier, may have stolen it, so nothing
/// it has given works any more.
async fn redeemed(
    conn: &mut PgConnection,
    given: &[(String, String)],
) -> Result<Option<Uuid>, sqlx::Error> {
    let code: Option<Code> = sqlx::query_as(
        "SELECT id, client_id, redirect_uri, challenge, code_used, code_expires_at < now() AS late
         FROM oauth_grants WHERE code_hash = $1 FOR UPDATE",
    )
    .bind(auth::sha256_hex(one(given, "code")))
    .fetch_optional(&mut *conn)
    .await?;
    let Some(code) = code else {
        return Ok(None);
    };
    let redirect = one(given, "redirect_uri");
    let sound = !code.code_used
        && !code.late
        && code.client_id == one(given, "client_id")
        && (redirect.is_empty() || redirect == code.redirect_uri)
        && code.challenge == challenge_of(one(given, "code_verifier"));
    if !sound {
        end(conn, code.id).await?;
        return Ok(None);
    }
    sqlx::query("UPDATE oauth_grants SET code_used = true WHERE id = $1")
        .bind(code.id)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "UPDATE assistants SET connected_at = now() WHERE user_id = (SELECT assistant_id FROM oauth_grants WHERE id = $1)",
    )
    .bind(code.id)
    .execute(conn)
    .await?;
    Ok(Some(code.id))
}

fn challenge_of(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

/// The sign-in of a refresh token, which is traded for a new one. A client whose answer was lost on the way, or that asks twice
/// at once, comes with the old one a moment later; much later only a thief does.
async fn refreshed(
    conn: &mut PgConnection,
    given: &[(String, String)],
) -> Result<Option<Uuid>, sqlx::Error> {
    let hash = auth::sha256_hex(one(given, "refresh_token"));
    let token: Option<(Uuid, String, bool)> = sqlx::query_as(
        "SELECT g.id, g.client_id, COALESCE(t.replaced_at < now() - interval '2 minutes', false)
         FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
         WHERE t.token_hash = $1 AND t.kind = 'refresh' AND t.expires_at > now() FOR UPDATE",
    )
    .bind(&hash)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((grant, client, stolen)) = token else {
        return Ok(None);
    };
    if stolen {
        end(conn, grant).await?;
        return Ok(None);
    }
    if client != one(given, "client_id") {
        return Ok(None);
    }
    // It is remembered for a while only to notice the thief.
    sqlx::query(
        "UPDATE oauth_tokens SET replaced_at = COALESCE(replaced_at, now()), expires_at = LEAST(expires_at, now() + interval '7 days')
         WHERE token_hash = $1",
    )
    .bind(&hash)
    .execute(conn)
    .await?;
    Ok(Some(grant))
}

/// RFC 7009: the client forgets us. It is told the same whether there was such a token or not.
pub async fn revoke(State(app): State<App>, body: String) -> Result<StatusCode, Refusal> {
    let given = pairs(&body).ok_or(refuse("invalid_request", "A parameter comes twice."))?;
    sqlx::query(
        "DELETE FROM oauth_grants WHERE id = (SELECT grant_id FROM oauth_tokens WHERE token_hash = $1)",
    )
    .bind(auth::sha256_hex(one(&given, "token")))
    .execute(&app.pool)
    .await?;
    Ok(StatusCode::OK)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_goes_to_a_site_or_a_program_of_the_person() {
        for address in [
            "https://claude.ai/api/mcp/auth_callback",
            "http://localhost:33418/callback",
            "http://127.0.0.1/",
            "http://[::1]:8080/x",
            "cursor://anysphere.cursor-mcp/oauth/callback",
            "com.example.app:/callback",
        ] {
            assert!(redirect(address).is_some(), "{address}");
        }
        for address in [
            "http://claude.ai/callback",
            "http://192.168.1.2/callback",
            "https://claude.ai/callback#x",
            "https://me@claude.ai/callback",
            "javascript:alert(1)",
            "JavaScript:alert(1)",
            "data:text/html,x",
            "file:///etc/passwd",
            "/callback",
            "",
        ] {
            assert!(redirect(address).is_none(), "{address}");
        }
    }

    #[test]
    fn only_a_local_port_may_differ() {
        let client = Client {
            client_name: "X".into(),
            redirect_uris: vec![
                "http://localhost/callback".into(),
                "https://x.com/callback".into(),
            ],
        };
        for own in [
            "http://localhost:5000/callback",
            "http://localhost/callback",
            "https://x.com/callback",
        ] {
            assert!(own_redirect(&client, own).is_some(), "{own}");
        }
        for other in [
            "http://127.0.0.1:5000/callback",
            "http://localhost:5000/other",
            "https://x.com:444/callback",
            "https://x.com/callback?a=1",
            "https://x.com/callback/",
            "https://y.com/callback",
        ] {
            assert!(own_redirect(&client, other).is_none(), "{other}");
        }
    }

    #[test]
    fn a_registration_is_read_back_from_its_id() {
        let client = Client {
            client_name: "Программа".into(),
            redirect_uris: vec!["https://x.com/callback".into()],
        };
        let id = client_id(&client);
        assert!(is_base64url(id.strip_prefix(CLIENT_PREFIX).unwrap()));
        assert_eq!(registered(&id), Some(client));
        assert_eq!(registered("dmc_???"), None);
        assert_eq!(registered("dmc_e30"), None);
    }

    #[test]
    fn a_parameter_comes_once() {
        assert!(pairs("a=1&b=2&resource=x&resource=y").is_some());
        assert!(pairs("a=1&a=2").is_none());
    }

    #[test]
    fn tokens_are_for_this_server_only() {
        let ours = |resource: &str| {
            is_ours(
                "https://x.com",
                &[("resource".to_owned(), resource.to_owned())],
            )
        };
        assert!(ours("https://x.com/mcp") && ours("https://x.com") && ours("https://x.com/"));
        assert!(!ours("https://x.com.evil.com/mcp") && !ours("https://y.com/mcp"));
        assert!(is_ours("https://x.com", &[]));
    }

    #[test]
    fn the_verifier_is_checked_as_the_standard_has_it() {
        // The example of RFC 7636.
        assert_eq!(
            challenge_of("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }
}
