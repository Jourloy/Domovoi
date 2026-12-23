//! What the admin of the site sees: who is here and how much there is. Read-only, and without the content of
//! workspaces: titles, texts and files stay with their members.

use crate::{
    App, E, P, Q, R,
    auth::Viewer,
    automation::AWAY,
    runs::{self, By, SUMS, Scope, Since},
};
use axum::{Json, extract::State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use uuid::Uuid;

const PAGE: i64 = 50;

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Overview {
    people: i64,
    new_people: i64,
    workspaces: i64,
    new_workspaces: i64,
    issues: i64,
    new_issues: i64,
    agents: i64,
    online_computers: i64,
}

pub async fn overview(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.admin()?;
    let overview: Overview = sqlx::query_as(
        "SELECT p.total AS people, p.new AS new_people, w.total AS workspaces, w.new AS new_workspaces,
                i.total AS issues, i.new AS new_issues,
                (SELECT count(*) FROM users WHERE kind = 'app' AND disabled_at IS NULL) AS agents,
                (SELECT count(*) FROM computers WHERE reported_at > now() - $1::interval) AS online_computers
         FROM (SELECT count(*) AS total, count(*) FILTER (WHERE created_at > now() - interval '7 days') AS new
               FROM users WHERE kind = 'human') p,
              (SELECT count(*) AS total, count(*) FILTER (WHERE created_at > now() - interval '7 days') AS new
               FROM workspaces) w,
              (SELECT count(*) AS total, count(*) FILTER (WHERE created_at > now() - interval '7 days') AS new
               FROM issues) i",
    )
    .bind(AWAY)
    .fetch_one(&app.pool)
    .await?;
    Ok(Json(json!({"overview": overview})))
}

#[derive(Deserialize)]
pub struct Search {
    #[serde(default)]
    q: String,
    #[serde(default)]
    offset: i64,
}

impl Search {
    /// Lowercase, for `position`: what is typed is found as it is, `%` and `_` included.
    fn parts(&self) -> R<(String, i64)> {
        let q = self.q.trim().to_lowercase();
        if q.chars().count() > 200 || self.offset < 0 {
            return Err(E::Bad("Invalid request parameters."));
        }
        Ok((q, self.offset))
    }
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Person {
    id: Uuid,
    name: String,
    /// The email, on the hosted site the account in its sign-in service.
    account_id: String,
    created_at: DateTime<Utc>,
    /// `{name, slug, role}`, by name.
    workspaces: Value,
}

pub async fn people(
    viewer: Viewer,
    State(app): State<App>,
    Q(search): Q<Search>,
) -> R<Json<Value>> {
    viewer.admin()?;
    let (q, offset) = search.parts()?;
    const FOUND: &str = "FROM users u WHERE u.kind = 'human'
         AND (position($1 IN lower(u.name)) > 0 OR position($1 IN lower(u.account_id)) > 0)";
    let (total,): (i64,) = sqlx::query_as(&format!("SELECT count(*) {FOUND}"))
        .bind(&q)
        .fetch_one(&app.pool)
        .await?;
    let people: Vec<Person> = sqlx::query_as(&format!(
        "SELECT u.id, u.name, u.account_id, u.created_at,
                COALESCE((SELECT json_agg(json_build_object('name', w.name, 'slug', w.slug, 'role', m.role)
                                          ORDER BY lower(w.name), w.slug)
                          FROM members m JOIN workspaces w ON w.id = m.workspace_id
                          WHERE m.user_id = u.id), '[]') AS workspaces
         {FOUND} ORDER BY u.created_at DESC, u.id LIMIT {PAGE} OFFSET $2"
    ))
    .bind(&q)
    .bind(offset)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"people": people, "total": total})))
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Workspace {
    id: Uuid,
    name: String,
    slug: String,
    created_at: DateTime<Utc>,
    owners: Vec<String>,
    people: i64,
    agents: i64,
    issues: i64,
    /// When an issue was last created or changed.
    active_at: Option<DateTime<Utc>>,
}

pub async fn workspaces(
    viewer: Viewer,
    State(app): State<App>,
    Q(search): Q<Search>,
) -> R<Json<Value>> {
    viewer.admin()?;
    let (q, offset) = search.parts()?;
    const FOUND: &str = "FROM workspaces w
         WHERE position($1 IN lower(w.name)) > 0 OR position($1 IN w.slug) > 0";
    let (total,): (i64,) = sqlx::query_as(&format!("SELECT count(*) {FOUND}"))
        .bind(&q)
        .fetch_one(&app.pool)
        .await?;
    let workspaces: Vec<Workspace> = sqlx::query_as(&format!(
        "SELECT w.id, w.name, w.slug, w.created_at,
                ARRAY(SELECT u.name FROM members m JOIN users u ON u.id = m.user_id
                      WHERE m.workspace_id = w.id AND m.role = 'owner' ORDER BY m.joined_at, u.id) AS owners,
                (SELECT count(*) FROM members WHERE workspace_id = w.id) AS people,
                (SELECT count(*) FROM users WHERE workspace_id = w.id AND kind = 'app' AND disabled_at IS NULL) AS agents,
                (SELECT count(*) FROM issues WHERE workspace_id = w.id) AS issues,
                (SELECT max(updated_at) FROM issues WHERE workspace_id = w.id) AS active_at
         {FOUND} ORDER BY w.created_at DESC, w.id LIMIT {PAGE} OFFSET $2"
    ))
    .bind(&q)
    .bind(offset)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"workspaces": workspaces, "total": total})))
}

/// Whose agents ran in the period, and how much.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct PersonRuns {
    id: Uuid,
    name: String,
    account_id: String,
    runs: i64,
    tokens: i64,
    succeeded: i64,
    avg_ms: i64,
}

pub async fn runs(
    viewer: Viewer,
    State(app): State<App>,
    Q(Since { since }): Q<Since>,
) -> R<Json<Value>> {
    viewer.admin()?;
    let people: Vec<PersonRuns> = sqlx::query_as(&format!(
        "SELECT u.id, u.name, u.account_id, {SUMS} FROM agent_runs r JOIN users u ON u.id = r.person_id
         WHERE $1::timestamptz IS NULL OR r.started_at >= $1
         GROUP BY u.id ORDER BY tokens DESC, runs DESC, u.created_at"
    ))
    .bind(since)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"people": people})))
}

pub async fn person_runs(
    viewer: Viewer,
    State(app): State<App>,
    P(id): P<Uuid>,
    Q(Since { since }): Q<Since>,
) -> R<Json<Value>> {
    viewer.admin()?;
    let scope = Scope {
        column: "person_id",
        id,
        since,
    };
    let groups = [
        ("workspaces", By::Workspace),
        ("agents", By::Agent),
        ("kinds", By::Kind),
    ];
    let stats = runs::summary(&app.pool, &scope, &groups).await?;
    Ok(Json(json!({"stats": stats})))
}
