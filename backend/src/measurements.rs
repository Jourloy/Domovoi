//! Measurements of a project ("Measurements" in `docs/api.md`). What is measured is fixed for each type of project in
//! `measures.json`; an agent runs the project's own script and hands the numbers in. Whether something got better or worse
//! is decided here, and a commit named as the cause has to prove it with its own numbers.

use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, access},
    comments::{self, Ask},
    computers, evaluations, issues, recurrences, text,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::{
    collections::{BTreeMap, HashMap},
    sync::LazyLock,
};
use uuid::Uuid;

const MISSING: &str = "Measurement not found.";
const NOT_ONE: E = E::Bad("This is not a measurement issue.");
const SAMPLES: usize = 50;

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Better {
    Higher,
    Lower,
}

/// `threshold` is in percent of the number before, `floor` in the metric's own unit: a change has to pass both.
#[derive(Serialize, Deserialize)]
pub(crate) struct Metric {
    id: String,
    name: String,
    unit: String,
    better: Better,
    threshold: f64,
    floor: f64,
    /// How many times it is taken at least.
    repeats: usize,
    /// For the agent.
    how: String,
}

static CATALOG: LazyLock<HashMap<String, Vec<Metric>>> =
    LazyLock::new(|| serde_json::from_str(include_str!("measures.json")).unwrap());

fn metrics_of(kind: &str) -> &'static [Metric] {
    CATALOG.get(kind).map_or(&[], Vec::as_slice)
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Verdict {
    Better,
    Worse,
    Same,
}

fn median(samples: &[f64]) -> f64 {
    let mut sorted = samples.to_vec();
    sorted.sort_by(f64::total_cmp);
    let middle = sorted.len() / 2;
    match sorted.len() % 2 {
        0 => (sorted[middle - 1] + sorted[middle]) / 2.0,
        _ => sorted[middle],
    }
}

fn range(samples: &[f64]) -> (f64, f64) {
    samples
        .iter()
        .fold((f64::MAX, f64::MIN), |(low, high), &x| {
            (low.min(x), high.max(x))
        })
}

/// A change counts when it is big enough and no sample of one measurement falls among those of the other.
fn judge(metric: &Metric, before: &[f64], after: &[f64]) -> Verdict {
    let (from, to) = (median(before), median(after));
    let ((low, high), (low_now, high_now)) = (range(before), range(after));
    let apart = low_now > high || high_now < low;
    let change = to - from;
    if !apart || change.abs() < metric.floor || change.abs() < from.abs() * metric.threshold / 100.0
    {
        return Verdict::Same;
    }
    match (change > 0.0) == (metric.better == Better::Higher) {
        true => Verdict::Better,
        false => Verdict::Worse,
    }
}

/// Between the good number and the bad one: while looking for the commit, a build past it is already bad.
fn boundary(before: &[f64], after: &[f64]) -> f64 {
    (median(before) + median(after)) / 2.0
}

/// "9.1 ms", for comments and messages. The site has its own in `lib/measurements.ts`.
fn shown(metric: &Metric, value: f64) -> String {
    let digits = match value.abs() {
        x if x >= 100.0 => 0,
        x if x >= 10.0 => 1,
        _ => 2,
    };
    let mut number = format!("{value:.digits$}");
    if number.contains('.') {
        number = number
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_owned();
    }
    match metric.unit.as_str() {
        "fps" => number + " FPS",
        "ms" => number + " ms",
        "s" => number + " s",
        "mb" => number + " MB",
        "kb" => number + " KB",
        "percent" => number + "%",
        _ => number,
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Commit {
    sha: String,
    subject: String,
}

impl Commit {
    fn checked(self) -> R<Self> {
        if self.sha.len() != 40 || !self.sha.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(E::Bad("A commit must be a full sha of 40 characters."));
        }
        let subject: String = self.subject.trim().chars().take(200).collect();
        Ok(Commit {
            sha: self.sha.to_lowercase(),
            subject,
        })
    }

    fn short(&self) -> &str {
        &self.sha[..7]
    }
}

/// The commit that made a metric worse with the numbers before it and on it, or why none was found.
#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct Culprit {
    metric: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    commit: Option<Commit>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    before: Vec<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    after: Vec<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<String>,
}

type Values = BTreeMap<String, Vec<f64>>;

#[derive(FromRow)]
pub(crate) struct Row {
    id: Uuid,
    project_id: Uuid,
    issue: Option<String>,
    agent: String,
    computer: Option<Uuid>,
    computer_name: String,
    #[sqlx(rename = "type")]
    kind: String,
    method: String,
    scenario: i32,
    scenario_note: Option<String>,
    commit_sha: String,
    commit_subject: String,
    #[sqlx(json)]
    skipped: BTreeMap<String, String>,
    #[sqlx(json)]
    culprits: Vec<Culprit>,
    #[sqlx(json)]
    samples: Values,
    created_at: DateTime<Utc>,
    finished_at: Option<DateTime<Utc>>,
}

impl Row {
    /// Only numbers of one script on one computer say something about each other.
    fn same_line(&self, other: &Row) -> bool {
        self.kind == other.kind
            && self.scenario == other.scenario
            && self.computer == other.computer
    }
}

/// Measurements of a workspace, or of one project, the oldest first.
async fn load(conn: &mut PgConnection, workspace: Uuid, project: Option<Uuid>) -> R<Vec<Row>> {
    Ok(sqlx::query_as(
        "SELECT m.id, m.project_id, w.key || '-' || i.number AS issue, u.name AS agent, m.computer, m.computer_name,
                m.type, m.method, m.scenario, m.scenario_note, m.commit_sha, m.commit_subject, m.skipped, m.culprits,
                (SELECT json_object_agg(v.metric, v.samples) FROM measurement_values v WHERE v.measurement_id = m.id)
                    AS samples,
                m.created_at, m.finished_at
         FROM measurements m JOIN workspaces w ON w.id = m.workspace_id JOIN users u ON u.id = m.agent_id
         LEFT JOIN issues i ON i.id = m.issue_id
         WHERE m.workspace_id = $1 AND ($2::uuid IS NULL OR m.project_id = $2)
         ORDER BY m.created_at, m.id",
    )
    .bind(workspace)
    .bind(project)
    .fetch_all(conn)
    .await?)
}

/// One number of a measurement next to the time before and to the baseline.
struct Compared<'a> {
    metric: &'static Metric,
    now: &'a [f64],
    /// The measurement before that has this metric on the same line.
    before: Option<(&'a Row, Verdict)>,
    base: Option<(&'a Row, Verdict)>,
    /// It became worse than the baseline only now, little by little.
    slipped: bool,
}

/// The numbers of `rows[at]`; the rows are of one project, the oldest first.
fn compare(rows: &[Row], at: usize, baseline: Option<Uuid>) -> Vec<Compared<'_>> {
    let row = &rows[at];
    let base = rows[..at]
        .iter()
        .find(|r| Some(r.id) == baseline && r.same_line(row));
    metrics_of(&row.kind)
        .iter()
        .filter_map(|metric| {
            let now = row.samples.get(&metric.id)?;
            let against = |other: &Row, now: &[f64]| {
                let before = other.samples.get(&metric.id)?;
                Some(judge(metric, before, now))
            };
            let previous = rows[..at]
                .iter()
                .rev()
                .find(|r| r.same_line(row) && r.samples.contains_key(&metric.id));
            let verdict = |other: Option<&'_ Row>, now: &[f64]| other.and_then(|o| against(o, now));
            let based = verdict(base, now);
            let was = previous.and_then(|p| verdict(base, &p.samples[&metric.id]));
            Some(Compared {
                metric,
                now,
                before: previous.and_then(|p| Some((p, against(p, now)?))),
                base: base.and_then(|b| Some((b, based?))),
                slipped: based == Some(Verdict::Worse) && was != Some(Verdict::Worse),
            })
        })
        .collect()
}

impl Compared<'_> {
    fn worse(&self) -> bool {
        matches!(self.before, Some((_, Verdict::Worse)))
    }

    fn better(&self) -> bool {
        matches!(self.before, Some((_, Verdict::Better)))
    }

    /// The number before when the metric got worse and there are commits between the two to look through.
    fn searched<'a>(&'a self, row: &Row) -> Option<&'a Row> {
        self.before
            .filter(|(p, verdict)| *verdict == Verdict::Worse && p.commit_sha != row.commit_sha)
            .map(|(p, _)| p)
    }

    /// "Average FPS: 60 FPS → 48 FPS (−20%)".
    fn line(&self, other: &Row) -> String {
        let (from, to) = (median(&other.samples[&self.metric.id]), median(self.now));
        let percent = match ((to - from) / from.abs() * 100.0).round() {
            // Nothing to tell, and there is no percent of zero.
            x if x == 0.0 || !x.is_finite() => String::new(),
            x => format!(" ({}{}%)", if x < 0.0 { "−" } else { "+" }, x.abs()),
        };
        format!(
            "{}: {} → {}{percent}",
            self.metric.name,
            shown(self.metric, from),
            shown(self.metric, to)
        )
    }

    fn view(&self) -> Value {
        let (low, high) = range(self.now);
        let against = |other: Option<(&Row, Verdict)>| {
            other.map(|(row, verdict)| {
                json!({"value": median(&row.samples[&self.metric.id]), "measurementId": row.id, "verdict": verdict})
            })
        };
        json!({"value": median(self.now), "low": low, "high": high,
               "before": against(self.before), "baseline": against(self.base)})
    }
}

fn view(rows: &[Row], at: usize, baseline: Option<Uuid>) -> Value {
    let row = &rows[at];
    let values: serde_json::Map<String, Value> = compare(rows, at, baseline)
        .iter()
        .map(|c| (c.metric.id.clone(), c.view()))
        .collect();
    json!({
        "id": row.id, "issue": row.issue, "agent": row.agent, "computer": row.computer_name,
        "line": line_of(row), "scenario": row.scenario, "scenarioNote": row.scenario_note,
        "commit": {"sha": row.commit_sha, "subject": row.commit_subject},
        "values": values, "skipped": row.skipped, "culprits": row.culprits,
        "createdAt": row.created_at, "finishedAt": row.finished_at,
    })
}

/// The same for measurements that can be compared.
fn line_of(row: &Row) -> String {
    format!(
        "{}:{}",
        row.computer.map(|c| c.to_string()).unwrap_or_default(),
        row.scenario
    )
}

#[derive(FromRow)]
struct Project {
    id: Uuid,
    name: String,
    #[sqlx(rename = "type")]
    kind: Option<String>,
    baseline_id: Option<Uuid>,
}

async fn project(conn: &mut PgConnection, workspace: Uuid, id: Uuid) -> R<Project> {
    sqlx::query_as(
        "SELECT id, name, type, baseline_id FROM projects
         WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(workspace)
    .fetch_optional(conn)
    .await?
    .ok_or(E::NotFound("Project not found."))
}

/// What a measurement needs before its issue is made: a project that says what it is and an agent that works in it.
/// Returns the status the agent takes the issue from.
pub(crate) async fn ready(
    conn: &mut PgConnection,
    workspace: Uuid,
    project_id: Option<Uuid>,
    agent: Option<Uuid>,
) -> R<Uuid> {
    let id = project_id.ok_or(E::Bad("Choose a project to measure."))?;
    if project(conn, workspace, id).await?.kind.is_none() {
        return Err(E::Bad(
            "Set the project's type in its settings: game, site or app. It decides what to measure.",
        ));
    }
    evaluations::agent_status(conn, workspace, project_id, agent).await
}

/* ---------- The agent's side ---------- */

#[derive(FromRow)]
struct Task {
    project_id: Uuid,
    status_id: Uuid,
    status: String,
    measurement: Option<Uuid>,
    /// The numbers are in, the commits are not.
    searching: bool,
}

async fn task(conn: &mut PgConnection, issue: Uuid, lock: bool) -> R<Task> {
    sqlx::query_as(&format!(
        "SELECT i.project_id, i.status_id, s.name AS status, m.id AS measurement,
                m.id IS NOT NULL AND m.finished_at IS NULL AS searching
         FROM issues i JOIN statuses s ON s.id = i.status_id LEFT JOIN measurements m ON m.issue_id = i.id
         WHERE i.id = $1 AND i.measure AND i.project_id IS NOT NULL {}",
        if lock { "FOR UPDATE OF i" } else { "" }
    ))
    .bind(issue)
    .fetch_optional(conn)
    .await?
    .ok_or(NOT_ONE)
}

/// The commits between which to look for the one that made each metric worse.
fn search(rows: &[Row], at: usize) -> Vec<Value> {
    compare(rows, at, None)
        .iter()
        .filter_map(|c| {
            let from = c.searched(&rows[at])?;
            let before = &from.samples[&c.metric.id];
            Some(json!({
                "metric": c.metric.id, "better": c.metric.better, "unit": c.metric.unit,
                "from": from.commit_sha, "to": rows[at].commit_sha,
                "before": median(before), "after": median(c.now), "boundary": boundary(before, c.now),
            }))
        })
        .collect()
}

/// What to measure, how it was done the last time and, once the numbers are in, which commits are still looked for.
pub async fn of_issue(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut conn = app.pool.acquire().await?;
    let task = task(&mut conn, id, false).await?;
    let project = project(&mut conn, ws.id, task.project_id).await?;
    let rows = load(&mut conn, ws.id, Some(project.id)).await?;
    let kind = project.kind.unwrap_or_default();
    let last = rows.iter().rfind(|r| r.kind == kind);
    let own = rows.iter().position(|r| Some(r.id) == task.measurement);
    Ok(Json(json!({
        "project": {"id": project.id, "name": project.name, "type": kind},
        "metrics": metrics_of(&kind),
        "method": last.map(|r| &r.method),
        "last": last.map(|r| json!({"commit": {"sha": r.commit_sha, "subject": r.commit_subject},
            "createdAt": r.created_at, "skipped": r.skipped,
            "values": r.samples.iter().map(|(m, s)| (m.clone(), median(s))).collect::<BTreeMap<_, _>>()})),
        "measurement": own.map(|at| view(&rows, at, project.baseline_id)),
        "search": own.filter(|_| task.searching).map(|at| search(&rows, at)).unwrap_or_default(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    commit: Commit,
    method: Option<String>,
    /// Why the script plays something else now, so that its numbers are not compared with those before.
    new_scenario: Option<String>,
    values: Values,
    #[serde(default)]
    skipped: BTreeMap<String, String>,
}

fn enough(metric: &Metric, samples: &[f64]) -> bool {
    (metric.repeats..=SAMPLES).contains(&samples.len())
        && samples.iter().all(|x| x.is_finite() && *x >= 0.0)
}

/// Every metric of the type has its samples or a reason why not, and nothing else comes.
fn check(metrics: &[Metric], input: &Input) -> R<()> {
    let known = |id: &String| metrics.iter().any(|m| m.id == *id);
    if !input.values.keys().chain(input.skipped.keys()).all(known) {
        return Err(E::Bad(
            "The project's type sets the metrics, there can be no others.",
        ));
    }
    if input.values.is_empty() {
        return Err(E::Bad("The measurement has no numbers."));
    }
    for metric in metrics {
        match (input.values.get(&metric.id), input.skipped.get(&metric.id)) {
            (Some(samples), None) if enough(metric, samples) => {}
            (Some(_), None) => {
                return Err(E::Bad(
                    "A metric has too few samples or wrong numbers: it needs from repeats to 50 samples, none below zero.",
                ));
            }
            (None, Some(reason)) => {
                text(
                    reason,
                    300,
                    "The reason a metric is missing takes 1 to 300 characters.",
                )?;
            }
            _ => {
                return Err(E::Bad(
                    "Each metric needs numbers or a reason why there are none.",
                ));
            }
        }
    }
    Ok(())
}

/// The enabled agent of the issue, still in the status it takes the work from.
async fn own(conn: &mut PgConnection, viewer: &Viewer, workspace: Uuid, issue: Uuid) -> R<Task> {
    let task = task(conn, issue, true).await?;
    let assigned: bool =
        sqlx::query_scalar("SELECT assignee_id IS NOT DISTINCT FROM $2 FROM issues WHERE id = $1")
            .bind(issue)
            .bind(viewer.id)
            .fetch_one(&mut *conn)
            .await?;
    if !assigned {
        return Err(E::Forbidden);
    }
    if task.status_id != ready(conn, workspace, Some(task.project_id), Some(viewer.id)).await? {
        return Err(E::Conflict("The issue is already in another status."));
    }
    Ok(task)
}

pub async fn submit(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let task = own(&mut tx, &viewer, ws.id, issue).await?;
    if task.measurement.is_some() {
        return Err(E::Conflict(
            "The measurement of this issue is already saved.",
        ));
    }
    let project = project(&mut tx, ws.id, task.project_id).await?;
    let kind = project.kind.unwrap_or_default();
    check(metrics_of(&kind), &input)?;
    let commit = input.commit.checked()?;
    let rows = load(&mut tx, ws.id, Some(project.id)).await?;
    let last = rows.iter().rfind(|r| r.kind == kind);
    let method = match (&input.method, last) {
        (Some(method), _) => text(
            method,
            4000,
            "The description of how the measurement is done takes 1 to 4,000 characters.",
        )?,
        (None, Some(last)) => last.method.clone(),
        (None, None) => {
            return Err(E::Bad(
                "In the first measurement, describe how it is done in the method field.",
            ));
        }
    };
    let note = match &input.new_scenario {
        Some(note) => Some(text(
            note,
            300,
            "The reason for a new scenario takes 1 to 300 characters.",
        )?),
        None => None,
    };
    let scenario = last.map_or(1, |last| last.scenario + i32::from(note.is_some()));
    let computer: Option<(Uuid, String)> = match computers::of(&mut tx, ws.id, &viewer).await? {
        Some(id) => {
            sqlx::query_as("SELECT COALESCE(installation, id), name FROM computers WHERE id = $1")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await?
        }
        None => None,
    };
    let (computer, name) =
        computer.map_or((None, "Computer".into()), |(id, name)| (Some(id), name));
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO measurements (workspace_id, project_id, issue_id, agent_id, computer, computer_name, type, method,
                                   scenario, scenario_note, commit_sha, commit_subject, skipped)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id",
    )
    .bind(ws.id)
    .bind(project.id)
    .bind(issue)
    .bind(viewer.id)
    .bind(computer)
    .bind(name)
    .bind(&kind)
    .bind(method)
    .bind(scenario)
    .bind(note)
    .bind(&commit.sha)
    .bind(&commit.subject)
    .bind(sqlx::types::Json(&input.skipped))
    .fetch_one(&mut *tx)
    .await?;
    for (metric, samples) in &input.values {
        sqlx::query(
            "INSERT INTO measurement_values (measurement_id, metric, samples) VALUES ($1, $2, $3)",
        )
        .bind(id)
        .bind(metric)
        .bind(samples)
        .execute(&mut *tx)
        .await?;
    }
    let rows = load(&mut tx, ws.id, Some(project.id)).await?;
    let at = rows.iter().position(|r| r.id == id).ok_or(E::Internal)?;
    let search = search(&rows, at);
    if search.is_empty() {
        finish(
            &mut tx,
            &viewer,
            issue,
            &task.status,
            &rows,
            at,
            project.baseline_id,
        )
        .await?;
    }
    tx.commit().await?;
    Ok(Json(
        json!({"done": search.is_empty(), "search": search, "measurement": view(&rows, at, project.baseline_id)}),
    ))
}

#[derive(Deserialize)]
pub struct CulpritsInput {
    culprits: Vec<Culprit>,
}

/// The commits behind what got worse. A named one is taken only if its own numbers show it: the build before it is
/// still good and the one on it is already bad.
pub async fn culprits(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<CulpritsInput>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let task = own(&mut tx, &viewer, ws.id, issue).await?;
    if !task.searching {
        return Err(E::Conflict(
            "Nobody looks for commits for this measurement.",
        ));
    }
    let project = project(&mut tx, ws.id, task.project_id).await?;
    let mut rows = load(&mut tx, ws.id, Some(project.id)).await?;
    let at = rows
        .iter()
        .position(|r| Some(r.id) == task.measurement)
        .ok_or(E::Internal)?;
    let mut found = Vec::new();
    for compared in compare(&rows, at, None) {
        let Some(from) = compared.searched(&rows[at]) else {
            continue;
        };
        let metric = compared.metric;
        let mut given = input.culprits.iter().filter(|c| c.metric == metric.id);
        let (Some(culprit), None) = (given.next(), given.next()) else {
            return Err(E::Bad(
                "Each metric that got worse needs one answer: a commit with numbers or a reason why it was not found.",
            ));
        };
        let mut culprit = culprit.clone();
        culprit.note = match culprit.note {
            Some(note) => Some(text(
                &note,
                500,
                "The explanation takes 1 to 500 characters.",
            )?),
            None => None,
        };
        match culprit.commit {
            Some(commit) => {
                let commit = commit.checked()?;
                let edge = boundary(&from.samples[&metric.id], compared.now);
                let bad = |samples: &[f64]| match metric.better {
                    Better::Higher => median(samples) < edge,
                    Better::Lower => median(samples) > edge,
                };
                if !enough(metric, &culprit.before) || !enough(metric, &culprit.after) {
                    return Err(E::Bad(
                        "Give the numbers before the commit and at it, with as many samples as in the measurement.",
                    ));
                }
                if commit.sha == from.commit_sha || bad(&culprit.before) || !bad(&culprit.after) {
                    return Err(E::Bad(
                        "The numbers do not confirm this commit: before it the result must still be good, and at it already bad.",
                    ));
                }
                culprit.commit = Some(commit);
            }
            None if culprit.note.is_none() => {
                return Err(E::Bad(
                    "Say in the note field why the commit was not found.",
                ));
            }
            None => {
                culprit.before.clear();
                culprit.after.clear();
            }
        }
        found.push(culprit);
    }
    if found.len() != input.culprits.len() {
        return Err(E::Bad(
            "Commits are looked for only for metrics that got worse.",
        ));
    }
    rows[at].culprits = found;
    finish(
        &mut tx,
        &viewer,
        issue,
        &task.status,
        &rows,
        at,
        project.baseline_id,
    )
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The measurement is complete: its issue says what came out and goes to the first finished status.
async fn finish(
    conn: &mut PgConnection,
    viewer: &Viewer,
    issue: Uuid,
    from: &str,
    rows: &[Row],
    at: usize,
    baseline: Option<Uuid>,
) -> R<()> {
    let row = &rows[at];
    sqlx::query("UPDATE measurements SET finished_at = now(), culprits = $2 WHERE id = $1")
        .bind(row.id)
        .bind(sqlx::types::Json(&row.culprits))
        .execute(&mut *conn)
        .await?;
    let comment = comments::insert(
        conn,
        issue,
        viewer.id,
        &report(rows, at, baseline),
        None,
        Ask::Nothing,
    )
    .await?;
    // Kept in sight where the ordinary talk of agents is folded away.
    sqlx::query("UPDATE comments SET evaluation = true WHERE id = $1")
        .bind(comment)
        .execute(&mut *conn)
        .await?;
    let (done, to): (Uuid, String) = sqlx::query_as(
        "SELECT d.id, d.name FROM statuses d JOIN issues i ON i.workspace_id = d.workspace_id
         WHERE i.id = $1 AND d.type = 'completed' ORDER BY d.position LIMIT 1",
    )
    .bind(issue)
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query(&format!(
        "UPDATE issues SET status_id = $2, {}, updated_at = now() WHERE id = $1",
        issues::stamps("'completed'")
    ))
    .bind(issue)
    .bind(done)
    .execute(&mut *conn)
    .await?;
    issues::record(
        conn,
        issue,
        viewer.id,
        "status",
        Some(from.to_owned()),
        Some(to),
    )
    .await
}

/// "cause: commit abc1234 “Subject”", or why there is none.
fn cause(row: &Row, metric: &str) -> Option<String> {
    let culprit = row.culprits.iter().find(|c| c.metric == metric)?;
    Some(match (&culprit.commit, &culprit.note) {
        (Some(commit), _) => format!("cause: commit {} “{}”", commit.short(), commit.subject),
        (None, Some(note)) => format!("commit not found: {note}"),
        (None, None) => return None,
    })
}

/// The comment of a complete measurement, in Markdown.
fn report(rows: &[Row], at: usize, baseline: Option<Uuid>) -> String {
    let row = &rows[at];
    let compared = compare(rows, at, baseline);
    let first = compared.iter().all(|c| c.before.is_none());
    let count = |of: fn(&Compared) -> bool| compared.iter().filter(|c| of(c)).count();
    let (worse, better) = (count(|c| c.worse()), count(|c| c.better()));
    let head = match (first, worse, better) {
        (true, ..) => "The first numbers of this series, nothing to compare with yet".to_owned(),
        (_, 0, 0) => "No changes".to_owned(),
        (_, 0, _) => format!("Better: {better}"),
        (_, _, 0) => format!("Worse: {worse}"),
        _ => format!("Worse: {worse}, better: {better}"),
    };
    let mut body = format!("**Measurement · {head}**\n");
    for c in &compared {
        let note = match c.before {
            _ if c.slipped && !c.worse() => " — worse than the baseline",
            Some((_, Verdict::Worse)) => " — worse",
            Some((_, Verdict::Better)) => " — better",
            _ => "",
        };
        let line = match c.before {
            Some((before, _)) => c.line(before),
            None => format!("{}: {}", c.metric.name, shown(c.metric, median(c.now))),
        };
        body.push_str(&format!("\n- {line}{note}"));
        if let Some(cause) = cause(row, &c.metric.id) {
            body.push_str(&format!("; {cause}"));
        }
    }
    for metric in metrics_of(&row.kind) {
        if let Some(reason) = row.skipped.get(&metric.id) {
            body.push_str(&format!(
                "\n- {}: not measured, {}",
                metric.name,
                reason.trim()
            ));
        }
    }
    body.push_str("\n\nThe numbers are saved in Measurements and stay there without this issue.");
    body
}

/* ---------- People's side ---------- */

/// The projects of a workspace that were measured or have a schedule, with what the last measurement showed.
pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut conn = app.pool.acquire().await?;
    let projects: Vec<Project> = sqlx::query_as(
        "SELECT id, name, type, baseline_id FROM projects WHERE workspace_id = $1 AND archived_at IS NULL
         ORDER BY lower(name), id",
    )
    .bind(ws.id)
    .fetch_all(&mut *conn)
    .await?;
    let mut rows: HashMap<Uuid, Vec<Row>> = HashMap::new();
    for row in load(&mut conn, ws.id, None).await? {
        rows.entry(row.project_id).or_default().push(row);
    }
    let mut schedules = recurrences::measuring(&mut conn, ws.id).await?;
    let list: Vec<Value> = projects
        .iter()
        .filter_map(|project| {
            let rows = rows.remove(&project.id).unwrap_or_default();
            let schedule = schedules.remove(&project.id);
            if rows.is_empty() && schedule.is_none() {
                return None;
            }
            let last = rows.len().checked_sub(1).map(|at| {
                let compared = compare(&rows, at, project.baseline_id);
                let names = |of: fn(&Compared) -> bool| {
                    let found = compared.iter().filter(|c| of(c));
                    found.map(|c| c.metric.name.as_str()).collect::<Vec<_>>()
                };
                json!({"createdAt": rows[at].created_at, "searching": rows[at].finished_at.is_none(),
                       "worse": names(|c| c.worse() || c.slipped), "better": names(|c| c.better())})
            });
            Some(json!({"projectId": project.id, "count": rows.len(), "last": last, "schedule": schedule}))
        })
        .collect();
    Ok(Json(json!({"projects": list})))
}

async fn detail(app: &App, workspace: Uuid, id: Uuid) -> R<Json<Value>> {
    let mut conn = app.pool.acquire().await?;
    let project = project(&mut conn, workspace, id).await?;
    let kind = project.kind.unwrap_or_default();
    let mut rows = load(&mut conn, workspace, Some(id)).await?;
    // A project that changed its type is measured by other numbers.
    rows.retain(|r| r.kind == kind);
    let schedule = recurrences::measuring(&mut conn, workspace)
        .await?
        .remove(&id);
    Ok(Json(json!({
        "metrics": metrics_of(&kind),
        "method": rows.last().map(|r| &r.method),
        "baselineId": project.baseline_id,
        "schedule": schedule,
        "measurements": (0..rows.len()).map(|at| view(&rows, at, project.baseline_id)).collect::<Vec<_>>(),
    })))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    detail(&app, ws.id, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Baseline {
    measurement_id: Option<Uuid>,
}

pub async fn baseline(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Baseline>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let done = sqlx::query(
        "UPDATE projects SET baseline_id = $3 WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL
           AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM measurements WHERE id = $3 AND project_id = $1))",
    )
    .bind(id)
    .bind(ws.id)
    .bind(input.measurement_id)
    .execute(&app.pool)
    .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    detail(&app, ws.id, id).await
}

/// For one that went wrong: it would spoil every comparison after it.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project, id)): P<(String, Uuid, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let done = sqlx::query(
        "DELETE FROM measurements WHERE id = $1 AND project_id = $2 AND workspace_id = $3 AND finished_at IS NOT NULL",
    )
    .bind(id)
    .bind(project)
    .bind(ws.id)
    .execute(&app.pool)
    .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    detail(&app, ws.id, project).await
}

/* ---------- Telegram ---------- */

/// What got worse in this measurement, for a message; `None` when nothing did.
pub(crate) async fn bad_news(
    app: &App,
    workspace: Uuid,
    project_id: Uuid,
    id: Uuid,
) -> R<Option<(String, String)>> {
    let mut conn = app.pool.acquire().await?;
    let project = project(&mut conn, workspace, project_id).await?;
    let rows = load(&mut conn, workspace, Some(project_id)).await?;
    let Some(at) = rows.iter().position(|r| r.id == id) else {
        return Ok(None);
    };
    let lines: Vec<String> = compare(&rows, at, project.baseline_id)
        .iter()
        .filter_map(|c| {
            let (other, about) = match (c.worse(), c.slipped) {
                (true, _) => (c.before?.0, String::new()),
                (_, true) => (c.base?.0, ", compared with the baseline".to_owned()),
                _ => return None,
            };
            let cause = cause(&rows[at], &c.metric.id).map_or(about, |cause| format!("; {cause}"));
            Some(format!("{}{cause}", c.line(other)))
        })
        .collect();
    if lines.is_empty() {
        return Ok(None);
    }
    Ok(Some((project.name, lines.join("\n"))))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn metric(id: &str) -> &'static Metric {
        CATALOG.values().flatten().find(|m| m.id == id).unwrap()
    }

    #[test]
    fn the_catalogue_is_for_every_type_of_project() {
        for kind in ["game", "site", "app"] {
            let metrics = metrics_of(kind);
            assert!(!metrics.is_empty());
            for m in metrics {
                assert!(m.threshold > 0.0 && m.floor > 0.0 && (1..=SAMPLES).contains(&m.repeats));
                assert_eq!(metrics.iter().filter(|x| x.id == m.id).count(), 1);
            }
        }
        assert!(metrics_of("").is_empty());
    }

    #[test]
    fn a_change_has_to_be_big_and_clear_of_the_noise() {
        let fps = metric("fps_avg");
        let steady = [60.0, 61.0, 60.5, 59.5, 60.0];
        assert_eq!(
            judge(fps, &steady, &[48.0, 49.0, 48.5, 47.0, 48.0]),
            Verdict::Worse
        );
        assert_eq!(
            judge(fps, &steady, &[70.0, 71.0, 72.0, 70.5, 71.0]),
            Verdict::Better
        );
        // Apart, but by less than 5%.
        assert_eq!(
            judge(fps, &steady, &[58.0, 58.5, 58.2, 58.1, 58.3]),
            Verdict::Same
        );
        // Much lower by the median, yet one of the runs was as good as before.
        assert_eq!(
            judge(fps, &steady, &[48.0, 49.0, 60.0, 47.0, 48.0]),
            Verdict::Same
        );
        // For a size less is better, and one sample is enough.
        assert_eq!(
            judge(metric("build_size"), &[100.0], &[110.0]),
            Verdict::Worse
        );
        assert_eq!(
            judge(metric("build_size"), &[100.0], &[90.0]),
            Verdict::Better
        );
        // From zero every percent is infinite: the floor decides.
        assert_eq!(judge(metric("cls"), &[0.0], &[0.01]), Verdict::Same);
        assert_eq!(judge(metric("cls"), &[0.0], &[0.2]), Verdict::Worse);
        assert_eq!(judge(metric("cls"), &[0.0], &[0.0]), Verdict::Same);
    }

    #[test]
    fn numbers_are_short_and_have_units() {
        assert_eq!(median(&[3.0, 1.0, 2.0, 10.0]), 2.5);
        assert_eq!(shown(metric("cpu_frame"), 9.1), "9.1 ms");
        assert_eq!(shown(metric("fps_avg"), 60.0), "60 FPS");
        assert_eq!(shown(metric("memory"), 1800.4), "1800 MB");
        assert_eq!(shown(metric("cls"), 0.125), "0.12");
        assert_eq!(shown(metric("cls"), 0.0), "0");
    }
}
