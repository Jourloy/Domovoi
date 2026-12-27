//! Anonymous statistics of the servers people run themselves ("Statistics of your own server" in `docs/api.md`). Such a
//! server sends one report a day about the day before: numbers and names from fixed lists, nothing people typed. It is
//! on unless turned off at the installation or in the settings, where the whole report is shown.
//! domovoi.jourloy.com takes the reports and shows them to its admin.

use crate::{App, E, J, R, auth::Viewer};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{Days, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool, types::Json as Column};
use std::collections::BTreeMap;
use uuid::Uuid;

pub const COLLECTOR: &str = "https://domovoi.jourloy.com/api/v1/telemetry";

const AGENTS: [&str; 3] = ["claude", "codex", "antigravity"];
/// A model is sent by its name only if it starts like a known one: people can type any name.
const MODELS: [&str; 10] = [
    "claude", "opus", "sonnet", "haiku", "fable", "gpt", "codex", "gemini", "o3", "o4",
];
const OTHER: &str = "other";

/// The limits of what is taken from a stranger.
const RUN_ROWS: usize = 300;
const NEW_SERVERS_A_DAY: i64 = 500;
const MAX: i64 = 1_000_000_000_000_000;

pub struct Telemetry {
    /// Where the reports go. Another address only in tests.
    pub collector: String,
    /// What was chosen at the installation.
    pub on: bool,
    pub version: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    installation: Uuid,
    /// UTC.
    day: NaiveDate,
    version: String,
    #[serde(flatten)]
    totals: Totals,
    /// Computers with the tray app that were online lately, by system.
    computers: BTreeMap<String, i64>,
    /// Runs of the day.
    runs: Vec<Runs>,
    /// How many projects, videos and so on there are, to see which parts of Domovoi are used.
    features: BTreeMap<String, i64>,
}

#[derive(Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Totals {
    people: i64,
    workspaces: i64,
    agents: i64,
    issues: i64,
    issues_created: i64,
    issues_completed: i64,
    comments: i64,
    storage_bytes: i64,
}

#[derive(Serialize, Deserialize, FromRow)]
struct Runs {
    agent: String,
    model: String,
    kind: String,
    runs: i64,
    failed: i64,
    tokens: i64,
    minutes: i64,
}

fn known_model(name: &str) -> bool {
    name.len() <= 40
        && MODELS.iter().any(|start| name.starts_with(start))
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"-._".contains(&b))
}

fn yesterday() -> NaiveDate {
    Utc::now().date_naive() - Days::new(1)
}

async fn installation(pool: &PgPool) -> R<Uuid> {
    sqlx::query("INSERT INTO own_server DEFAULT VALUES ON CONFLICT DO NOTHING")
        .execute(pool)
        .await?;
    Ok(sqlx::query_scalar("SELECT installation FROM own_server")
        .fetch_one(pool)
        .await?)
}

/// What is sent about a day, all of it.
async fn report(pool: &PgPool, version: &str, day: NaiveDate) -> R<Report> {
    let installation = installation(pool).await?;
    const DAY: &str = "BETWEEN ($1::date::timestamp AT TIME ZONE 'UTC')
                       AND (($1::date + 1)::timestamp AT TIME ZONE 'UTC' - interval '1 microsecond')";
    let totals = sqlx::query_as(&format!(
        "SELECT (SELECT count(*) FROM users WHERE kind = 'human') AS people,
                (SELECT count(*) FROM workspaces) AS workspaces,
                (SELECT count(*) FROM users WHERE kind = 'app' AND disabled_at IS NULL) AS agents,
                (SELECT count(*) FROM issues) AS issues,
                (SELECT count(*) FROM issues WHERE created_at {DAY}) AS issues_created,
                (SELECT count(*) FROM issues WHERE completed_at {DAY}) AS issues_completed,
                (SELECT count(*) FROM comments WHERE created_at {DAY}) AS comments,
                ((SELECT COALESCE(sum(size), 0) FROM attachments)
                  + (SELECT COALESCE(sum(size), 0) FROM video_versions))::bigint AS storage_bytes"
    ))
    .bind(day)
    .fetch_one(pool)
    .await?;
    let computers: Vec<(String, i64)> = sqlx::query_as(
        "SELECT COALESCE(os, $1), count(*) FROM computers
         WHERE reported_at > now() - interval '2 days' GROUP BY 1",
    )
    .bind(OTHER)
    .fetch_all(pool)
    .await?;
    let found: Vec<Runs> = sqlx::query_as(&format!(
        "SELECT lower(u.name) AS agent, COALESCE(r.model, '') AS model, r.kind, count(*) AS runs,
                count(*) FILTER (WHERE NOT r.ok) AS failed, sum(r.tokens)::bigint AS tokens,
                (sum(extract(epoch FROM r.ended_at - r.started_at)) / 60)::bigint AS minutes
         FROM agent_runs r JOIN users u ON u.id = r.agent_id
         WHERE r.started_at {DAY} GROUP BY 1, 2, 3"
    ))
    .bind(day)
    .fetch_all(pool)
    .await?;
    // Names people gave to agents and models of their own come together under one word.
    let mut runs: BTreeMap<(String, String, String), Runs> = BTreeMap::new();
    for mut row in found {
        row.agent = AGENTS
            .iter()
            .find(|agent| row.agent.contains(*agent))
            .unwrap_or(&OTHER)
            .to_string();
        row.model = match row.model.to_lowercase() {
            name if name.is_empty() => "default".into(),
            name if known_model(&name) => name,
            _ => OTHER.into(),
        };
        let key = (row.agent.clone(), row.model.clone(), row.kind.clone());
        match runs.get_mut(&key) {
            Some(sum) => {
                sum.runs += row.runs;
                sum.failed += row.failed;
                sum.tokens += row.tokens;
                sum.minutes += row.minutes;
            }
            None => {
                runs.insert(key, row);
            }
        }
    }
    let features: Vec<(String, i64)> = sqlx::query_as(
        "SELECT 'projects', count(*) FROM projects
         UNION ALL SELECT 'videos', count(*) FROM videos
         UNION ALL SELECT 'models', count(*) FROM models
         UNION ALL SELECT 'articles', count(*) FROM articles
         UNION ALL SELECT 'blogs', count(*) FROM blogs WHERE address IS NOT NULL
         UNION ALL SELECT 'builds', count(*) FROM project_builds
         UNION ALL SELECT 'analyses', count(*) FROM idea_analyses
         UNION ALL SELECT 'recurrences', count(*) FROM recurrences
         UNION ALL SELECT 'measurements', count(*) FROM measurements
         UNION ALL SELECT 'telegramPosts', count(*) FROM telegram_posts
         UNION ALL SELECT 'youtubeChannels', count(*) FROM youtube_channels
         UNION ALL SELECT 'conversations', count(*) FROM conversations
         UNION ALL SELECT 'deals', count(*) FROM deals
         UNION ALL SELECT 'dealForms', count(*) FROM deal_forms
         UNION ALL SELECT 'bugIntakes', count(*) FROM bug_intakes",
    )
    .fetch_all(pool)
    .await?;
    Ok(Report {
        installation,
        day,
        version: version.into(),
        totals,
        computers: computers.into_iter().collect(),
        runs: runs.into_values().collect(),
        features: features.into_iter().collect(),
    })
}

/* ---------- On a server of one's own ---------- */

async fn enabled(pool: &PgPool, telemetry: &Telemetry) -> R<bool> {
    let chosen: Option<Option<bool>> = sqlx::query_scalar("SELECT telemetry FROM own_server")
        .fetch_optional(pool)
        .await?;
    Ok(chosen.flatten().unwrap_or(telemetry.on))
}

/// Once an hour: sends the report about yesterday if it has not gone yet. A day the server was off is left out.
pub async fn tend(app: &App) {
    let Some(telemetry) = &app.telemetry else {
        return;
    };
    // Nothing of it is important enough to be more than a line in the journal.
    if let Err(error) = send(app, telemetry).await {
        tracing::debug!(?error, "the report was not sent");
    }
}

async fn send(app: &App, telemetry: &Telemetry) -> R<()> {
    if !enabled(&app.pool, telemetry).await? {
        return Ok(());
    }
    let day = yesterday();
    let sent: Option<Option<NaiveDate>> = sqlx::query_scalar("SELECT sent FROM own_server")
        .fetch_optional(&app.pool)
        .await?;
    if sent.flatten().is_some_and(|sent| sent >= day) {
        return Ok(());
    }
    let report = report(&app.pool, &telemetry.version, day).await?;
    app.http
        .post(&telemetry.collector)
        .json(&report)
        .send()
        .await
        .and_then(|answer| answer.error_for_status())
        .map_err(|error| {
            tracing::debug!(%error, "sending the report");
            E::Internal
        })?;
    sqlx::query("UPDATE own_server SET sent = $1")
        .bind(day)
        .execute(&app.pool)
        .await?;
    Ok(())
}

/// `GET /admin/telemetry`: the switch and the very report that would go now.
pub async fn get(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.admin()?;
    let telemetry = app.telemetry.as_ref().ok_or(E::NotFound("Not found."))?;
    let report = report(&app.pool, &telemetry.version, yesterday()).await?;
    let sent: Option<NaiveDate> = sqlx::query_scalar("SELECT sent FROM own_server")
        .fetch_one(&app.pool)
        .await?;
    Ok(Json(json!({
        "enabled": enabled(&app.pool, telemetry).await?,
        "sent": sent,
        "report": report,
    })))
}

#[derive(Deserialize)]
pub struct Choice {
    enabled: bool,
}

pub async fn put(viewer: Viewer, State(app): State<App>, J(choice): J<Choice>) -> R<StatusCode> {
    viewer.admin()?;
    app.telemetry.as_ref().ok_or(E::NotFound("Not found."))?;
    installation(&app.pool).await?;
    sqlx::query("UPDATE own_server SET telemetry = $1")
        .bind(choice.enabled)
        .execute(&app.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- On domovoi.jourloy.com ---------- */

fn word(value: &str) -> bool {
    (1..=40).contains(&value.len())
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b))
}

/// Anybody can send anything here, so only what a server could have sent is kept.
fn sane(report: &Report) -> bool {
    let today = Utc::now().date_naive();
    let totals = &report.totals;
    let names = |map: &BTreeMap<String, i64>| {
        map.len() <= 40
            && map
                .iter()
                .all(|(name, n)| word(name) && (0..=MAX).contains(n))
    };
    report.day <= today
        && report.day >= today - Days::new(3)
        && word(&report.version)
        && names(&report.computers)
        && names(&report.features)
        && [
            totals.people,
            totals.workspaces,
            totals.agents,
            totals.issues,
            totals.issues_created,
            totals.issues_completed,
            totals.comments,
            totals.storage_bytes,
        ]
        .iter()
        .all(|n| (0..=MAX).contains(n))
        && report.runs.len() <= RUN_ROWS
        && report.runs.iter().all(|row| {
            (AGENTS.contains(&row.agent.as_str()) || row.agent == OTHER)
                && word(&row.model)
                && word(&row.kind)
                && [row.runs, row.failed, row.tokens, row.minutes]
                    .iter()
                    .all(|n| (0..=MAX).contains(n))
        })
}

/// `POST /telemetry`. The address it came from is not kept.
pub async fn take(State(app): State<App>, J(report): J<Report>) -> R<StatusCode> {
    if !sane(&report) {
        return Err(E::Bad("Invalid request data."));
    }
    let crowded: bool = sqlx::query_scalar(
        "SELECT NOT EXISTS (SELECT 1 FROM telemetry_reports WHERE installation = $1)
            AND (SELECT count(*) FROM (SELECT 1 FROM telemetry_reports GROUP BY installation
                 HAVING min(day) >= current_date - 1) new) >= $2",
    )
    .bind(report.installation)
    .bind(NEW_SERVERS_A_DAY)
    .fetch_one(&app.pool)
    .await?;
    if crowded {
        return Err(E::TooMany);
    }
    sqlx::query(
        "INSERT INTO telemetry_reports (installation, day, report) VALUES ($1, $2, $3)
         ON CONFLICT (installation, day) DO UPDATE SET report = EXCLUDED.report",
    )
    .bind(report.installation)
    .bind(report.day)
    .bind(Column(&report))
    .execute(&app.pool)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Server {
    installation: Uuid,
    version: String,
    first_day: NaiveDate,
    last_day: NaiveDate,
    people: i64,
    issues: i64,
    /// The rest is for the last 30 days.
    issues_created: i64,
    issues_completed: i64,
    runs: i64,
    tokens: i64,
}

#[derive(Serialize, FromRow)]
struct Model {
    agent: String,
    model: String,
    servers: i64,
    runs: i64,
    failed: i64,
    tokens: i64,
}

/// `GET /admin/servers`: the servers that reported in the last 30 days and the models they used.
pub async fn servers(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.admin()?;
    let servers: Vec<Server> = sqlx::query_as(
        "SELECT t.installation, l.report->>'version' AS version,
                (SELECT min(day) FROM telemetry_reports f WHERE f.installation = t.installation) AS first_day,
                max(t.day) AS last_day,
                (l.report->>'people')::bigint AS people, (l.report->>'issues')::bigint AS issues,
                sum((t.report->>'issuesCreated')::bigint)::bigint AS issues_created,
                sum((t.report->>'issuesCompleted')::bigint)::bigint AS issues_completed,
                COALESCE(sum(r.runs), 0)::bigint AS runs, COALESCE(sum(r.tokens), 0)::bigint AS tokens
         FROM telemetry_reports t
         JOIN LATERAL (SELECT report FROM telemetry_reports l WHERE l.installation = t.installation
                       ORDER BY day DESC LIMIT 1) l ON true
         LEFT JOIN LATERAL (SELECT sum((x->>'runs')::bigint) AS runs, sum((x->>'tokens')::bigint) AS tokens
                            FROM jsonb_array_elements(t.report->'runs') x) r ON true
         WHERE t.day > current_date - 31
         GROUP BY t.installation, l.report ORDER BY runs DESC, last_day DESC, t.installation LIMIT 200",
    )
    .fetch_all(&app.pool)
    .await?;
    let models: Vec<Model> = sqlx::query_as(
        "SELECT x->>'agent' AS agent, x->>'model' AS model, count(DISTINCT t.installation) AS servers,
                sum((x->>'runs')::bigint)::bigint AS runs, sum((x->>'failed')::bigint)::bigint AS failed,
                sum((x->>'tokens')::bigint)::bigint AS tokens
         FROM telemetry_reports t, jsonb_array_elements(t.report->'runs') x
         WHERE t.day > current_date - 31 GROUP BY 1, 2 ORDER BY runs DESC, 1, 2 LIMIT 100",
    )
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"servers": servers, "models": models})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_models_go_by_name() {
        for known in ["claude-opus-5-6", "opus", "gpt-5.2-codex", "gemini-3-pro"] {
            assert!(known_model(known), "{known}");
        }
        for own in ["acme-secret", "gpt for Bob", "claude/../x", "llama-acme"] {
            assert!(!known_model(own), "{own}");
        }
    }
}
