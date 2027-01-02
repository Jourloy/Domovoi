//! Domovoi API: a Linear-like issue tracker for people (`accounts`) and agents (API keys).
//! The contract is `docs/api.md` at the repository root.

// The list of the tools in `mcp.rs` is one `json!`.
#![recursion_limit = "256"]

pub mod accounts;
pub mod admin;
pub mod agents;
pub mod analyses;
mod appearance;
pub mod archive;
pub mod articles;
pub mod assistants;
pub mod attachments;
pub mod auth;
pub mod automation;
pub mod billing;
pub mod blogs;
pub mod bots;
pub mod branches;
pub mod builds;
pub mod comments;
pub mod computers;
pub mod connections;
pub mod connector;
mod connector_tools;
pub mod contacts;
pub mod conversations;
pub mod deal_forms;
pub mod deals;
pub mod evaluations;
pub mod events;
pub mod intake;
pub mod integrations;
pub mod issues;
pub mod knowledge;
pub mod labels;
pub mod leases;
pub mod live;
pub mod mcp;
pub mod measurements;
pub mod mentions;
pub mod models;
pub mod oauth;
mod outside;
pub mod pauses;
pub mod post_content;
pub mod posts;
pub mod projects;
pub mod pulse;
pub mod recurrences;
pub mod requests;
pub mod roles;
pub mod rules;
pub mod runs;
pub mod secrets;
pub mod services;
pub mod shipments;
pub mod stage_files;
pub mod stats;
pub mod statuses;
pub mod storage;
pub mod telegram;
pub mod telemetry;
pub mod test_builds;
pub mod updates;
pub mod utm;
pub mod videos;
mod waiting;
pub mod workspaces;
pub mod youtube;

use axum::{
    Extension, Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, FromRequest, FromRequestParts, Path, Request},
    http::{HeaderValue, StatusCode, request::Parts},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post, put},
};
use serde::{Deserialize, Deserializer, Serialize, de::DeserializeOwned};
use serde_json::json;
use sqlx::{FromRow, PgPool};
use std::{sync::Arc, time::Duration};
use tokio::sync::broadcast;
use tower_http::timeout::TimeoutLayer;
use uuid::Uuid;

#[derive(Clone)]
pub struct App {
    pub pool: PgPool,
    pub cfg: Arc<Cfg>,
    pub http: reqwest::Client,
    pub inspected: Arc<auth::InspectCache>,
    pub tries: Arc<accounts::Tries>,
    /// From `events::relay` to the open streams of changes.
    pub signals: broadcast::Sender<events::Signal>,
    /// What the computers people look at are doing now.
    pub live: Arc<live::Board>,
    /// Keeps the files of issues and videos. Without it everything else works.
    pub s3: Option<aws_sdk_s3::Client>,
    /// Encrypts service credentials.
    pub secrets: Option<Arc<secrets::Secrets>>,
    pub services: services::Services,
    pub hosts: Arc<stats::Hosts>,
    pub youtube: Option<Arc<youtube::Config>>,
    /// Writes to people in Telegram.
    pub telegram: Option<Arc<telegram::Bot>>,
    /// Takes payments for plans, only on the hosted site.
    pub payments: Option<Arc<billing::Payments>>,
    /// Something may have to go to a blog right now (`blogs.rs`).
    pub publishing: Arc<tokio::sync::Notify>,
    /// Only on a server of one's own.
    pub telemetry: Option<Arc<telemetry::Telemetry>>,
    /// Only on a server of one's own.
    pub updates: Option<Arc<updates::Updates>>,
    /// The address of the site, without a slash at the end: assistants in a browser connect to it (`oauth.rs`).
    pub site: Option<Arc<str>>,
    /// Hosts of blogs that may be next to the server, in its own network (`outside.rs`).
    pub trusted: Arc<[String]>,
}

pub struct Cfg {
    /// People run this server themselves: they sign in through `accounts`, and there are no limits. The rest is for the
    /// sign-in service of the hosted site and is unused then.
    pub self_hosted: bool,
    pub auth_url: String,
    pub auth_token: String,
    pub project_code: String,
}

impl App {
    pub fn new(pool: PgPool, cfg: Cfg) -> anyhow::Result<Self> {
        Ok(App {
            pool,
            cfg: Arc::new(cfg),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(15))
                .build()?,
            inspected: Arc::default(),
            tries: Arc::default(),
            signals: broadcast::channel(256).0,
            live: Arc::default(),
            s3: None,
            secrets: None,
            services: services::Services::new()?,
            hosts: Arc::default(),
            youtube: None,
            telegram: None,
            payments: None,
            publishing: Arc::default(),
            telemetry: None,
            updates: None,
            site: None,
            trusted: Arc::default(),
        })
    }

    /// The storage, for what cannot be done without it.
    pub fn storage(&self) -> R<&aws_sdk_s3::Client> {
        self.s3.as_ref().ok_or(E::Conflict(
            "File storage is not connected, so files cannot be uploaded.",
        ))
    }
}

pub async fn migrate(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    let migrator = sqlx::migrate!("./migrations");
    integrations::adopt(pool, &migrator).await?;
    migrator.run(pool).await
}

#[derive(Debug)]
pub enum E {
    Unauth,
    Forbidden,
    /// Messages are shown in the interface as is.
    NotFound(&'static str),
    Bad(&'static str),
    Conflict(&'static str),
    /// Something made by an agent or typed by a person does not fit, and what exactly.
    Unfit(&'static str, String),
    /// The plan of who pays for the workspace has no room for this.
    Limit(&'static str),
    TooLarge,
    /// The bug intake or the request form of a project took its hourly share.
    TooMany,
    Internal,
}
pub type R<T> = Result<T, E>;

impl E {
    pub(crate) fn parts(&self) -> (StatusCode, &'static str, &'static str) {
        match self {
            E::Unauth => (StatusCode::UNAUTHORIZED, "unauthorized", "Sign in first."),
            E::Forbidden => (StatusCode::FORBIDDEN, "forbidden", "You don't have access."),
            E::NotFound(message) => (StatusCode::NOT_FOUND, "not_found", message),
            E::Bad(message) => (StatusCode::BAD_REQUEST, "bad_request", message),
            E::Conflict(message) => (StatusCode::CONFLICT, "conflict", message),
            E::Unfit(message, _) => (StatusCode::UNPROCESSABLE_ENTITY, "unfit", message),
            E::Limit(message) => (StatusCode::PAYMENT_REQUIRED, "plan_limit", message),
            E::TooLarge => (
                StatusCode::PAYLOAD_TOO_LARGE,
                "too_large",
                "The request is too large.",
            ),
            E::TooMany => (
                StatusCode::TOO_MANY_REQUESTS,
                "too_many_requests",
                "Too many requests. Try again later.",
            ),
            E::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal",
                "Could not complete the request.",
            ),
        }
    }

    pub fn message(&self) -> &'static str {
        self.parts().2
    }
}

impl From<sqlx::Error> for E {
    fn from(error: sqlx::Error) -> Self {
        if matches!(error, sqlx::Error::RowNotFound) {
            return E::NotFound("Not found.");
        }
        tracing::error!(%error, "database");
        E::Internal
    }
}

impl IntoResponse for E {
    fn into_response(self) -> Response {
        let (status, code, message) = self.parts();
        let mut body = json!({"code": code, "message": message});
        if let E::Unfit(_, details) = self {
            body["details"] = details.into();
        }
        (status, Json(body)).into_response()
    }
}

/// A unique violation becomes 409 with the given message; anything else stays a server error.
pub fn unique(error: sqlx::Error, message: &'static str) -> E {
    match error.as_database_error() {
        Some(db) if db.is_unique_violation() => E::Conflict(message),
        _ => error.into(),
    }
}

/// Trimmed text of 1..=max characters.
pub fn text(value: &str, max: usize, error: &'static str) -> R<String> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > max {
        return Err(E::Bad(error));
    }
    Ok(value.to_owned())
}

/// For `Option<Option<T>>` fields: absent stays `None`, `null` becomes `Some(None)`.
pub fn present<'de, T: Deserialize<'de>, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct User {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
}

/// `Json` whose rejection answers in the API error format.
pub struct J<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned> FromRequest<S> for J<T> {
    type Rejection = E;
    async fn from_request(request: Request, state: &S) -> R<Self> {
        match Json::<T>::from_request(request, state).await {
            Ok(Json(value)) => Ok(J(value)),
            Err(rejection) if rejection.status() == StatusCode::PAYLOAD_TOO_LARGE => {
                Err(E::TooLarge)
            }
            Err(_) => Err(E::Bad("Invalid request data.")),
        }
    }
}

/// `Path` whose rejection (a malformed id) is "not found".
pub struct P<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned + Send> FromRequestParts<S> for P<T> {
    type Rejection = E;
    async fn from_request_parts(parts: &mut Parts, state: &S) -> R<Self> {
        Path::<T>::from_request_parts(parts, state)
            .await
            .map(|Path(value)| P(value))
            .map_err(|_| E::NotFound("Not found."))
    }
}

/// Query string with repeated parameters (`?label=a&label=b`).
pub struct Q<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned> FromRequestParts<S> for Q<T> {
    type Rejection = E;
    async fn from_request_parts(parts: &mut Parts, state: &S) -> R<Self> {
        axum_extra::extract::Query::<T>::from_request_parts(parts, state)
            .await
            .map(|axum_extra::extract::Query(value)| Q(value))
            .map_err(|_| E::Bad("Invalid request parameters."))
    }
}

async fn private_headers(request: axum::http::Request<Body>, next: Next) -> Response {
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert("cache-control", HeaderValue::from_static("no-store"));
    headers.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    headers.insert("x-robots-tag", HeaderValue::from_static("noindex"));
    headers.insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    response
}

pub fn build_router(app: App) -> Router {
    use workspaces as w;
    use {
        agents as a, articles as ar, attachments as f, comments as c, contacts as k,
        conversations as cv, issues as i, labels as l, models as m, projects as p,
        stage_files as sf, stats as st, statuses as t, videos as v,
    };
    let ws = "/api/v1/workspaces/{slug}";
    let own = if app.cfg.self_hosted {
        Router::new()
            .route("/api/v1/auth/login", post(accounts::login))
            .route("/api/v1/auth/register", post(accounts::register))
            .route("/api/v1/auth/refresh", post(accounts::refresh))
            .route("/api/v1/auth/logout", post(accounts::logout))
            .route("/api/v1/me/password", put(accounts::password_put))
            .route(
                "/api/v1/admin/telemetry",
                get(telemetry::get).put(telemetry::put),
            )
            .route(
                "/api/v1/admin/update",
                get(updates::get).post(updates::post),
            )
    } else {
        Router::new()
            .route(
                "/api/v1/telemetry",
                post(telemetry::take).layer(DefaultBodyLimit::max(64 * 1024)),
            )
            .route("/api/v1/admin/servers", get(telemetry::servers))
    };
    let api = Router::new()
        .merge(own)
        .route("/healthz", get(|| async { "ok" }))
        .route("/api/v1/me", get(w::me).patch(w::me_patch))
        .route("/api/v1/me/appearance", put(appearance::save))
        .route("/api/v1/me/key", delete(connections::key_revoke))
        .route(
            "/api/v1/me/telegram",
            get(telegram::get)
                .post(telegram::connect)
                .patch(telegram::patch)
                .delete(telegram::remove),
        )
        .route(
            "/api/v1/me/billing",
            get(billing::get)
                .post(billing::checkout)
                .delete(billing::cancel),
        )
        .route("/api/v1/connections/exchange", post(connections::exchange))
        .route("/api/v1/connections/assistant", post(assistants::exchange))
        .route(
            "/api/v1/connections/oauth",
            get(oauth::ask).post(oauth::allow),
        )
        .route("/api/v1/workspaces", post(w::create))
        .route(ws, get(w::bootstrap).patch(w::patch))
        .route(
            &format!("{ws}/members/{{user_id}}"),
            patch(w::member_patch).delete(w::member_delete),
        )
        .route(
            &format!("{ws}/invites"),
            get(w::invites).post(w::invite_create),
        )
        .route(&format!("{ws}/invites/{{id}}"), delete(w::invite_delete))
        .route("/api/v1/invites/{token}", get(w::invite_get))
        .route("/api/v1/invites/{token}/accept", post(w::invite_accept))
        .route(&format!("{ws}/statuses"), post(t::status_create))
        .route(
            &format!("{ws}/statuses/{{status_id}}"),
            patch(t::status_patch).delete(t::status_delete),
        )
        .route(&format!("{ws}/labels"), post(l::create))
        .route(
            &format!("{ws}/labels/{{label_id}}"),
            patch(l::patch).delete(l::remove),
        )
        .route(
            &format!("{ws}/analyses"),
            get(analyses::list).post(analyses::create),
        )
        .route(&format!("{ws}/analyses/queue"), get(analyses::queue))
        .route(&format!("{ws}/analyses/missing"), post(analyses::missing))
        .route(
            &format!("{ws}/analyses/{{id}}"),
            get(analyses::get).delete(analyses::remove),
        )
        .route(&format!("{ws}/analyses/{{id}}/agent"), put(analyses::agent))
        .route(
            &format!("{ws}/analyses/{{id}}/claim"),
            post(analyses::claim),
        )
        .route(
            &format!("{ws}/analyses/{{id}}/result"),
            post(analyses::finish),
        )
        .route(&format!("{ws}/builds"), get(builds::list))
        .route(
            &format!("{ws}/builds/{{identifier}}"),
            get(builds::get).post(builds::advance),
        )
        .route(
            &format!("{ws}/builds/{{identifier}}/agents"),
            put(builds::agents),
        )
        .route(
            &format!("{ws}/builds/{{identifier}}/seen"),
            put(builds::seen),
        )
        .route(&format!("{ws}/waiting"), get(waiting::projects))
        .route(&format!("{ws}/stopped"), get(waiting::stopped))
        .route(&format!("{ws}/stopped/retry"), post(waiting::retry))
        .route(&format!("{ws}/projects"), get(p::list).post(p::create))
        .route(
            &format!("{ws}/projects/{{project_id}}"),
            get(p::get).patch(p::patch).delete(p::remove),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/archive"),
            put(archive::project),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/pin"),
            put(p::pin).delete(p::unpin),
        )
        .route(&format!("{ws}/archive"), get(archive::list))
        .route(&format!("{ws}/archive/terms"), put(archive::terms))
        .route(
            &format!("{ws}/archive/{{kind}}/{{id}}"),
            delete(archive::restore),
        )
        .route("/api/v1/orders", post(integrations::submit))
        .route(
            &format!("{ws}/projects/{{project_id}}/integration"),
            get(integrations::get)
                .post(integrations::connect)
                .delete(integrations::disconnect),
        )
        .route(&format!("{ws}/orders"), get(integrations::queue))
        .route(
            &format!("{ws}/orders/{{job}}/claim"),
            post(integrations::claim),
        )
        .route(
            &format!("{ws}/orders/{{job}}/finish"),
            post(integrations::finish),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/intake"),
            get(intake::get)
                .post(intake::issue)
                .patch(intake::patch)
                .delete(intake::remove),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/assessments"),
            get(evaluations::assessments),
        )
        .route(&format!("{ws}/projects/{{project_id}}/stats"), get(st::get))
        .route(
            &format!("{ws}/projects/{{project_id}}/stats/{{platform}}"),
            put(st::put).delete(st::remove),
        )
        .route(&format!("{ws}/measurements"), get(measurements::list))
        .route(
            &format!("{ws}/projects/{{project_id}}/measurements"),
            get(measurements::get),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/measurements/baseline"),
            put(measurements::baseline),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/measurements/{{measurement_id}}"),
            delete(measurements::remove),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/measurement"),
            get(measurements::of_issue).post(measurements::submit),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/measurement/culprits"),
            post(measurements::culprits),
        )
        .route(
            &format!("{ws}/recurrences"),
            get(recurrences::list).post(recurrences::create),
        )
        .route(
            &format!("{ws}/recurrences/{{id}}"),
            put(recurrences::put).delete(recurrences::remove),
        )
        .route(&format!("{ws}/issues"), get(i::list).post(i::create))
        .route(&format!("{ws}/issues/batch"), post(i::batch))
        .route(&format!("{ws}/issues/seen"), put(waiting::seen_many))
        .route(
            &format!("{ws}/issues/{{identifier}}/evaluation"),
            post(evaluations::submit),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}"),
            get(i::get).patch(i::patch).delete(i::remove),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/labels"),
            post(i::label_add),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/labels/{{label_id}}"),
            delete(i::label_remove),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/question"),
            delete(i::question_remove),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/seen"),
            put(waiting::seen),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/activity"),
            get(i::activity),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/comments"),
            get(c::list).post(c::create),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/runs"),
            get(runs::of_issue),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/attachments"),
            get(f::list).post(f::create),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/attachments/{{attachment_id}}/complete"),
            post(f::complete),
        )
        .route(&format!("{ws}/attachments"), post(f::draft_create))
        .route(
            &format!("{ws}/attachments/{{attachment_id}}/complete"),
            post(f::draft_complete),
        )
        .route(&format!("{ws}/comments"), get(c::feed))
        .route(
            &format!("{ws}/comments/{{comment_id}}"),
            patch(c::patch).delete(c::remove),
        )
        .route(&format!("{ws}/contacts"), get(k::list).post(k::create))
        .route(
            &format!("{ws}/projects/{{project_id}}/contacts/{{contact_id}}"),
            delete(k::unlink),
        )
        .route(
            &format!("{ws}/contacts/{{contact_id}}"),
            get(k::get).patch(k::patch).delete(k::remove),
        )
        .route(
            &format!("{ws}/conversations"),
            get(cv::list).post(cv::create),
        )
        .route(
            &format!("{ws}/conversations/{{conversation_id}}"),
            get(cv::get).patch(cv::patch).delete(cv::remove),
        )
        .route(
            &format!("{ws}/conversations/{{conversation_id}}/messages"),
            post(cv::message_create),
        )
        .route(
            &format!("{ws}/messages/{{message_id}}"),
            patch(cv::message_patch).delete(cv::message_remove),
        )
        .route(&format!("{ws}/services"), get(services::list))
        .route(
            &format!("{ws}/services/{{service}}"),
            put(services::save).delete(services::remove),
        )
        .route(
            &format!("{ws}/services/{{service}}/check"),
            post(services::check),
        )
        .route(
            &format!("{ws}/services/{{service}}/balance"),
            get(services::balance),
        )
        .route(&format!("{ws}/services/run"), post(services::run))
        .route(
            &format!("{ws}/services/{{service}}/start"),
            post(services::start),
        )
        .route(
            &format!("{ws}/services/{{service}}/invite"),
            post(services::invite),
        )
        .route(
            "/api/v1/connections/{service}/preview",
            post(services::preview),
        )
        .route(
            "/api/v1/connections/{service}/start",
            post(services::guest_start),
        )
        .route(
            "/api/v1/connections/{service}/connect",
            post(services::guest_connect),
        )
        .route(
            &format!("{ws}/services/{{service}}/connect"),
            post(services::connect),
        )
        .route(&format!("{ws}/channels"), get(youtube::list))
        .route(&format!("{ws}/channels/start"), post(youtube::start))
        .route(&format!("{ws}/channels/connect"), post(youtube::connect))
        .route(
            &format!("{ws}/channels/{{id}}"),
            patch(youtube::edit).delete(youtube::disconnect),
        )
        .route(
            &format!("{ws}/channels/{{id}}/uploads"),
            get(youtube::uploads).patch(youtube::select_uploads),
        )
        .route(&format!("{ws}/channels/{{id}}/sync"), post(youtube::sync))
        .route(
            &format!("{ws}/projects/{{id}}/analytics"),
            get(youtube::analytics),
        )
        .route(&format!("{ws}/projects/{{id}}/utm"), put(utm::import))
        .route(&format!("{ws}/video-workflows"), get(v::workflows))
        .route(
            &format!("{ws}/video-workflows/{{project_id}}"),
            put(v::workflow_put),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/branches"),
            get(branches::get).put(branches::put),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/shipments"),
            get(shipments::list).post(shipments::create),
        )
        .route(&format!("{ws}/shipments/queue"), get(shipments::queue))
        .route(
            &format!("{ws}/shipments/targets/{{id}}"),
            put(shipments::progress),
        )
        .route(
            &format!("{ws}/shipments/{{id}}/stop"),
            post(shipments::stop),
        )
        .route(
            &format!("{ws}/shipments/{{id}}/retry"),
            post(shipments::retry),
        )
        .route(
            &format!("{ws}/shipments/{{id}}/targets/{{target_id}}/log"),
            get(shipments::log),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/test-builds"),
            get(test_builds::list)
                .put(test_builds::set)
                .post(test_builds::create),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/test-builds"),
            get(test_builds::of_issue),
        )
        .route(&format!("{ws}/test-builds/queue"), get(test_builds::queue))
        .route(
            &format!("{ws}/test-builds/{{id}}"),
            put(test_builds::progress),
        )
        .route(
            &format!("{ws}/test-builds/{{id}}/copy"),
            put(test_builds::receive),
        )
        .route(
            &format!("{ws}/test-builds/{{id}}/copies/{{computer_id}}"),
            put(test_builds::send),
        )
        .route(
            &format!("{ws}/test-builds/{{id}}/stop"),
            post(test_builds::stop),
        )
        .route(
            &format!("{ws}/test-builds/{{id}}/log"),
            get(test_builds::log),
        )
        .route(
            &format!("{ws}/video-workflows/{{project_id}}/files"),
            post(sf::create),
        )
        .route(
            &format!("{ws}/video-workflows/{{project_id}}/files/{{file_id}}/complete"),
            post(sf::complete),
        )
        .route(&format!("{ws}/videos"), get(v::list).post(v::create))
        .route(
            &format!("{ws}/videos/{{identifier}}"),
            get(v::get).patch(v::patch),
        )
        .route(
            &format!("{ws}/videos/{{identifier}}/submit"),
            post(v::submit),
        )
        .route(
            &format!("{ws}/videos/{{identifier}}/accept"),
            post(v::accept),
        )
        .route(
            &format!("{ws}/videos/{{identifier}}/return"),
            post(v::send_back),
        )
        .route(
            &format!("{ws}/videos/{{identifier}}/localize"),
            post(v::localize),
        )
        .route(
            &format!("{ws}/videos/{{identifier}}/versions"),
            post(v::version_create),
        )
        .route(
            &format!("{ws}/videos/{{identifier}}/versions/{{version_id}}/complete"),
            post(v::version_complete),
        )
        .route(
            &format!("{ws}/videos/{{identifier}}/posts/{{platform}}/published"),
            put(v::post_published).delete(v::post_unpublished),
        )
        .route(&format!("{ws}/deals"), get(deals::list).post(deals::create))
        .route(
            &format!("{ws}/deals/{{identifier}}"),
            get(deals::get).patch(deals::patch),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/deal-form"),
            get(deal_forms::get)
                .post(deal_forms::issue)
                .patch(deal_forms::patch)
                .delete(deal_forms::remove),
        )
        .route(&format!("{ws}/models"), get(m::list).post(m::create))
        .route(
            &format!("{ws}/models/{{identifier}}"),
            get(m::get).patch(m::patch),
        )
        .route(
            &format!("{ws}/models/{{identifier}}/versions"),
            post(m::version_create),
        )
        .route(&format!("{ws}/models/{{identifier}}/plan"), post(m::plan))
        .route(
            &format!("{ws}/models/{{identifier}}/assets"),
            post(m::assets),
        )
        .route(
            &format!("{ws}/models/{{identifier}}/parts/{{number}}"),
            put(m::part_put),
        )
        .route(
            &format!("{ws}/models/{{identifier}}/variant"),
            post(m::variant),
        )
        .route(&format!("{ws}/models/{{identifier}}/undo"), post(m::undo))
        .route(&format!("{ws}/models/{{identifier}}/turn"), post(m::turn))
        .route(
            &format!("{ws}/models/{{identifier}}/submit"),
            post(m::submit),
        )
        .route(
            &format!("{ws}/models/{{identifier}}/accept"),
            post(m::accept),
        )
        .route(
            &format!("{ws}/models/{{identifier}}/return"),
            post(m::send_back),
        )
        .route(&format!("{ws}/articles"), get(ar::list).post(ar::create))
        .route(
            &format!("{ws}/articles/{{identifier}}"),
            get(ar::get).patch(ar::patch),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/research"),
            post(ar::research),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/facts"),
            patch(ar::verdicts),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/versions"),
            post(ar::version_create),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/cover"),
            put(ar::cover),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/credits"),
            post(ar::credit),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/submit"),
            post(ar::submit),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/accept"),
            post(ar::accept),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/return"),
            post(ar::send_back),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/undo"),
            post(ar::undo),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/publish"),
            post(ar::publish).delete(ar::unpublish),
        )
        .route(
            &format!("{ws}/articles/{{identifier}}/finish"),
            post(ar::finish),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/knowledge"),
            get(knowledge::list).post(knowledge::create),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/knowledge/files"),
            post(knowledge::upload),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/knowledge/{{id}}"),
            patch(knowledge::patch).delete(knowledge::remove),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/knowledge/files/{{id}}/complete"),
            post(knowledge::complete),
        )
        .route(
            &format!("{ws}/projects/{{project_id}}/blog"),
            get(blogs::get)
                .post(blogs::connect)
                .put(blogs::put)
                .delete(blogs::remove),
        )
        .route(&format!("{ws}/telegram"), get(bots::get))
        .route(&format!("{ws}/telegram/bots"), post(bots::bot_create))
        .route(
            &format!("{ws}/telegram/bots/{{id}}"),
            delete(bots::bot_delete),
        )
        .route(
            &format!("{ws}/telegram/bots/{{id}}/check"),
            post(bots::bot_check),
        )
        .route(
            &format!("{ws}/telegram/channels"),
            post(bots::channel_create),
        )
        .route(
            &format!("{ws}/telegram/channels/{{id}}"),
            patch(bots::channel_patch).delete(bots::channel_delete),
        )
        .route(
            &format!("{ws}/telegram/channels/{{id}}/members"),
            get(bots::members),
        )
        .route(
            &format!("{ws}/telegram/channels/{{id}}/check"),
            post(bots::channel_check),
        )
        .route(
            &format!("{ws}/telegram/projects/{{id}}"),
            put(bots::autopublish),
        )
        .route(&format!("{ws}/posts"), get(posts::list).post(posts::post))
        .route(
            &format!("{ws}/issues/{{identifier}}/post"),
            get(posts::get).put(posts::put).delete(posts::remove),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/post/repeat"),
            post(posts::copy),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/post/comments"),
            get(posts::comment_list),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/post/{{action}}"),
            post(posts::action),
        )
        .route(&format!("{ws}/events"), get(events::stream))
        .route(&format!("{ws}/agents"), get(a::list).post(a::create))
        .route(
            &format!("{ws}/agents/{{user_id}}"),
            patch(a::patch).delete(a::remove),
        )
        .route(
            &format!("{ws}/agents/{{user_id}}/keys"),
            post(a::key_create),
        )
        .route(
            &format!("{ws}/agents/{{user_id}}/keys/{{key_id}}"),
            delete(a::key_delete),
        )
        .route(
            &format!("{ws}/automation"),
            get(automation::get).put(automation::put),
        )
        .route(&format!("{ws}/automation/paused"), put(automation::pause))
        .route(
            &format!("{ws}/automation/path"),
            put(automation::reset_path),
        )
        .route(&format!("{ws}/automation/pauses"), post(pauses::create))
        .route(
            &format!("{ws}/automation/pauses/{{id}}"),
            delete(pauses::remove),
        )
        .route(&format!("{ws}/roles"), get(roles::list).post(roles::create))
        .route(
            &format!("{ws}/roles/{{id}}"),
            put(roles::put).delete(roles::remove),
        )
        .route(
            &format!("{ws}/roles/{{id}}/accept"),
            post(m::accept_waiting),
        )
        .route(&format!("{ws}/role-files"), post(sf::create_for_role))
        .route(
            &format!("{ws}/issues/{{identifier}}/requests"),
            post(requests::create),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/requests/{{id}}"),
            post(requests::decide),
        )
        .route(
            &format!("{ws}/issues/{{identifier}}/request/return"),
            post(requests::send_back),
        )
        .route(
            &format!("{ws}/role-files/{{id}}/complete"),
            post(sf::complete_for_role),
        )
        .route(&format!("{ws}/rules"), get(rules::get).put(rules::put))
        .route(&format!("{ws}/rules/text"), get(rules::text))
        .route(
            &format!("{ws}/projects/{{project_id}}/rules"),
            put(rules::put_project),
        )
        .route(&format!("{ws}/computer"), put(automation::report))
        .route(
            &format!("{ws}/computer/live"),
            get(live::get).put(live::put),
        )
        .route(&format!("{ws}/computer/commands"), post(live::command))
        .route(
            &format!("{ws}/computer/pulse"),
            get(pulse::get).put(pulse::put),
        )
        .route(&format!("{ws}/runs"), get(runs::list).post(runs::record))
        .route(&format!("{ws}/runs/days"), get(runs::days))
        .route(&format!("{ws}/runs/issues"), get(runs::worked))
        .route(&format!("{ws}/computers"), post(computers::register))
        .route(
            &format!("{ws}/leases"),
            get(leases::list).post(leases::take).put(leases::keep),
        )
        .route(&format!("{ws}/leases/release"), post(leases::release))
        .route(&format!("{ws}/queue"), put(leases::reorder))
        .route(
            &format!("{ws}/computers/{{id}}"),
            patch(computers::patch).delete(computers::remove),
        )
        .route(&format!("{ws}/runs/stats"), get(runs::stats))
        .route(&format!("{ws}/runs/models"), get(runs::models))
        .route(&format!("{ws}/connections"), post(connections::create))
        .route(
            &format!("{ws}/assistants"),
            get(assistants::list).post(assistants::create),
        )
        .route(
            &format!("{ws}/assistants/{{id}}"),
            put(assistants::put).delete(assistants::remove),
        )
        .route(
            &format!("{ws}/assistants/{{id}}/code"),
            post(assistants::code),
        )
        .route("/api/v1/admin/overview", get(admin::overview))
        .route("/api/v1/admin/people", get(admin::people))
        .route("/api/v1/admin/workspaces", get(admin::workspaces))
        .route("/api/v1/admin/runs", get(admin::runs))
        .route("/api/v1/admin/people/{id}/runs", get(admin::person_runs))
        .route("/api/v1/mcp", post(mcp::handle))
        .merge(
            Router::new()
                .route("/api/v1/intake/{token}", post(intake::report))
                .route("/api/v1/requests/{token}", post(deal_forms::receive))
                .layer(DefaultBodyLimit::max(intake::MAX_BODY)),
        )
        .layer(middleware::from_fn_with_state(
            app.clone(),
            assistants::guard,
        ))
        .layer(middleware::from_fn(private_headers))
        .layer(DefaultBodyLimit::max(256 * 1024))
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(60),
        ))
        .with_state(app.clone());
    // A connector and the tools of MCP do their work through the routes above.
    let mcp = Extension(mcp::Api(api.clone()));
    connector::router(app, api.clone()).merge(api.layer(mcp))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_trimmed_and_bounded_by_characters() {
        assert_eq!(text("  Анна ", 4, "e").ok().as_deref(), Some("Анна"));
        assert!(text("   ", 4, "e").is_err());
        assert!(text("Анна!", 4, "e").is_err());
    }

    #[test]
    fn null_and_absent_differ() {
        #[derive(Deserialize)]
        struct Input {
            #[serde(default, deserialize_with = "present")]
            value: Option<Option<u8>>,
        }
        let read = |v| serde_json::from_value::<Input>(v).unwrap().value;
        assert_eq!(read(json!({})), None);
        assert_eq!(read(json!({"value": null})), Some(None));
        assert_eq!(read(json!({"value": 3})), Some(Some(3)));
    }
}
