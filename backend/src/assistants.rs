//! AI assistants of the owner, such as a ChatGPT dot. One works through an app of its own (`desktop/assistant`): the owner
//! gives it a one-time code from the site, the app trades the code for a key. It is neither a member nor an agent, so
//! nothing can be assigned to it, and it sees only the projects chosen for it. One that lives in a browser, such as Claude,
//! connects without an app (`oauth.rs`) and comes through `connector.rs`.
//!
//! `guard` is the only way in for both. It lets through what `OPEN` lists and nothing else, checks every id of a request
//! against the projects, and narrows lists down to them. A new route is closed until it is added there.

use crate::{
    App, E, J, P, R,
    auth::{self, Kind, Viewer, access, bearer},
    issues, oauth, text,
};
use axum::{
    Json, RequestExt,
    body::{Body, to_bytes},
    extract::{MatchedPath, RawPathParams, Request, State},
    http::{HeaderMap, Method, StatusCode, Uri, header::CONTENT_LENGTH},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Utc};
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
use std::collections::BTreeSet;
use uuid::Uuid;

/// Its own, so that a place which knows only agents' keys refuses it.
pub const KEY_PREFIX: &str = "dma_";
const MAX_BODY: usize = 256 * 1024;
const MAX_ASSISTANTS: i64 = 20;
const MISSING: &str = "Assistant not found.";
pub(crate) const NAME_ERROR: &str = "Enter a name, up to 80 characters.";
const OUTSIDE: &str = "Not found in the projects this assistant works with.";
pub(crate) const ONLY_READS: &str = "The owner lets this assistant read and change nothing.";

/* ---------- What it may do ---------- */

enum Rule {
    /// Only the ids are checked.
    Ids,
    /// A list: the parameter names its projects and never means "any".
    List(&'static str),
    /// Makes something in a project, which has to be named.
    New,
}
use Rule::{Ids, List, New};

/// Everything open to an assistant. The routes of a workspace go without its address.
const OPEN: &[(&str, &str, Rule)] = &[
    ("GET", "", Ids),
    ("GET", "/automation", Ids),
    ("GET", "/roles", Ids),
    ("GET", "/rules/text", Ids),
    ("GET", "/issues", List("project")),
    ("POST", "/issues", New),
    ("GET", "/issues/{identifier}", Ids),
    ("PATCH", "/issues/{identifier}", Ids),
    ("DELETE", "/issues/{identifier}", Ids),
    ("GET", "/issues/{identifier}/activity", Ids),
    ("GET", "/issues/{identifier}/comments", Ids),
    ("POST", "/issues/{identifier}/comments", Ids),
    ("PATCH", "/comments/{comment_id}", Ids),
    ("POST", "/issues/{identifier}/labels", Ids),
    ("DELETE", "/issues/{identifier}/labels/{label_id}", Ids),
    ("GET", "/issues/{identifier}/attachments", Ids),
    ("POST", "/issues/{identifier}/attachments", Ids),
    (
        "POST",
        "/issues/{identifier}/attachments/{attachment_id}/complete",
        Ids,
    ),
    ("GET", "/issues/{identifier}/measurement", Ids),
    ("GET", "/builds/{identifier}", Ids),
    ("GET", "/videos", List("project")),
    ("POST", "/videos", New),
    ("GET", "/videos/{identifier}", Ids),
    ("GET", "/models", List("project")),
    ("POST", "/models", New),
    ("GET", "/models/{identifier}", Ids),
    ("GET", "/articles", List("project")),
    ("POST", "/articles", New),
    ("GET", "/articles/{identifier}", Ids),
    ("POST", "/articles/{identifier}/versions", Ids),
    ("PUT", "/articles/{identifier}/cover", Ids),
    ("POST", "/articles/{identifier}/credits", Ids),
    ("POST", "/articles/{identifier}/submit", Ids),
    ("GET", "/telegram", Ids),
    ("GET", "/telegram/channels/{id}/members", Ids),
    ("GET", "/posts", List("projectId")),
    ("POST", "/posts", New),
    ("GET", "/issues/{identifier}/post", Ids),
    ("PUT", "/issues/{identifier}/post", Ids),
    ("DELETE", "/issues/{identifier}/post", Ids),
    ("GET", "/issues/{identifier}/post/comments", Ids),
    ("POST", "/issues/{identifier}/post/repeat", Ids),
    ("POST", "/issues/{identifier}/post/{action}", Ids),
    ("GET", "/contacts", List("project")),
    ("POST", "/contacts", New),
    ("GET", "/contacts/{contact_id}", List("project")),
    ("PATCH", "/contacts/{contact_id}", Ids),
    // The whole card stays: it may belong to projects the assistant does not see.
    (
        "DELETE",
        "/projects/{project_id}/contacts/{contact_id}",
        Ids,
    ),
    ("GET", "/deals", List("project")),
    ("POST", "/deals", New),
    ("GET", "/deals/{identifier}", Ids),
    ("PATCH", "/deals/{identifier}", Ids),
    ("GET", "/conversations", List("project")),
    ("POST", "/conversations", New),
    ("GET", "/conversations/{conversation_id}", Ids),
    ("PATCH", "/conversations/{conversation_id}", Ids),
    ("DELETE", "/conversations/{conversation_id}", Ids),
    ("POST", "/conversations/{conversation_id}/messages", Ids),
    ("PATCH", "/messages/{message_id}", Ids),
    ("DELETE", "/messages/{message_id}", Ids),
];
/// Outside workspaces: who it is, and signing out.
const OWN: &[(&str, &str)] = &[("GET", "/api/v1/me"), ("DELETE", "/api/v1/me/key")];
/// Parts of an address that do not name something of a project; the handlers look after them.
const FREE: &[&str] = &["slug", "action", "label_id", "attachment_id"];

fn rule(method: &str, route: &str) -> Option<&'static Rule> {
    if OWN.contains(&(method, route)) {
        return Some(&Ids);
    }
    let route = route.strip_prefix("/api/v1/workspaces/{slug}")?;
    OPEN.iter()
        .find(|(m, r, _)| (*m, *r) == (method, route))
        .map(|(_, _, rule)| rule)
}

/// An assistant that was let in: who it is, its projects and whether it only reads.
#[derive(Clone)]
pub(crate) struct Pass {
    pub viewer: Viewer,
    projects: Vec<(Uuid, String)>,
    pub read_only: bool,
}

/// How an assistant is found by the hash of what it came with: the key of its app, or a token of a connector.
const BY_KEY: &str = "SELECT user_id FROM assistants WHERE key_hash = $1";
pub(crate) const BY_TOKEN: &str =
    "SELECT g.assistant_id FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
    WHERE t.token_hash = $1 AND t.kind = 'access' AND t.expires_at > now()";

pub async fn guard(State(app): State<App>, mut request: Request, next: Next) -> Response {
    // `connector.rs` asks in the name of an assistant it has let in; nobody can send this from outside.
    let pass = match request.extensions_mut().remove::<Pass>() {
        Some(pass) => Ok(pass),
        None => match bearer(request.headers()) {
            Ok(token) if token.starts_with(KEY_PREFIX) => {
                let token = token.to_owned();
                known(&app, BY_KEY, &token).await
            }
            _ => return next.run(request).await,
        },
    };
    let admitted = match pass {
        Ok(pass) => admit(&app, pass, request).await,
        Err(error) => Err(error),
    };
    match admitted {
        Ok(request) => next.run(request).await,
        Err(error) => error.into_response(),
    }
}

/// The request as the handler may have it, with the assistant as its viewer.
async fn admit(app: &App, pass: Pass, mut request: Request) -> R<Request> {
    let Pass {
        viewer,
        projects,
        read_only,
    } = pass;
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(|path| path.as_str().to_owned())
        .ok_or(E::NotFound("Not found."))?;
    let rule = rule(request.method().as_str(), &route).ok_or(E::Forbidden)?;
    // Signing out is for everybody.
    if read_only && request.method() != Method::GET && route != "/api/v1/me/key" {
        return Err(E::Conflict(ONLY_READS));
    }
    let Kind::App(workspace) = viewer.kind else {
        return Err(E::Forbidden);
    };
    let reach: Vec<Uuid> = projects.iter().map(|(id, _)| *id).collect();

    let mut named = Named::default();
    let path = request
        .extract_parts::<RawPathParams>()
        .await
        .map_err(|_| E::NotFound("Not found."))?;
    let owned: Vec<String> = path
        .iter()
        .filter(|(name, _)| !FREE.contains(name))
        .map(|(_, value)| value.to_owned())
        .collect();

    let mut query: Vec<(String, String)> = request
        .extract_parts::<axum_extra::extract::Query<Vec<(String, String)>>>()
        .await
        .map_err(|_| E::Bad("Invalid request parameters."))?
        .0;
    if let List(name) = rule {
        query = narrowed(query, name, &projects)?;
    }
    for (_, value) in &query {
        named.add(value);
    }

    let (mut parts, body) = request.into_parts();
    let bytes = to_bytes(body, MAX_BODY).await.map_err(|_| E::TooLarge)?;
    let body = if bytes.is_empty() {
        Body::empty()
    } else {
        // The handler gets what was checked here, not the bytes as they came.
        let mut input: Value =
            serde_json::from_slice(&bytes).map_err(|_| E::Bad("Invalid request data."))?;
        if let Value::Object(fields) = &mut input {
            settle(fields, matches!(rule, New), &reach)?;
        }
        named.read(&input);
        parts.headers.remove(CONTENT_LENGTH);
        Body::from(input.to_string())
    };
    within(&app.pool, workspace, &reach, &owned, named).await?;

    parts.uri = with_query(&parts.uri, &query)?;
    parts.extensions.insert(viewer);
    Ok(Request::from_parts(parts, body))
}

#[derive(FromRow)]
struct Known {
    id: Uuid,
    name: String,
    workspace_id: Uuid,
    last_used_at: Option<DateTime<Utc>>,
    read_only: bool,
}

/// The assistant of a key or a token (`by`) and its projects that are not in the archive. It works only while whoever invited
/// it owns the workspace.
pub(crate) async fn known(app: &App, by: &str, token: &str) -> R<Pass> {
    let row: Option<Known> = sqlx::query_as(&format!(
        "SELECT u.id, u.name, u.workspace_id, a.last_used_at, a.read_only
         FROM assistants a JOIN users u ON u.id = a.user_id
         JOIN members m ON m.user_id = a.invited_by AND m.workspace_id = u.workspace_id AND m.role = 'owner'
         WHERE a.user_id = ({by}) AND u.disabled_at IS NULL"
    ))
    .bind(auth::sha256_hex(token))
    .fetch_optional(&app.pool)
    .await?;
    let Known {
        id,
        name,
        workspace_id: workspace,
        last_used_at: used,
        read_only,
    } = row.ok_or(E::Unauth)?;
    if used.is_none_or(|at| Utc::now() - at >= chrono::Duration::minutes(1)) {
        sqlx::query("UPDATE assistants SET last_used_at = now() WHERE user_id = $1")
            .bind(id)
            .execute(&app.pool)
            .await?;
    }
    let projects: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT p.id, p.name FROM assistant_projects x JOIN projects p ON p.id = x.project_id
         WHERE x.assistant_id = $1 AND p.workspace_id = $2 AND p.archived_at IS NULL",
    )
    .bind(id)
    .bind(workspace)
    .fetch_all(&app.pool)
    .await?;
    let viewer = Viewer {
        id,
        name,
        kind: Kind::App(workspace),
        computer: None,
        projects: Some(projects.iter().map(|(id, _)| *id).collect()),
        admin: false,
    };
    Ok(Pass {
        viewer,
        projects,
        read_only,
    })
}

/// The parameters with the projects of a list as ids: the ones asked for, or all there are.
fn narrowed(
    query: Vec<(String, String)>,
    name: &str,
    projects: &[(Uuid, String)],
) -> R<Vec<(String, String)>> {
    let (asked, mut rest): (Vec<_>, Vec<_>) = query.into_iter().partition(|(key, _)| key == name);
    let mut ids = asked
        .iter()
        .map(|(_, value)| {
            let value = value.trim();
            projects
                .iter()
                .find(|(id, project)| {
                    id.to_string() == value.to_lowercase()
                        || project.to_lowercase() == value.to_lowercase()
                })
                .map(|(id, _)| *id)
                .ok_or(E::NotFound(OUTSIDE))
        })
        .collect::<R<Vec<Uuid>>>()?;
    if ids.is_empty() {
        ids = projects.iter().map(|(id, _)| *id).collect();
    }
    // Without a project a filter would mean "any": this one is nobody's.
    if ids.is_empty() {
        ids.push(Uuid::nil());
    }
    rest.extend(ids.iter().map(|id| (name.to_owned(), id.to_string())));
    Ok(rest)
}

/// Nothing is taken out of its projects, and what is new goes to one of them.
fn settle(fields: &mut Map<String, Value>, new: bool, reach: &[Uuid]) -> R<()> {
    if fields.get("projectId").is_some_and(Value::is_null) {
        return Err(E::Bad(
            "Name a project: an assistant works only in the projects chosen for it.",
        ));
    }
    if !new || fields.contains_key("projectId") {
        return Ok(());
    }
    // A conversation is in the project of its deal, a post in the one of its channel.
    let placed = fields.get("dealId").is_some_and(|deal| !deal.is_null())
        || fields
            .get("channelIds")
            .and_then(Value::as_array)
            .is_some_and(|channels| !channels.is_empty());
    match reach {
        _ if placed => Ok(()),
        [only] => {
            fields.insert("projectId".into(), json!(only));
            Ok(())
        }
        _ => Err(E::Bad(
            "Name a project: an assistant works only in the projects chosen for it.",
        )),
    }
}

/// What a request names: ids, and numbers of issues.
#[derive(Default)]
struct Named {
    ids: BTreeSet<Uuid>,
    issues: BTreeSet<String>,
}

impl Named {
    fn add(&mut self, value: &str) {
        let value = value.trim();
        if let Ok(id) = Uuid::parse_str(value) {
            self.ids.insert(id);
        } else if issues::parse_identifier(value).is_some() {
            self.issues.insert(value.to_owned());
        }
    }

    fn read(&mut self, value: &Value) {
        match value {
            Value::String(value) => self.add(value),
            Value::Array(values) => values.iter().for_each(|value| self.read(value)),
            Value::Object(fields) => fields.values().for_each(|value| self.read(value)),
            _ => {}
        }
    }
}

/// Everything of a project among `$1`, and whether the project is one of `$2`.
const PLACES: &str = "
    SELECT id, id = ANY($2) AS ok FROM projects WHERE id = ANY($1)
    UNION ALL SELECT id, COALESCE(project_id = ANY($2), false) FROM issues WHERE id = ANY($1)
    UNION ALL SELECT m.id, COALESCE(i.project_id = ANY($2), false) FROM comments m JOIN issues i ON i.id = m.issue_id
        WHERE m.id = ANY($1)
    UNION ALL SELECT a.id, COALESCE(i.project_id = ANY($2), false) FROM attachments a JOIN issues i ON i.id = a.issue_id
        WHERE a.id = ANY($1)
    UNION ALL SELECT a.id, COALESCE(c.project_id = ANY($2), false) FROM attachments a JOIN messages m ON m.id = a.message_id
        JOIN conversations c ON c.id = m.conversation_id WHERE a.id = ANY($1)
    UNION ALL SELECT k.id, EXISTS (SELECT 1 FROM project_contacts pc WHERE pc.contact_id = k.id AND pc.project_id = ANY($2))
        FROM contacts k WHERE k.id = ANY($1)
    UNION ALL SELECT id, COALESCE(project_id = ANY($2), false) FROM conversations WHERE id = ANY($1)
    UNION ALL SELECT m.id, COALESCE(c.project_id = ANY($2), false) FROM messages m
        JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ANY($1)
    UNION ALL SELECT id, COALESCE(project_id = ANY($2), false) FROM telegram_channels WHERE id = ANY($1)";

/// `owned`: what the address names, which has to be found within the projects. The rest may also be something no project
/// has, such as a status, but nothing of another project.
async fn within(
    pool: &PgPool,
    workspace: Uuid,
    reach: &[Uuid],
    owned: &[String],
    named: Named,
) -> R<()> {
    let mut ids = named.ids;
    for issue in &named.issues {
        // A number of no issue is a word like another, or an error of the handler.
        ids.extend(issues::find_id(pool, workspace, issue).await?);
    }
    let mut must = BTreeSet::new();
    for value in owned {
        must.insert(
            issues::find_id(pool, workspace, value)
                .await?
                .or_else(|| Uuid::parse_str(value).ok())
                .ok_or(E::NotFound(OUTSIDE))?,
        );
    }
    ids.extend(&must);
    if ids.is_empty() {
        return Ok(());
    }
    let places: Vec<(Uuid, bool)> = sqlx::query_as(PLACES)
        .bind(ids.into_iter().collect::<Vec<_>>())
        .bind(reach)
        .fetch_all(pool)
        .await?;
    let found = must
        .iter()
        .all(|id| places.iter().any(|(place, _)| place == id));
    if !found || places.iter().any(|(_, ok)| !ok) {
        return Err(E::NotFound(OUTSIDE));
    }
    Ok(())
}

fn with_query(uri: &Uri, query: &[(String, String)]) -> R<Uri> {
    if query.is_empty() {
        return Ok(uri.clone());
    }
    let query = reqwest::Url::parse_with_params("http://localhost", query)
        .ok()
        .and_then(|url| url.query().map(str::to_owned))
        .ok_or(E::Internal)?;
    let mut parts = uri.clone().into_parts();
    parts.path_and_query = Some(
        format!("{}?{query}", uri.path())
            .parse()
            .map_err(|_| E::Bad("Invalid request parameters."))?,
    );
    Uri::from_parts(parts).map_err(|_| E::Internal)
}

/// Whose an article or a video is: ideas and reviews wait for its author, and an assistant makes them for whoever has
/// invited it.
pub(crate) async fn author(conn: &mut PgConnection, viewer: &Viewer) -> R<Uuid> {
    if !viewer.assistant() {
        return Ok(viewer.id);
    }
    Ok(
        sqlx::query_scalar("SELECT invited_by FROM assistants WHERE user_id = $1")
            .bind(viewer.id)
            .fetch_one(conn)
            .await?,
    )
}

/* ---------- Inviting ---------- */

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Assistant {
    id: Uuid,
    name: String,
    projects: Vec<Uuid>,
    /// Where a connector lives, '' for a program on a computer; null: it has an app of its own.
    connector: Option<String>,
    read_only: bool,
    /// Whether it can work now: its app has used a code or the connector is signed in, and whoever let it in still owns the
    /// workspace.
    connected: bool,
    /// Until when the last code can be used.
    code_expires_at: Option<DateTime<Utc>>,
    last_used_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
}

const SELECT: &str = "SELECT u.id, u.name, a.last_used_at, u.created_at, a.client_host AS connector, a.read_only,
        (a.key_hash IS NOT NULL OR EXISTS (SELECT 1 FROM oauth_grants g JOIN oauth_tokens t ON t.grant_id = g.id
            WHERE g.assistant_id = a.user_id AND t.expires_at > now())) AND EXISTS (SELECT 1 FROM members m
            WHERE m.user_id = a.invited_by AND m.workspace_id = u.workspace_id AND m.role = 'owner') AS connected,
        CASE WHEN a.code_expires_at > now() THEN a.code_expires_at END AS code_expires_at,
        COALESCE((SELECT array_agg(p.id ORDER BY lower(p.name)) FROM assistant_projects x JOIN projects p ON p.id = x.project_id
                  WHERE x.assistant_id = u.id AND p.archived_at IS NULL), '{}') AS projects
    FROM assistants a JOIN users u ON u.id = a.user_id WHERE u.workspace_id = $1";

async fn one(conn: &mut PgConnection, workspace: Uuid, id: Uuid) -> R<Assistant> {
    sqlx::query_as(&format!("{SELECT} AND u.id = $2"))
        .bind(workspace)
        .bind(id)
        .fetch_optional(conn)
        .await?
        .ok_or(E::NotFound(MISSING))
}

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let assistants: Vec<Assistant> =
        sqlx::query_as(&format!("{SELECT} ORDER BY u.created_at, u.id"))
            .bind(ws.id)
            .fetch_all(&app.pool)
            .await?;
    let connector = app.site.as_deref().map(oauth::address);
    Ok(Json(
        json!({"assistants": assistants, "connector": connector}),
    ))
}

pub(crate) async fn set_projects(
    conn: &mut PgConnection,
    workspace: Uuid,
    id: Uuid,
    projects: &[Uuid],
) -> R<()> {
    let projects: BTreeSet<Uuid> = projects.iter().copied().collect();
    if projects.is_empty() {
        return Err(E::Bad("Choose at least one project for the assistant."));
    }
    sqlx::query("DELETE FROM assistant_projects WHERE assistant_id = $1")
        .bind(id)
        .execute(&mut *conn)
        .await?;
    let set = sqlx::query(
        "INSERT INTO assistant_projects (assistant_id, project_id)
         SELECT $1, id FROM projects WHERE id = ANY($2) AND workspace_id = $3 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(projects.iter().copied().collect::<Vec<_>>())
    .bind(workspace)
    .execute(conn)
    .await?;
    if set.rows_affected() != projects.len() as u64 {
        return Err(E::Bad("Project not found in this workspace."));
    }
    Ok(())
}

/// Twelve characters nobody takes for others: a person may have to read them out.
fn new_code() -> String {
    const LETTERS: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::rng();
    let letters: Vec<char> = (0..12)
        .map(|_| char::from(LETTERS[rng.random_range(0..LETTERS.len())]))
        .collect();
    let groups: Vec<String> = letters.chunks(4).map(|c| c.iter().collect()).collect();
    groups.join("-")
}

/// A code as it may be typed: in any case, with any spaces and hyphens.
fn code_hash(code: &str) -> String {
    let code: String = code
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect::<String>()
        .to_ascii_uppercase();
    auth::sha256_hex(&code)
}

/// The key given before works until the new code is used.
async fn give_code(conn: &mut PgConnection, id: Uuid, owner: Uuid) -> R<String> {
    let code = new_code();
    sqlx::query(
        "INSERT INTO assistants (user_id, invited_by, code_hash, code_expires_at)
         VALUES ($1, $2, $3, now() + interval '1 hour')
         ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, code_expires_at = EXCLUDED.code_expires_at",
    )
    .bind(id)
    .bind(owner)
    .bind(code_hash(&code))
    .execute(conn)
    .await?;
    Ok(code)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    name: String,
    project_ids: Vec<Uuid>,
    #[serde(default)]
    read_only: bool,
}

/// The user of a new assistant.
pub(crate) async fn insert(conn: &mut PgConnection, workspace: Uuid, name: &str) -> R<Uuid> {
    sqlx::query_scalar(
        "INSERT INTO users (kind, name, workspace_id) SELECT 'assistant', $1, $2
         WHERE (SELECT count(*) FROM assistants a JOIN users u ON u.id = a.user_id WHERE u.workspace_id = $2) < $3
         RETURNING id",
    )
    .bind(name)
    .bind(workspace)
    .bind(MAX_ASSISTANTS)
    .fetch_optional(conn)
    .await?
    .ok_or(E::Conflict(
        "A workspace can have up to 20 assistants. Disconnect one you no longer use.",
    ))
}

pub(crate) async fn rename(conn: &mut PgConnection, id: Uuid, name: &str) -> R<()> {
    sqlx::query("UPDATE users SET name = $2 WHERE id = $1")
        .bind(id)
        .bind(name)
        .execute(conn)
        .await?;
    Ok(())
}

async fn set_access(conn: &mut PgConnection, workspace: Uuid, id: Uuid, input: &Input) -> R<()> {
    sqlx::query("UPDATE assistants SET read_only = $2 WHERE user_id = $1")
        .bind(id)
        .bind(input.read_only)
        .execute(&mut *conn)
        .await?;
    set_projects(conn, workspace, id, &input.project_ids).await
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let name = text(&input.name, 80, NAME_ERROR)?;
    let mut tx = app.pool.begin().await?;
    let id = insert(&mut tx, ws.id, &name).await?;
    let code = give_code(&mut tx, id, viewer.id).await?;
    set_access(&mut tx, ws.id, id, &input).await?;
    let assistant = one(&mut tx, ws.id, id).await?;
    tx.commit().await?;
    Ok(Json(json!({"assistant": assistant, "code": code})))
}

pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let name = text(&input.name, 80, NAME_ERROR)?;
    let mut tx = app.pool.begin().await?;
    one(&mut tx, ws.id, id).await?;
    rename(&mut tx, id, &name).await?;
    set_access(&mut tx, ws.id, id, &input).await?;
    let assistant = one(&mut tx, ws.id, id).await?;
    tx.commit().await?;
    Ok(Json(json!({"assistant": assistant})))
}

/// For an assistant that has lost its key or moved to another computer.
pub async fn code(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    if one(&mut tx, ws.id, id).await?.connector.is_some() {
        return Err(E::Conflict(
            "It connects without an app: sign it in again from where it lives.",
        ));
    }
    let code = give_code(&mut tx, id, viewer.id).await?;
    // It works for whoever has invited it last: the one before may be an owner no more.
    sqlx::query("UPDATE assistants SET invited_by = $2 WHERE user_id = $1")
        .bind(id)
        .bind(viewer.id)
        .execute(&mut *tx)
        .await?;
    let assistant = one(&mut tx, ws.id, id).await?;
    tx.commit().await?;
    Ok(Json(json!({"assistant": assistant, "code": code})))
}

/// Its key stops working at once; what it has written stays.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    one(&mut tx, ws.id, id).await?;
    sqlx::query("DELETE FROM assistants WHERE user_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("UPDATE users SET disabled_at = now() WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The app trades the code, which comes as the bearer token, for a key. A code works once.
pub async fn exchange(State(app): State<App>, headers: HeaderMap) -> R<Json<Value>> {
    let key = auth::key_with(KEY_PREFIX);
    let mut tx = app.pool.begin().await?;
    let id: Uuid = sqlx::query_scalar(
        "UPDATE assistants SET key_hash = $2, code_hash = NULL, code_expires_at = NULL, connected_at = now(), last_used_at = now()
         WHERE code_hash = $1 AND code_expires_at > now() RETURNING user_id",
    )
    .bind(code_hash(bearer(&headers)?))
    .bind(auth::sha256_hex(&key))
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::Bad(
        "This code does not work: it was used already or is more than an hour old. Ask the owner for a new one.",
    ))?;
    let (name, workspace, slug): (String, String, String) = sqlx::query_as(
        "SELECT u.name, w.name, w.slug FROM users u JOIN workspaces w ON w.id = u.workspace_id WHERE u.id = $1",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(json!({
        "key": key,
        "assistant": {"name": name},
        "workspace": {"slug": slug, "name": workspace},
    })))
}

/// Signing out: the app forgets its key and the site shows it as not connected.
pub(crate) async fn sign_out(app: &App, key: &str) -> R<()> {
    sqlx::query("UPDATE assistants SET key_hash = NULL WHERE key_hash = $1")
        .bind(auth::sha256_hex(key))
        .execute(&app.pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_not_listed_is_closed() {
        let ws = "/api/v1/workspaces/{slug}";
        for (method, route) in [
            ("GET", "/api/v1/workspaces".to_owned()),
            ("POST", "/api/v1/mcp".to_owned()),
            ("GET", format!("{ws}/events")),
            ("POST", format!("{ws}/leases")),
            ("GET", format!("{ws}/comments")),
            ("POST", format!("{ws}/issues/batch")),
            ("DELETE", format!("{ws}/projects/{{project_id}}")),
            ("POST", format!("{ws}/services/run")),
            ("POST", format!("{ws}/assistants")),
            ("DELETE", format!("{ws}/contacts/{{contact_id}}")),
        ] {
            assert!(rule(method, &route).is_none(), "{method} {route}");
        }
        assert!(matches!(rule("GET", ws), Some(Ids)));
        assert!(matches!(rule("POST", &format!("{ws}/issues")), Some(New)));
        assert!(matches!(rule("GET", "/api/v1/me"), Some(Ids)));
    }

    #[test]
    fn a_list_never_means_any_project() {
        let (a, b) = (Uuid::new_v4(), Uuid::new_v4());
        let projects = [(a, "Game".to_owned()), (b, "Site".to_owned())];
        let pair = |key: &str, value: &str| (key.to_owned(), value.to_owned());
        let ids = |query, projects: &[(Uuid, String)]| {
            narrowed(query, "project", projects).map(|query| {
                query
                    .into_iter()
                    .filter(|(key, _)| key == "project")
                    .map(|(_, value)| value)
                    .collect::<Vec<_>>()
            })
        };
        assert_eq!(
            ids(vec![pair("q", "x")], &projects).ok(),
            Some(vec![a.to_string(), b.to_string()])
        );
        assert_eq!(
            ids(vec![pair("project", "site")], &projects).ok(),
            Some(vec![b.to_string()])
        );
        assert_eq!(ids(vec![], &[]).ok(), Some(vec![Uuid::nil().to_string()]));
        for other in ["none", "Other", &Uuid::new_v4().to_string()] {
            assert!(ids(vec![pair("project", other)], &projects).is_err());
        }
    }

    #[test]
    fn what_is_new_goes_to_a_project_of_the_assistant() {
        let (a, b) = (Uuid::new_v4(), Uuid::new_v4());
        let settled = |input: Value, new, reach: &[Uuid]| {
            let Value::Object(mut fields) = input else {
                unreachable!()
            };
            settle(&mut fields, new, reach).map(|()| fields.get("projectId").cloned())
        };
        assert_eq!(settled(json!({}), true, &[a]).ok(), Some(Some(json!(a))));
        assert!(settled(json!({}), true, &[a, b]).is_err());
        assert!(settled(json!({}), true, &[]).is_err());
        assert!(settled(json!({"channelIds": []}), true, &[a, b]).is_err());
        assert_eq!(
            settled(json!({"dealId": a}), true, &[a, b]).ok(),
            Some(None)
        );
        // Nor is anything taken out of them later.
        assert!(settled(json!({"projectId": null}), false, &[a]).is_err());
        assert_eq!(
            settled(json!({"title": "x"}), false, &[a, b]).ok(),
            Some(None)
        );
    }

    #[test]
    fn ids_are_found_at_any_depth() {
        let id = Uuid::new_v4();
        let mut named = Named::default();
        named.read(&json!({"a": [{"b": id}], "blockedByIds": ["DOM-12"], "text": "see DOM-13"}));
        assert_eq!(named.ids.into_iter().collect::<Vec<_>>(), [id]);
        assert_eq!(named.issues.into_iter().collect::<Vec<_>>(), ["DOM-12"]);
    }

    #[test]
    fn a_code_is_read_however_it_is_typed() {
        let code = new_code();
        assert_eq!(code.len(), 14);
        assert_ne!(new_code(), code);
        let typed = code.to_lowercase().replace('-', " ");
        assert_eq!(code_hash(&typed), code_hash(&code));
    }
}
