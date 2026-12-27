//! Runs of agent CLIs in the tray app, for the statistics of the site. The app sends each run once it has ended, and
//! its history from before this too: a run that comes again is skipped. A run counts as the person's who gave out
//! the agent's key. Owners see their workspace's runs, the admin of the site everybody's (`admin.rs`).
//! What a run left on its issue, its commits first, is shown there to everybody who sees the issue.

use crate::{
    App, E, J, P, Q, R, User,
    auth::{self, Role, Viewer, access, bearer},
    issues,
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

/// At most this many in one request: the app sends a long history in parts.
const BATCH: usize = 500;
/// Of one run, with the files of all its commits together; the app cuts longer lists and names (`desktop/src/commits.js`).
const COMMITS: usize = 50;
const FILES: usize = 200;
const TEXT: usize = 200;
/// What the app runs agents for.
const KINDS: &[&str] = &[
    "check",
    "work",
    "groom",
    "comment",
    "council",
    "summary",
    "video",
    "model",
    "article",
    "deal",
    "build",
    "evaluation",
    "analysis",
    "measure",
];

#[derive(Serialize, Deserialize)]
pub struct File {
    path: String,
    /// Lines; none for a file that is not a text.
    added: Option<i64>,
    deleted: Option<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    /// The name of the repository's folder.
    repo: String,
    sha: String,
    subject: String,
    /// Its page on GitHub, once it is pushed.
    url: Option<String>,
    /// All the files and lines of the commit: `files` may be cut.
    file_count: i64,
    added: i64,
    deleted: i64,
    files: Vec<File>,
}

impl Commit {
    fn valid(&self) -> bool {
        let short = |text: &str| !text.is_empty() && text.chars().count() <= TEXT;
        short(&self.repo)
            && (40..=64).contains(&self.sha.len())
            && self.sha.bytes().all(|b| b.is_ascii_hexdigit())
            && self.subject.chars().count() <= TEXT
            && self
                .url
                .as_ref()
                .is_none_or(|url| url.len() <= 300 && url.starts_with("https://github.com/"))
            && self.file_count >= self.files.len() as i64
            && self.added >= 0
            && self.deleted >= 0
            && self.files.iter().all(|file| {
                short(&file.path) && file.added.unwrap_or(0) >= 0 && file.deleted.unwrap_or(0) >= 0
            })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    /// DOM-12, or DOM-12#2 for a part of a 3D model.
    issue: String,
    kind: String,
    /// One of another workspace, or one removed since, leaves the run without a project.
    project: Option<Uuid>,
    started_at: DateTime<Utc>,
    ended_at: DateTime<Utc>,
    ok: bool,
    tokens: i64,
    /// What the CLI ran on; older apps do not tell it.
    model: Option<String>,
    /// None as well when the program chose it by itself.
    effort: Option<String>,
    /// The last comment of the agent on the issue; one of another issue, or one removed since, is passed over.
    comment_id: Option<Uuid>,
    /// None: the app does not know them.
    commits: Option<Vec<Commit>>,
}

#[derive(Deserialize)]
pub struct Runs {
    runs: Vec<Run>,
}

pub async fn record(
    viewer: Viewer,
    State(app): State<App>,
    headers: HeaderMap,
    P(slug): P<String>,
    J(input): J<Runs>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    if input.runs.len() > BATCH {
        return Err(E::Bad("One request can have up to 500 runs."));
    }
    let odd = |name: &Option<String>| {
        name.as_ref()
            .is_some_and(|n| n.is_empty() || n.chars().count() > 100)
    };
    let bad = |run: &Run| {
        run.issue.is_empty()
            || run.issue.chars().count() > 40
            || !KINDS.contains(&run.kind.as_str())
            || run.ended_at < run.started_at
            || run.tokens < 0
            || odd(&run.model)
            || odd(&run.effort)
            || run.commits.as_ref().is_some_and(|commits| {
                commits.len() > COMMITS
                    || commits.iter().map(|c| c.files.len()).sum::<usize>() > FILES
                    || !commits.iter().all(Commit::valid)
            })
    };
    if input.runs.iter().any(bad) {
        return Err(E::Bad("Invalid run."));
    }
    let (person,): (Option<Uuid>,) =
        sqlx::query_as("SELECT created_by FROM agent_keys WHERE key_hash = $1")
            .bind(auth::sha256_hex(bearer(&headers)?))
            .fetch_one(&app.pool)
            .await?;
    macro_rules! column {
        ($f:expr) => {
            input.runs.iter().map($f).collect::<Vec<_>>()
        };
    }
    sqlx::query(
        // An assessment is many runs, one a criterion, and its report is their outcome; that of a check is in the history.
        "WITH r AS (
             SELECT * FROM UNNEST($4::uuid[], $5::text[], $6::text[], $7::timestamptz[], $8::timestamptz[], $9::bool[],
                                  $10::bigint[], $11::text[], $12::text[], $13::uuid[], $14::jsonb[])
                 AS r(project, issue, kind, started_at, ended_at, ok, tokens, model, effort, comment, commits)
         ), saved AS (
             INSERT INTO agent_runs
                 (workspace_id, agent_id, person_id, project_id, issue, kind, started_at, ended_at, ok, tokens, model,
                  effort)
             SELECT $1, $2, $3, p.id, r.issue, r.kind, r.started_at, r.ended_at, r.ok, r.tokens, r.model, r.effort
             FROM r LEFT JOIN projects p ON p.id = r.project AND p.workspace_id = $1
             WHERE r.kind <> 'analysis' OR EXISTS (
                 SELECT 1 FROM idea_analyses WHERE workspace_id = $1 AND id::text = r.issue FOR KEY SHARE)
             ON CONFLICT (agent_id, issue, started_at) DO NOTHING
             RETURNING id, issue, started_at
         )
         INSERT INTO run_results (run_id, issue_id, comment_id, commits)
         SELECT saved.id, i.id, m.id, r.commits
         FROM saved
         JOIN r ON r.issue = saved.issue AND r.started_at = saved.started_at
         JOIN workspaces w ON w.id = $1
         JOIN issues i ON i.workspace_id = w.id AND i.number = substring(r.issue FROM '^[A-Z0-9]+-(\\d{1,9})(?:#|$)')::int
             AND w.key = split_part(r.issue, '-', 1)
         LEFT JOIN comments m ON m.id = r.comment AND m.issue_id = i.id
         WHERE r.kind NOT IN ('evaluation', 'check')
         ON CONFLICT (run_id) DO NOTHING",
    )
    .bind(ws.id)
    .bind(viewer.id)
    .bind(person)
    .bind(column!(|r| r.project))
    .bind(column!(|r| r.issue.clone()))
    .bind(column!(|r| r.kind.clone()))
    .bind(column!(|r| r.started_at))
    .bind(column!(|r| r.ended_at))
    .bind(column!(|r| r.ok))
    .bind(column!(|r| r.tokens))
    .bind(column!(|r| r.model.clone()))
    .bind(column!(|r| r.effort.clone()))
    .bind(column!(|r| r.comment_id))
    .bind(column!(|r| r.commits.as_ref().map(|c| json!(c))))
    .execute(&app.pool)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// A run as its issue shows it.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    id: Uuid,
    #[sqlx(json)]
    agent: User,
    kind: String,
    started_at: DateTime<Utc>,
    ended_at: DateTime<Utc>,
    ok: bool,
    tokens: i64,
    comment_id: Option<Uuid>,
    commits: Option<Value>,
}

pub async fn of_issue(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let runs: Vec<Outcome> = sqlx::query_as(
        "SELECT r.id, json_build_object('id', a.id, 'name', a.name, 'kind', a.kind) AS agent, r.kind, r.started_at,
                r.ended_at, r.ok, r.tokens, x.comment_id, x.commits
         FROM run_results x JOIN agent_runs r ON r.id = x.run_id JOIN users a ON a.id = r.agent_id
         WHERE x.issue_id = $1 ORDER BY r.ended_at, r.id",
    )
    .bind(issue)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"runs": runs})))
}

/// Runs added up: all of them, or those of a project, an agent, a kind of work or a workspace.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    /// None: runs without a project.
    id: Option<String>,
    name: Option<String>,
    runs: i64,
    tokens: i64,
    succeeded: i64,
    /// How long a run takes on average.
    avg_ms: i64,
}

pub const SUMS: &str = "count(*) AS runs, COALESCE(sum(r.tokens), 0)::bigint AS tokens,
    count(*) FILTER (WHERE r.ok) AS succeeded,
    COALESCE(round(avg(extract(epoch FROM r.ended_at - r.started_at) * 1000)), 0)::bigint AS avg_ms";

/// Runs started since `$2`, all of them when it is null.
const SINCE: &str = "($2::timestamptz IS NULL OR r.started_at >= $2)";

pub enum By {
    Project,
    Agent,
    Kind,
    Workspace,
}

/// Whose runs: `r.<column> = id`.
pub struct Scope {
    pub column: &'static str,
    pub id: Uuid,
    pub since: Option<DateTime<Utc>>,
}

/// The total and the groups, the largest by tokens first.
pub async fn summary(pool: &PgPool, scope: &Scope, groups: &[(&str, By)]) -> R<Value> {
    let filter = format!("r.{} = $1 AND {SINCE}", scope.column);
    let total: Group = sqlx::query_as(&format!(
        "SELECT NULL::text AS id, NULL::text AS name, {SUMS} FROM agent_runs r WHERE {filter}"
    ))
    .bind(scope.id)
    .bind(scope.since)
    .fetch_one(pool)
    .await?;
    let mut out = json!({"total": total});
    for (field, by) in groups {
        let (id, name, join) = match by {
            By::Project => (
                "r.project_id::text",
                "p.name",
                "LEFT JOIN projects p ON p.id = r.project_id",
            ),
            By::Agent => (
                "r.agent_id::text",
                "a.name",
                "JOIN users a ON a.id = r.agent_id",
            ),
            By::Kind => ("r.kind", "r.kind", ""),
            By::Workspace => (
                "r.workspace_id::text",
                "w.name",
                "JOIN workspaces w ON w.id = r.workspace_id",
            ),
        };
        let list: Vec<Group> = sqlx::query_as(&format!(
            "SELECT {id} AS id, {name} AS name, {SUMS} FROM agent_runs r {join} WHERE {filter}
             GROUP BY 1, 2 ORDER BY tokens DESC, runs DESC, 2"
        ))
        .bind(scope.id)
        .bind(scope.since)
        .fetch_all(pool)
        .await?;
        out[field] = json!(list);
    }
    Ok(out)
}

/// Runs of one agent on one model with one effort at one kind of work.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ModelGroup {
    kind: String,
    agent_id: Uuid,
    agent: String,
    /// None: runs recorded without a model.
    model: Option<String>,
    /// None: not recorded, or chosen by the program.
    effort: Option<String>,
    /// How many different issues the runs were of: a 3D model counts once with its parts.
    issues: i64,
    runs: i64,
    tokens: i64,
    succeeded: i64,
    avg_ms: i64,
    /// The average of the evaluations, 0 to 10; None without any.
    score: Option<f64>,
    evaluations: i64,
}

/// Agents and models next to each other, the best scores of a kind first. An evaluation counts for the last good run of
/// that work started before it: the work may still be going on when its issue moves to the review. A project's
/// assessment is of no run.
pub async fn models(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(choice): Q<Choice>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let models: Vec<ModelGroup> = sqlx::query_as(&format!(
        "WITH scored AS (
             SELECT w.id, sum(e.score) AS score, count(*) AS evaluations
             FROM comments m
             JOIN issues i ON i.id = m.issue_id
             JOIN workspaces t ON t.id = i.workspace_id
             CROSS JOIN LATERAL (
                 SELECT avg((s->>'score')::float8) AS score FROM jsonb_array_elements(m.report->'scores') s) e
             CROSS JOIN LATERAL (
                 SELECT r.id FROM agent_runs r
                 WHERE r.workspace_id = t.id AND r.issue = t.key || '-' || i.number AND r.ok
                   AND r.started_at < m.created_at
                   AND r.kind = CASE m.report->>'kind'
                       WHEN 'review' THEN 'work' WHEN 'video_check' THEN 'video' ELSE m.report->>'kind' END
                 ORDER BY r.started_at DESC LIMIT 1) w
             WHERE t.id = $1 AND m.evaluation AND m.report IS NOT NULL
             GROUP BY w.id)
         SELECT r.kind, r.agent_id, a.name AS agent, r.model, r.effort,
                count(DISTINCT split_part(r.issue, '#', 1)) AS issues, {SUMS},
                sum(x.score) / sum(x.evaluations)::float8 AS score,
                COALESCE(sum(x.evaluations), 0)::bigint AS evaluations
         FROM agent_runs r JOIN users a ON a.id = r.agent_id LEFT JOIN scored x ON x.id = r.id
         WHERE r.workspace_id = $1 AND {SINCE}
           AND ($3::uuid IS NULL OR r.project_id = $3)
           AND ($4::uuid IS NULL OR split_part(r.issue, '#', 1) IN (
               SELECT t.key || '-' || i.number FROM issue_labels l
               JOIN issues i ON i.id = l.issue_id JOIN workspaces t ON t.id = i.workspace_id
               WHERE l.label_id = $4 AND t.id = $1))
         GROUP BY r.kind, r.agent_id, a.name, r.model, r.effort
         ORDER BY r.kind, score DESC NULLS LAST, tokens DESC, a.name, r.model, r.effort"
    ))
    .bind(ws.id)
    .bind(choice.since)
    .bind(choice.project)
    .bind(choice.label)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"models": models})))
}

/// Which runs to compare: all of them, or those of a project, of the issues that have a label now, or both.
#[derive(Deserialize)]
pub struct Choice {
    since: Option<DateTime<Utc>>,
    project: Option<Uuid>,
    label: Option<Uuid>,
}

#[derive(Deserialize)]
pub struct Since {
    pub since: Option<DateTime<Utc>>,
}

pub async fn stats(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(Since { since }): Q<Since>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let scope = Scope {
        column: "workspace_id",
        id: ws.id,
        since,
    };
    let groups = [
        ("projects", By::Project),
        ("agents", By::Agent),
        ("kinds", By::Kind),
    ];
    let mut stats = summary(&app.pool, &scope, &groups).await?;
    let map: Vec<Cell> = sqlx::query_as(&format!(
        "SELECT r.project_id, p.name AS project, r.kind, count(*) AS runs, sum(r.tokens)::bigint AS tokens
         FROM agent_runs r LEFT JOIN projects p ON p.id = r.project_id
         WHERE r.workspace_id = $1 AND {SINCE}
         GROUP BY 1, 2, 3 HAVING sum(r.tokens) > 0 ORDER BY tokens DESC, 2, 3"
    ))
    .bind(ws.id)
    .bind(since)
    .fetch_all(&app.pool)
    .await?;
    stats["map"] = json!(map);
    Ok(Json(json!({"stats": stats})))
}

/// What one kind of work in one project took.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Cell {
    /// None: an analysis, or the project is gone.
    project_id: Option<Uuid>,
    project: Option<String>,
    kind: String,
    runs: i64,
    tokens: i64,
}

/// Runs of one day of a person's calendar.
#[derive(Serialize, FromRow)]
pub struct Day {
    day: NaiveDate,
    runs: i64,
    tokens: i64,
}

#[derive(Deserialize)]
pub struct Calendar {
    since: DateTime<Utc>,
    /// Where the days begin and end, as the browser names it: Europe/Moscow.
    zone: String,
}

/// Days with runs, the oldest first; a run counts on the day it started.
pub async fn days(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(Calendar { since, zone }): Q<Calendar>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let days: Vec<Day> = sqlx::query_as(
        "SELECT (started_at AT TIME ZONE $3)::date AS day, count(*) AS runs, sum(tokens)::bigint AS tokens
         FROM agent_runs WHERE workspace_id = $1 AND started_at >= $2 GROUP BY 1 ORDER BY 1",
    )
    .bind(ws.id)
    .bind(since)
    .bind(zone)
    .fetch_all(&app.pool)
    .await
    .map_err(|error| match error.as_database_error() {
        // invalid_parameter_value: PostgreSQL knows no such zone.
        Some(db) if db.code().as_deref() == Some("22023") => E::Bad("Unknown time zone."),
        _ => error.into(),
    })?;
    Ok(Json(json!({"days": days})))
}

/// One run, for the timeline.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Ended {
    issue: String,
    /// None: the issue is gone, or the run was of an analysis.
    title: Option<String>,
    kind: String,
    project: Option<String>,
    agent_id: Uuid,
    agent: String,
    started_at: DateTime<Utc>,
    ended_at: DateTime<Utc>,
    ok: bool,
    tokens: i64,
}

#[derive(Deserialize)]
pub struct Window {
    from: DateTime<Utc>,
    to: DateTime<Utc>,
}

/// Runs that went on at any time of the window, in the order they started.
pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(Window { from, to }): Q<Window>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    if to <= from || to - from > Duration::days(2) {
        return Err(E::Bad("One request can ask for up to two days of runs."));
    }
    let runs: Vec<Ended> = sqlx::query_as(
        "SELECT r.issue, i.title, r.kind, p.name AS project, r.agent_id, a.name AS agent,
                r.started_at, r.ended_at, r.ok, r.tokens
         FROM agent_runs r JOIN users a ON a.id = r.agent_id
         LEFT JOIN projects p ON p.id = r.project_id
         LEFT JOIN (SELECT i.title, w.key || '-' || i.number AS identifier FROM issues i
                    JOIN workspaces w ON w.id = i.workspace_id WHERE w.id = $1) i
             ON i.identifier = split_part(r.issue, '#', 1)
         WHERE r.workspace_id = $1 AND r.started_at < $3 AND r.ended_at >= $2
         ORDER BY r.started_at, r.issue",
    )
    .bind(ws.id)
    .bind(from)
    .bind(to)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"runs": runs})))
}

/// An ordinary issue agents have worked on, for the charts of its way and its price.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Worked {
    identifier: String,
    title: String,
    project: Option<String>,
    /// Whose good run was the last one: the result is theirs.
    agent_id: Uuid,
    agent: String,
    outcome: String,
    /// The average of the last review, 0 to 10; None without any.
    score: Option<f64>,
    /// Of all the work on the issue, before the period too.
    tokens: i64,
    ms: i64,
}

/// Issues with runs of work started since `since`, the latest first. The work was returned when its review sent it
/// back, or when after a good run anybody but those who worked moved the issue to an earlier status. The history keeps
/// names of statuses: a move from or to one renamed since is not seen.
pub async fn worked(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(Since { since }): Q<Since>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let issues: Vec<Worked> = sqlx::query_as(
        "WITH worked AS (
             SELECT issue, (array_agg(agent_id ORDER BY ok DESC, started_at DESC))[1] AS agent_id,
                    array_agg(DISTINCT agent_id) AS agents, min(ended_at) FILTER (WHERE ok) AS done_at,
                    max(started_at) AS started_at, sum(tokens)::bigint AS tokens,
                    round(sum(extract(epoch FROM ended_at - started_at)) * 1000)::bigint AS ms
             FROM agent_runs WHERE workspace_id = $1 AND kind = 'work'
             GROUP BY issue HAVING $2::timestamptz IS NULL OR max(started_at) >= $2)
         SELECT r.issue AS identifier, i.title, p.name AS project, r.agent_id, a.name AS agent, r.tokens, r.ms,
                CASE WHEN s.type = 'canceled' THEN 'canceled'
                     WHEN s.type <> 'completed' AND i.question_id IS NOT NULL THEN 'waiting'
                     WHEN s.type <> 'completed' THEN 'open'
                     WHEN i.review_returns > 0 OR EXISTS (
                         SELECT 1 FROM activity v
                         JOIN statuses f ON f.workspace_id = $1 AND f.name = v.from_value
                         JOIN statuses t ON t.workspace_id = $1 AND t.name = v.to_value
                         WHERE v.issue_id = i.id AND v.kind = 'status' AND t.position < f.position
                           AND v.created_at > r.done_at AND v.actor_id <> ALL (r.agents)) THEN 'returned'
                     ELSE 'accepted' END AS outcome,
                (SELECT (SELECT avg((x->>'score')::float8) FROM jsonb_array_elements(m.report->'scores') x)
                 FROM comments m WHERE m.issue_id = i.id AND m.evaluation AND m.report->>'kind' = 'review'
                 ORDER BY m.created_at DESC LIMIT 1) AS score
         FROM worked r
         JOIN workspaces w ON w.id = $1
         JOIN issues i ON i.workspace_id = w.id AND w.key || '-' || i.number = r.issue
         JOIN statuses s ON s.id = i.status_id
         JOIN users a ON a.id = r.agent_id
         LEFT JOIN projects p ON p.id = i.project_id
         ORDER BY r.started_at DESC, i.number",
    )
    .bind(ws.id)
    .bind(since)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"issues": issues})))
}
