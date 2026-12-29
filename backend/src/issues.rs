//! Issues, their labels and activity. The REST handlers and the MCP tools write issues through
//! `create_issue` and `update_issue`, so both sides check the same rules and log the same activity.

use crate::{
    App, E, J, P, Q, R, User,
    archive::ISSUE_DELETES,
    articles::{self, article_json},
    attachments,
    auth::{Role, Viewer, Ws, access},
    billing, computers, contacts,
    deals::{self, DEAL_JSON},
    labels::{self, Label},
    models::MODEL_JSON,
    present,
    requests::{REQUESTS_JSON, settled},
    roles::{self, ROLE_JSON},
    statuses::{STATUS_TYPES, Status},
    storage, text,
    videos::{self, StageMark, VIDEO_JSON},
    waiting, workspaces,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{Connection, FromRow, PgConnection, PgPool};
use uuid::Uuid;

const MISSING: &str = "Issue not found.";
const PARENT_MISSING: &str = "Parent issue not found.";
const BLOCKER_MISSING: &str = "Blocking issue not found.";
const PRIORITY_ERROR: &str = "Priority must be a number from 0 to 4.";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProjectRef {
    pub id: Uuid,
    pub name: String,
    /// What the project is made with: type, engine, framework, languages and platforms. Only in a single issue, which agents read
    /// before they work on it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack: Option<Value>,
    /// The owner's rules for agents in the project (`rules.rs`), also only in a single issue.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rules: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, FromRow)]
pub struct IssueBrief {
    pub id: Uuid,
    pub identifier: String,
    pub title: String,
    #[sqlx(json)]
    pub status: Status,
}

#[derive(Debug, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub id: Uuid,
    pub identifier: String,
    pub number: i32,
    pub title: String,
    pub description: String,
    #[sqlx(json)]
    pub status: Status,
    pub priority: i16,
    /// What an agent found before the work: true — it barely loads the computer, and the app starts it in place of a run
    /// that waits for a heavy slot; `None` — no agent has looked yet.
    pub light: Option<bool>,
    /// The system and the tags a computer has to have for its agents to work on the issue (`computers.rs`).
    pub requires: Vec<String>,
    #[sqlx(json(nullable))]
    pub assignee: Option<User>,
    /// The role of the team the issue is for (`roles.rs`).
    pub role: Option<Value>,
    /// Who may do it, the best first. Only in a single issue and for the app.
    #[sqlx(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub performers: Option<Value>,
    #[sqlx(json)]
    pub creator: User,
    #[sqlx(json)]
    pub labels: Vec<Label>,
    #[sqlx(json(nullable))]
    pub project: Option<ProjectRef>,
    #[sqlx(json(nullable))]
    pub parent: Option<IssueBrief>,
    /// Whom it is for: `{contact, deal}`. With a deal the contact is the one of the deal.
    pub client: Option<Value>,
    /// What the issue waits for: agents do not take it until each of these is completed or canceled.
    #[sqlx(json)]
    pub blocked_by: Vec<IssueBrief>,
    pub child_count: i64,
    pub due_date: Option<NaiveDate>,
    pub sort_order: f64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub completed_at: Option<DateTime<Utc>>,
    pub canceled_at: Option<DateTime<Utc>>,
    pub comment_count: i64,
    pub kind: String,
    pub goal_progress: Option<Value>,
    pub scores: Option<Value>,
    pub evaluate_project: bool,
    /// The agent measures the project (`measurements.rs`).
    pub measure: bool,
    /// The agent's comment that waits for an answer from people.
    pub question_id: Option<Uuid>,
    /// Only for a video: where it is in its workflow (`videos.rs`).
    #[sqlx(json(nullable))]
    pub video: Option<StageMark>,
    /// The same for a 3D model (`models.rs`).
    #[sqlx(json(nullable))]
    pub model: Option<StageMark>,
    /// The same for an article (`articles.rs`).
    #[sqlx(json(nullable))]
    pub article: Option<StageMark>,
    /// The same for a deal (`deals.rs`).
    #[sqlx(json(nullable))]
    pub deal: Option<StageMark>,
    /// Only for a post to Telegram: its stage (`posts.rs`). The tray app leaves a post alone once it is approved.
    #[sqlx(default)]
    pub post_stage: Option<String>,
    /// What made the issue by its schedule (`recurrences.rs`).
    pub recurrence: Option<Value>,
    /// Only in a single issue: what its agent has asked other roles for (`requests.rs`).
    #[sqlx(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requests: Option<Value>,
    /// Only for an archived issue: when it is deleted (`archive.rs`).
    pub deletes_at: Option<DateTime<Utc>>,
    /// Only in a list: finished, and the viewer has not opened it since (`waiting.rs`).
    #[sqlx(default)]
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub unseen: bool,
}

pub(crate) const STATUS_JSON: &str =
    "json_build_object('id', s.id, 'name', s.name, 'type', s.type, 'position', s.position)";

/// What the issue `i` waits for, for a query with its workspace `t`.
pub(crate) const BLOCKED_JSON: &str =
    "COALESCE((SELECT json_agg(json_build_object('id', x.id, 'identifier', t.key || '-' || x.number, 'title', x.title,
     'status', json_build_object('id', xs.id, 'name', xs.name,
     'type', xs.type, 'position', xs.position))
     ORDER BY x.number)
     FROM issue_blockers b JOIN issues x ON x.id = b.blocker_id JOIN statuses xs ON xs.id = x.status_id
     WHERE b.issue_id = i.id), '[]'::json)";

/// Whom the issue `i` is for, for a query with its workspace `t`.
const CLIENT_JSON: &str =
    "CASE WHEN i.contact_id IS NOT NULL OR i.deal_id IS NOT NULL THEN json_build_object(
         'contact', (SELECT json_build_object('id', k.id, 'name', k.name) FROM contacts k
                     WHERE k.id = COALESCE(i.contact_id, (SELECT x.contact_id FROM deals x WHERE x.issue_id = i.deal_id))),
         'deal', (SELECT json_build_object('id', x.id, 'identifier', t.key || '-' || x.number, 'title', x.title,
                                           'projectId', x.project_id)
                  FROM issues x WHERE x.id = i.deal_id)) END";

/// What the issue `i` is, for a query with its row `vid` of `videos` and `md` of `models`.
pub(crate) const KIND: &str =
    "CASE WHEN i.is_goal THEN 'goal' WHEN i.evaluate_project THEN 'evaluation' WHEN i.measure THEN 'measurement'
          WHEN vid.issue_id IS NOT NULL THEN 'video'
          WHEN md.is_animation THEN 'animation' WHEN md.is_set THEN 'set' WHEN md.is_reference THEN 'reference'
          WHEN md.set_id IS NOT NULL THEN 'asset' WHEN md.issue_id IS NOT NULL THEN 'model'
          WHEN EXISTS (SELECT 1 FROM telegram_posts tp WHERE tp.issue_id = i.id) THEN 'post'
          WHEN EXISTS (SELECT 1 FROM articles x WHERE x.issue_id = i.id) THEN 'article'
          WHEN EXISTS (SELECT 1 FROM deals x WHERE x.issue_id = i.id) THEN 'deal'
          ELSE 'task' END";

/// Status position, then priority 1, 2, 3, 4 and 0 (none) last, then manual order.
const ORDER: &str = " ORDER BY s.position, (i.priority + 4) % 5, i.sort_order, i.created_at, i.id";

/// The rank `ORDER` sorts priorities by: urgent first, no priority after low.
pub fn priority_rank(priority: i16) -> i16 {
    (priority + 4) % 5
}

/// In a list `$25` is the viewer.
fn issue_select(full: bool, performers: bool) -> String {
    let performers = if performers {
        ", performers(i.id) AS performers"
    } else {
        ""
    };
    let unseen = if full {
        String::new()
    } else {
        format!(", {} AS unseen", waiting::unseen("$25"))
    };
    // An assessment without a description goes by the fixed criteria, so the tray app has to know.
    let description = if full {
        "i.description"
    } else {
        "CASE WHEN i.evaluate_project THEN i.description ELSE '' END"
    };
    let stack = if full {
        ", 'stack', json_build_object('type', p.type, 'engine', p.engine, 'framework', p.framework,
                                      'languages', p.languages, 'platforms', p.platforms), 'rules', NULLIF(p.agent_rules, '')"
    } else {
        ""
    };
    let requests = if full {
        format!(", {REQUESTS_JSON} AS requests")
    } else {
        String::new()
    };
    let article = article_json();
    format!(
        "SELECT i.id, t.key || '-' || i.number AS identifier, i.number, i.title,
            {description} AS description, {STATUS_JSON} AS status, i.priority, i.light, i.requires,
            CASE WHEN a.id IS NULL THEN NULL
                 ELSE json_build_object('id', a.id, 'name', a.name, 'kind', a.kind) END AS assignee,
            json_build_object('id', c.id, 'name', c.name, 'kind', c.kind) AS creator,
            COALESCE((SELECT json_agg(json_build_object('id', l.id, 'name', l.name, 'color', l.color, 'icon', l.icon)
                                       ORDER BY lower(l.name), l.id)
                      FROM issue_labels il JOIN labels l ON l.id = il.label_id
                      WHERE il.issue_id = i.id), '[]'::json) AS labels,
            CASE WHEN p.id IS NULL THEN NULL ELSE json_build_object('id', p.id, 'name', p.name{stack}) END AS project,
            (SELECT json_build_object('id', x.id, 'identifier', xt.key || '-' || x.number, 'title', x.title,
                    'status', json_build_object('id', xs.id, 'name', xs.name,
                                                'type', xs.type, 'position', xs.position))
             FROM issues x JOIN workspaces xt ON xt.id = x.workspace_id JOIN statuses xs ON xs.id = x.status_id
             WHERE x.id = i.parent_id) AS parent,
            {CLIENT_JSON} AS client, {BLOCKED_JSON} AS blocked_by,
            (SELECT count(*) FROM issues x WHERE x.parent_id = i.id) AS child_count,
            i.due_date, i.sort_order, i.created_at, i.updated_at, i.completed_at, i.canceled_at,
            (SELECT count(*) FROM comments m WHERE m.issue_id = i.id) AS comment_count,
            {KIND} AS kind,
            CASE WHEN i.is_goal THEN (
                SELECT json_build_object('total', count(*), 'done', count(*) FILTER (WHERE st.type = 'completed'))
                FROM issues x JOIN statuses st ON st.id = x.status_id
                WHERE x.parent_id = i.id AND st.type <> 'canceled') END AS goal_progress,
            CASE WHEN i.evaluate_project THEN (
                SELECT jsonb_path_query_array(m.report, '$.scores[*].score') FROM comments m
                WHERE m.issue_id = i.id AND m.evaluation ORDER BY m.created_at DESC, m.id DESC LIMIT 1) END AS scores,
            i.question_id, i.evaluate_project, i.measure, {VIDEO_JSON} AS video, {MODEL_JSON} AS model,
            {article} AS article,
            {DEAL_JSON} AS deal,
            (SELECT tp.stage FROM telegram_posts tp WHERE tp.issue_id = i.id) AS post_stage,
            (SELECT json_build_object('id', r.id, 'schedule', json_build_object('unit', r.unit, 'every', r.every,
                    'weekdays', r.weekdays, 'startsOn', r.starts_on, 'timeZone', r.time_zone))
             FROM recurrences r WHERE r.id = i.recurrence_id) AS recurrence,
            {ISSUE_DELETES} AS deletes_at, {ROLE_JSON} AS role{performers}{unseen}{requests}
    FROM issues i
    JOIN workspaces t ON t.id = i.workspace_id
    JOIN statuses s ON s.id = i.status_id
    JOIN users c ON c.id = i.creator_id
    LEFT JOIN videos vid ON vid.issue_id = i.id
    LEFT JOIN models md ON md.issue_id = i.id
    LEFT JOIN articles ar ON ar.issue_id = i.id
    LEFT JOIN deals dl ON dl.issue_id = i.id
    LEFT JOIN video_stages vs ON vs.project_id = i.project_id AND vs.stage = vid.stage
    LEFT JOIN users a ON a.id = CASE WHEN vid.stage = 'idea' THEN i.creator_id
                                    WHEN vid.issue_id IS NOT NULL THEN vs.assignee_id
                                    WHEN md.issue_id IS NOT NULL THEN ({MODEL_JSON} -> 'assignee' ->> 'id')::uuid
                                    WHEN ar.issue_id IS NOT NULL THEN ({article} -> 'assignee' ->> 'id')::uuid
                                    WHEN dl.issue_id IS NOT NULL THEN ({DEAL_JSON} -> 'assignee' ->> 'id')::uuid
                                    ELSE i.assignee_id END
    LEFT JOIN projects p ON p.id = i.project_id"
    )
}

/// `DOM-12` or `dom-12` → (`DOM`, 12).
pub fn parse_identifier(value: &str) -> Option<(String, i32)> {
    let (key, number) = value.trim().rsplit_once('-')?;
    let key = key.to_ascii_uppercase();
    if !workspaces::valid_key(&key)
        || number.is_empty()
        || !number.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let number: i32 = number.parse().ok().filter(|n| *n > 0)?;
    Some((key, number))
}

fn normalized(value: &str) -> Option<String> {
    parse_identifier(value).map(|(key, number)| format!("{key}-{number}"))
}

/// An issue of the workspace by identifier or id.
pub async fn find_id<'c>(
    db: impl sqlx::PgExecutor<'c>,
    workspace: Uuid,
    reference: &str,
) -> R<Option<Uuid>> {
    let id = Uuid::parse_str(reference.trim()).ok();
    let identifier = parse_identifier(reference);
    if id.is_none() && identifier.is_none() {
        return Ok(None);
    }
    let found: Option<(Uuid,)> = sqlx::query_as(
        "SELECT i.id FROM issues i JOIN workspaces t ON t.id = i.workspace_id
         WHERE i.workspace_id = $1 AND (i.id = $2 OR (t.key = $3 AND i.number = $4))",
    )
    .bind(workspace)
    .bind(id)
    .bind(identifier.as_ref().map(|(key, _)| key))
    .bind(identifier.as_ref().map(|(_, number)| *number))
    .fetch_optional(db)
    .await?;
    Ok(found.map(|(id,)| id))
}

pub async fn issue_id(pool: &PgPool, workspace: Uuid, reference: &str) -> R<Uuid> {
    find_id(pool, workspace, reference)
        .await?
        .ok_or(E::NotFound(MISSING))
}

pub async fn fetch(pool: &PgPool, workspace: Uuid, id: Uuid) -> R<Issue> {
    sqlx::query_as(&format!(
        "{} WHERE i.workspace_id = $1 AND i.id = $2",
        issue_select(true, true)
    ))
    .bind(workspace)
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(E::NotFound(MISSING))
}

pub async fn children(pool: &PgPool, id: Uuid) -> R<Vec<IssueBrief>> {
    Ok(sqlx::query_as(&format!(
        "SELECT i.id, t.key || '-' || i.number AS identifier, i.title, {STATUS_JSON} AS status
         FROM issues i JOIN workspaces t ON t.id = i.workspace_id JOIN statuses s ON s.id = i.status_id
         WHERE i.parent_id = $1 {ORDER}"
    ))
    .bind(id)
    .fetch_all(pool)
    .await?)
}

/* ---------- List ---------- */

/// Query filters: repeated values of one parameter are OR, different parameters are AND.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    #[serde(default)]
    pub project: Vec<String>,
    #[serde(default)]
    pub status: Vec<String>,
    #[serde(default)]
    pub status_type: Vec<String>,
    #[serde(default)]
    pub assignee: Vec<String>,
    #[serde(default)]
    pub label: Vec<String>,
    #[serde(default)]
    pub priority: Vec<String>,
    #[serde(default)]
    pub parent: Vec<String>,
    /// Issues for this contact, through its deals too.
    pub contact: Option<Uuid>,
    pub deal: Option<Uuid>,
    pub q: Option<String>,
    pub limit: Option<String>,
    #[serde(default)]
    pub offset: u32,
    /// Agents ask for measurements by name: an app before them would take one for an ordinary issue.
    #[serde(default)]
    pub measurements: bool,
    // The tray queue only runs ordinary tasks and evaluations. Media have their own queues.
    #[serde(skip)]
    pub include_board_items: bool,
}

/// Values of an "id or name" filter, `none` included where it means "empty".
pub(crate) struct Choice {
    pub on: bool,
    pub none: bool,
    pub ids: Vec<Uuid>,
    pub names: Vec<String>,
}

pub(crate) fn choice(values: &[String], with_none: bool) -> Choice {
    let mut choice = Choice {
        on: !values.is_empty(),
        none: false,
        ids: Vec::new(),
        names: Vec::new(),
    };
    for value in values.iter().map(|value| value.trim()) {
        if with_none && value == "none" {
            choice.none = true;
        } else if let Ok(id) = Uuid::parse_str(value) {
            choice.ids.push(id);
        } else {
            choice.names.push(value.to_owned());
        }
    }
    choice
}

pub async fn query_issues(
    pool: &PgPool,
    workspace: Uuid,
    viewer: Uuid,
    filter: &Filter,
) -> R<Vec<Issue>> {
    let project = choice(&filter.project, true);
    let status = choice(&filter.status, false);
    let label = choice(&filter.label, false);
    for kind in &filter.status_type {
        if !STATUS_TYPES.contains(&kind.as_str()) {
            return Err(E::Bad("Unknown status type."));
        }
    }
    let mut no_assignee = false;
    let mut assignees = Vec::new();
    for value in filter.assignee.iter().map(|value| value.trim()) {
        match value {
            "none" => no_assignee = true,
            "me" => assignees.push(viewer),
            other => assignees.push(
                Uuid::parse_str(other)
                    .map_err(|_| E::Bad("The assignee filter takes an id, me or none."))?,
            ),
        }
    }
    let priorities = filter
        .priority
        .iter()
        .map(|value| {
            value
                .trim()
                .parse::<i16>()
                .ok()
                .filter(|p| (0..=4).contains(p))
                .ok_or(E::Bad(PRIORITY_ERROR))
        })
        .collect::<R<Vec<i16>>>()?;
    let parents: Vec<String> = filter.parent.iter().filter_map(|v| normalized(v)).collect();
    let q = filter.q.as_deref().map(str::trim).filter(|q| !q.is_empty());
    let limit = match filter.limit.as_deref() {
        None => 250,
        Some(value) => value
            .trim()
            .parse::<i64>()
            .map_err(|_| E::Bad("limit must be a number from 1 to 500."))?
            .clamp(1, 500),
    };
    let sql = format!(
        "{} WHERE i.workspace_id = $1 AND i.archived_at IS NULL AND p.archived_at IS NULL
           AND vid.imported IS NOT TRUE AND ($22 OR (vid.issue_id IS NULL AND md.issue_id IS NULL AND NOT i.is_goal))
           AND ($22 OR $24 OR NOT i.measure)
           AND ($22 OR NOT EXISTS(SELECT 1 FROM integration_orders d WHERE d.issue_id=i.id))
           AND NOT EXISTS (SELECT 1 FROM project_builds b WHERE b.issue_id = i.id)
           AND (NOT $2 OR ($3 AND i.project_id IS NULL) OR i.project_id = ANY($4)
                OR lower(p.name) IN (SELECT lower(x) FROM unnest($5::text[]) x))
           AND (NOT $6 OR s.id = ANY($7) OR lower(s.name) IN (SELECT lower(x) FROM unnest($8::text[]) x))
           AND (cardinality($9::text[]) = 0 OR s.type = ANY($9))
           AND (NOT $10 OR ($11 AND a.id IS NULL) OR a.id = ANY($12))
           AND (NOT $13 OR EXISTS (
                SELECT 1 FROM issue_labels il JOIN labels l ON l.id = il.label_id
                WHERE il.issue_id = i.id AND (l.id = ANY($14)
                      OR lower(l.name) IN (SELECT lower(x) FROM unnest($15::text[]) x))))
           AND (cardinality($16::smallint[]) = 0 OR i.priority = ANY($16))
           AND (NOT $17 OR i.parent_id IN (
                SELECT x.id FROM issues x JOIN workspaces xt ON xt.id = x.workspace_id
                WHERE x.workspace_id = $1 AND xt.key || '-' || x.number = ANY($18)))
           AND ($19::text IS NULL OR strpos(lower(i.title), lower($19)) > 0
                OR t.key || '-' || i.number = $20::text)
           AND ($26::uuid IS NULL OR i.contact_id = $26
                OR EXISTS (SELECT 1 FROM deals x WHERE x.issue_id = i.deal_id AND x.contact_id = $26))
           AND ($27::uuid IS NULL OR i.deal_id = $27)
         {ORDER} LIMIT $21 OFFSET $23",
        issue_select(false, !filter.include_board_items)
    );
    Ok(sqlx::query_as(&sql)
        .bind(workspace)
        .bind(project.on)
        .bind(project.none)
        .bind(&project.ids)
        .bind(&project.names)
        .bind(status.on)
        .bind(&status.ids)
        .bind(&status.names)
        .bind(&filter.status_type)
        .bind(!filter.assignee.is_empty())
        .bind(no_assignee)
        .bind(&assignees)
        .bind(label.on)
        .bind(&label.ids)
        .bind(&label.names)
        .bind(&priorities)
        .bind(!filter.parent.is_empty())
        .bind(&parents)
        .bind(q)
        .bind(q.and_then(normalized))
        .bind(limit)
        .bind(filter.include_board_items)
        .bind(i64::from(filter.offset))
        .bind(filter.measurements)
        .bind(viewer)
        .bind(filter.contact)
        .bind(filter.deal)
        .fetch_all(pool)
        .await?)
}

/* ---------- Writes ---------- */

/// Whom an issue is for.
#[derive(Clone, Copy, PartialEq)]
pub enum Client {
    Contact(Uuid),
    /// A deal, and through it its contact.
    Deal(Uuid),
}

impl Client {
    pub(crate) fn of(contact: Option<Uuid>, deal: Option<Uuid>) -> Option<Self> {
        contact.map(Self::Contact).or(deal.map(Self::Deal))
    }

    /// `(contact_id, deal_id)`.
    pub(crate) fn columns(client: Option<Self>) -> (Option<Uuid>, Option<Uuid>) {
        match client {
            Some(Self::Contact(id)) => (Some(id), None),
            Some(Self::Deal(id)) => (None, Some(id)),
            None => (None, None),
        }
    }
}

/// Fields to set; `None` leaves a field as it is, `Some(None)` clears it.
#[derive(Default)]
pub struct Changes {
    pub goal: bool,
    pub evaluate_project: bool,
    pub measure: bool,
    pub title: Option<String>,
    pub description: Option<String>,
    pub status_id: Option<Uuid>,
    pub priority: Option<i16>,
    pub light: Option<bool>,
    /// `insert_issue` takes them as they are: those of a recurring issue were checked when it was set up.
    pub requires: Option<Vec<String>>,
    pub assignee_id: Option<Option<Uuid>>,
    /// A role of the project's team, by its name or id.
    pub role: Option<Option<String>>,
    pub label_ids: Option<Vec<Uuid>>,
    pub project_id: Option<Option<Uuid>>,
    pub parent_id: Option<Option<Uuid>>,
    pub client: Option<Option<Client>>,
    pub blocker_ids: Option<Vec<Uuid>>,
    pub due_date: Option<Option<NaiveDate>>,
    pub sort_order: Option<f64>,
}

pub fn clean_title(title: &str) -> R<String> {
    text(title, 255, "An issue title takes 1 to 255 characters.")
}

pub fn clean_description(description: String) -> R<String> {
    if description.chars().count() > 100_000 {
        return Err(E::Bad(
            "An issue description takes up to 100,000 characters.",
        ));
    }
    Ok(description)
}

pub fn check_priority(priority: i16) -> R<i16> {
    if (0..=4).contains(&priority) {
        Ok(priority)
    } else {
        Err(E::Bad(PRIORITY_ERROR))
    }
}

/// `completed_at` is set on entering a completed status and cleared on leaving the type;
/// `canceled_at` likewise. An issue that is open again leaves the archive. A closed issue waits for no answer. `$n` is the type of the new status.
pub(crate) fn stamps(param: &str) -> String {
    format!(
        "completed_at = CASE WHEN {param} = 'completed' THEN COALESCE(completed_at, now()) END,
         canceled_at = CASE WHEN {param} = 'canceled' THEN COALESCE(canceled_at, now()) END,
         archived_at = CASE WHEN {param} IN ('completed', 'canceled') THEN archived_at END,
         question_id = CASE WHEN {param} NOT IN ('completed', 'canceled') THEN question_id END"
    )
}

pub(crate) async fn record(
    conn: &mut PgConnection,
    issue: Uuid,
    actor: Uuid,
    kind: &str,
    from: Option<String>,
    to: Option<String>,
) -> R<()> {
    sqlx::query(
        "INSERT INTO activity (issue_id, actor_id, kind, from_value, to_value) VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(issue)
    .bind(actor)
    .bind(kind)
    .bind(from)
    .bind(to)
    .execute(conn)
    .await?;
    Ok(())
}

/// Name and type of a status of the workspace.
pub(crate) async fn workspace_status(
    conn: &mut PgConnection,
    workspace: Uuid,
    id: Uuid,
) -> R<(String, String)> {
    sqlx::query_as("SELECT name, type FROM statuses WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(workspace)
        .fetch_optional(conn)
        .await?
        .ok_or(E::Bad("Choose a status of this workspace."))
}

/// Where an issue goes when nobody says where, and the type of that status.
async fn default_status(conn: &mut PgConnection, workspace: Uuid) -> R<(Uuid, String)> {
    Ok(sqlx::query_as(
        "SELECT id, type FROM statuses WHERE workspace_id = $1 AND type IN ('backlog', 'unstarted') AND agent_id IS NULL
         ORDER BY type = 'backlog' DESC, position LIMIT 1",
    )
    .bind(workspace)
    .fetch_one(conn)
    .await?)
}

pub(crate) async fn assignee_name(
    conn: &mut PgConnection,
    workspace: Uuid,
    user: Uuid,
) -> R<String> {
    if !workspaces::participant(conn, workspace, user).await? {
        return Err(E::Bad(
            "The assignee must be a member or an agent of the workspace.",
        ));
    }
    let (name,): (String,) = sqlx::query_as("SELECT name FROM users WHERE id = $1")
        .bind(user)
        .fetch_one(conn)
        .await?;
    Ok(name)
}

/// The agent whose status it is: an issue put there is its own.
async fn agent_of(conn: &mut PgConnection, status: Uuid) -> R<Option<Uuid>> {
    Ok(
        sqlx::query_scalar("SELECT agent_id FROM statuses WHERE id = $1")
            .bind(status)
            .fetch_one(conn)
            .await?,
    )
}

/// An issue goes to the status of an agent only where the agent takes it.
async fn check_taker(conn: &mut PgConnection, agent: Uuid, project: Option<Uuid>) -> R<()> {
    let takes: Option<bool> = sqlx::query_scalar("SELECT takes($1, $2)")
        .bind(project)
        .bind(agent)
        .fetch_one(conn)
        .await?;
    match takes {
        Some(true) => Ok(()),
        _ => Err(E::Bad("This agent does not take issues of the project.")),
    }
}

async fn user_name(conn: &mut PgConnection, user: Option<Uuid>) -> R<Option<String>> {
    let Some(user) = user else { return Ok(None) };
    let row: Option<(String,)> = sqlx::query_as("SELECT name FROM users WHERE id = $1")
        .bind(user)
        .fetch_optional(conn)
        .await?;
    Ok(row.map(|(name,)| name))
}

/// Names of labels of the workspace, sorted; every id must be one.
pub(crate) async fn label_names(
    conn: &mut PgConnection,
    workspace: Uuid,
    ids: &[Uuid],
) -> R<Vec<String>> {
    let names: Vec<(String,)> = sqlx::query_as(
        "SELECT name FROM labels WHERE workspace_id = $1 AND id = ANY($2) ORDER BY lower(name), id",
    )
    .bind(workspace)
    .bind(ids)
    .fetch_all(conn)
    .await?;
    if names.len() != ids.len() {
        return Err(E::Bad("Choose labels of this workspace."));
    }
    Ok(names.into_iter().map(|(name,)| name).collect())
}

pub(crate) async fn project_name(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Option<Uuid>,
) -> R<Option<String>> {
    let Some(project) = project else {
        return Ok(None);
    };
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT name FROM projects WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL",
    )
    .bind(project)
    .bind(workspace)
    .fetch_optional(conn)
    .await?;
    row.map(|(name,)| Some(name))
        .ok_or(E::Bad("Choose a project of this workspace."))
}

async fn identifier_of(conn: &mut PgConnection, issue: Option<Uuid>) -> R<Option<String>> {
    let Some(issue) = issue else { return Ok(None) };
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT t.key || '-' || i.number FROM issues i JOIN workspaces t ON t.id = i.workspace_id WHERE i.id = $1",
    )
    .bind(issue)
    .fetch_optional(conn)
    .await?;
    Ok(row.map(|(identifier,)| identifier))
}

/// The identifier of a parent of the workspace; `issue` may not be the parent or its ancestor.
async fn check_parent(
    conn: &mut PgConnection,
    workspace: Uuid,
    issue: Option<Uuid>,
    parent: Uuid,
) -> R<String> {
    let (found,): (bool,) =
        sqlx::query_as("SELECT EXISTS (SELECT 1 FROM issues WHERE id = $1 AND workspace_id = $2)")
            .bind(parent)
            .bind(workspace)
            .fetch_one(&mut *conn)
            .await?;
    if !found {
        return Err(E::Bad(PARENT_MISSING));
    }
    if let Some(issue) = issue {
        let (cycle,): (bool,) = sqlx::query_as(
            "WITH RECURSIVE up(id, parent_id) AS (
                 SELECT id, parent_id FROM issues WHERE id = $1
                 UNION
                 SELECT x.id, x.parent_id FROM issues x JOIN up ON x.id = up.parent_id)
             SELECT EXISTS (SELECT 1 FROM up WHERE id = $2)",
        )
        .bind(parent)
        .bind(issue)
        .fetch_one(&mut *conn)
        .await?;
        if cycle {
            return Err(E::Bad(
                "An issue cannot be its own parent or the parent of its ancestor.",
            ));
        }
    }
    Ok(identifier_of(conn, Some(parent)).await?.unwrap_or_default())
}

async fn blocker_ids(conn: &mut PgConnection, issue: Uuid) -> R<Vec<Uuid>> {
    Ok(sqlx::query_scalar(
        "SELECT blocker_id FROM issue_blockers WHERE issue_id = $1 ORDER BY blocker_id",
    )
    .bind(issue)
    .fetch_all(conn)
    .await?)
}

/// Identifiers of issues of the workspace by number; every id must be one.
async fn blocker_names(conn: &mut PgConnection, workspace: Uuid, ids: &[Uuid]) -> R<Vec<String>> {
    let names: Vec<String> = sqlx::query_scalar(
        "SELECT t.key || '-' || i.number FROM issues i JOIN workspaces t ON t.id = i.workspace_id
         WHERE i.workspace_id = $1 AND i.id = ANY($2) ORDER BY i.number",
    )
    .bind(workspace)
    .bind(ids)
    .fetch_all(conn)
    .await?;
    if names.len() != ids.len() {
        return Err(E::Bad(BLOCKER_MISSING));
    }
    Ok(names)
}

/// Issues that wait for each other would never start: `issue` may not be its own blocker, directly or through others.
async fn check_blockers(conn: &mut PgConnection, issue: Uuid, blockers: &[Uuid]) -> R<()> {
    let cycle: bool = sqlx::query_scalar(
        "WITH RECURSIVE up(id) AS (
             SELECT unnest($1::uuid[])
             UNION
             SELECT b.blocker_id FROM issue_blockers b JOIN up ON b.issue_id = up.id)
         SELECT EXISTS (SELECT 1 FROM up WHERE id = $2)",
    )
    .bind(blockers)
    .bind(issue)
    .fetch_one(conn)
    .await?;
    if cycle {
        return Err(E::Bad(
            "An issue cannot wait for itself or for an issue that waits for it.",
        ));
    }
    Ok(())
}

/// The issue waits for these too.
pub(crate) async fn add_blockers(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    issue: Uuid,
    ids: &[Uuid],
) -> R<()> {
    let before = blocker_ids(conn, issue).await?;
    let all = distinct([before.as_slice(), ids].concat());
    set_blockers(conn, issue, &all).await?;
    let from = joined(blocker_names(conn, workspace, &before).await?);
    let to = joined(blocker_names(conn, workspace, &all).await?);
    record(conn, issue, actor, "blockers", from, to).await
}

async fn set_blockers(conn: &mut PgConnection, issue: Uuid, ids: &[Uuid]) -> R<()> {
    sqlx::query("DELETE FROM issue_blockers WHERE issue_id = $1")
        .bind(issue)
        .execute(&mut *conn)
        .await?;
    sqlx::query("INSERT INTO issue_blockers (issue_id, blocker_id) SELECT $1, unnest($2::uuid[])")
        .bind(issue)
        .bind(ids)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// The name of the contact or the number of the deal, for the history.
pub(crate) async fn client_name(
    conn: &mut PgConnection,
    workspace: Uuid,
    client: Option<Client>,
) -> R<Option<String>> {
    match client {
        Some(Client::Contact(id)) => {
            sqlx::query_scalar("SELECT name FROM contacts WHERE id = $1 AND workspace_id = $2")
                .bind(id)
                .bind(workspace)
                .fetch_optional(conn)
                .await?
                .map(Some)
                .ok_or(E::NotFound(contacts::MISSING))
        }
        Some(Client::Deal(id)) => sqlx::query_scalar(
            "SELECT t.key || '-' || i.number FROM deals d JOIN issues i ON i.id = d.issue_id
             JOIN workspaces t ON t.id = i.workspace_id WHERE i.id = $1 AND t.id = $2",
        )
        .bind(id)
        .bind(workspace)
        .fetch_optional(conn)
        .await?
        .map(Some)
        .ok_or(E::NotFound(deals::MISSING)),
        None => Ok(None),
    }
}

async fn set_labels(conn: &mut PgConnection, issue: Uuid, ids: &[Uuid]) -> R<()> {
    sqlx::query("DELETE FROM issue_labels WHERE issue_id = $1")
        .bind(issue)
        .execute(&mut *conn)
        .await?;
    sqlx::query("INSERT INTO issue_labels (issue_id, label_id) SELECT $1, unnest($2::uuid[])")
        .bind(issue)
        .bind(ids)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

async fn label_ids(conn: &mut PgConnection, issue: Uuid) -> R<Vec<Uuid>> {
    let rows: Vec<(Uuid,)> =
        sqlx::query_as("SELECT label_id FROM issue_labels WHERE issue_id = $1 ORDER BY label_id")
            .bind(issue)
            .fetch_all(conn)
            .await?;
    Ok(rows.into_iter().map(|(id,)| id).collect())
}

fn joined(names: Vec<String>) -> Option<String> {
    (!names.is_empty()).then(|| names.join(", "))
}

pub(crate) fn distinct(mut ids: Vec<Uuid>) -> Vec<Uuid> {
    ids.sort();
    ids.dedup();
    ids
}

pub async fn create_issue(
    app: &App,
    workspace: Uuid,
    actor: Uuid,
    mut changes: Changes,
) -> R<Uuid> {
    let mut tx = app.pool.begin().await?;
    if let Some(tags) = changes.requires {
        changes.requires = Some(computers::requirements(&mut tx, workspace, tags, &[]).await?);
    }
    // Work on a deal goes to its project unless another one is named.
    if let (None, Some(Some(Client::Deal(deal)))) = (changes.project_id, changes.client) {
        changes.project_id = sqlx::query_scalar(
            "SELECT i.project_id FROM deals d JOIN issues i ON i.id = d.issue_id WHERE i.id = $1 AND i.workspace_id = $2",
        )
        .bind(deal)
        .bind(workspace)
        .fetch_optional(&mut *tx)
        .await?;
    }
    let (status, project) = (changes.status_id, changes.project_id.flatten());
    let id = insert_issue(&mut tx, workspace, actor, changes).await?;
    if let Some(status) = status
        && let Some(agent) = agent_of(&mut tx, status).await?
    {
        check_taker(&mut tx, agent, project).await?;
    }
    tx.commit().await?;
    Ok(id)
}

/// `create_issue` as a part of a bigger change.
pub(crate) async fn insert_issue(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    changes: Changes,
) -> R<Uuid> {
    insert(conn, workspace, actor, changes, true).await
}

/// The issue of an upload taken from a channel. It is not among the issues, so the plan does not count it.
pub(crate) async fn insert_imported(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    changes: Changes,
) -> R<Uuid> {
    insert(conn, workspace, actor, changes, false).await
}

async fn insert(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    changes: Changes,
    counted: bool,
) -> R<Uuid> {
    if u8::from(changes.goal) + u8::from(changes.evaluate_project) + u8::from(changes.measure) > 1 {
        return Err(E::Bad("Choose one issue type."));
    }
    let title = clean_title(changes.title.as_deref().unwrap_or(""))?;
    let description = clean_description(changes.description.unwrap_or_default())?;
    let priority = check_priority(changes.priority.unwrap_or(0))?;
    if !changes.sort_order.unwrap_or(0.0).is_finite() {
        return Err(E::Bad("Invalid issue order."));
    }
    // The workspace row lock also orders numbers of concurrent issues.
    let (number,): (i32,) = sqlx::query_as(
        "UPDATE workspaces SET issue_counter = issue_counter + 1 WHERE id = $1 RETURNING issue_counter",
    )
    .bind(workspace)
    .fetch_one(&mut *conn)
    .await?;
    if counted {
        billing::allow_issue(conn, workspace).await?;
    }
    let status_id = if changes.evaluate_project {
        if changes.project_id.flatten().is_none() {
            return Err(E::Bad("Choose a project to evaluate."));
        }
        Some(
            crate::evaluations::agent_status(
                conn,
                workspace,
                changes.project_id.flatten(),
                changes.assignee_id.flatten(),
            )
            .await?,
        )
    } else if changes.measure {
        let (project, agent) = (changes.project_id.flatten(), changes.assignee_id.flatten());
        Some(crate::measurements::ready(conn, workspace, project, agent).await?)
    } else {
        changes.status_id
    };
    let (status, kind): (Uuid, String) = match status_id {
        Some(id) => (id, workspace_status(conn, workspace, id).await?.1),
        None => default_status(conn, workspace).await?,
    };
    let assignee = match agent_of(conn, status).await? {
        Some(agent) => Some(agent),
        None => changes.assignee_id.flatten(),
    };
    if let Some(user) = assignee {
        assignee_name(conn, workspace, user).await?;
    }
    let labels = distinct(changes.label_ids.unwrap_or_default());
    label_names(conn, workspace, &labels).await?;
    let project = changes.project_id.flatten();
    project_name(conn, workspace, project).await?;
    let role = match changes.role.flatten() {
        Some(role) => Some(roles::find(conn, workspace, project, &role).await?.0),
        None => None,
    };
    let parent = changes.parent_id.flatten();
    if let Some(parent) = parent {
        check_parent(conn, workspace, None, parent).await?;
    }
    let client = changes.client.flatten();
    client_name(conn, workspace, client).await?;
    let (contact, deal) = Client::columns(client);
    let blockers = distinct(changes.blocker_ids.unwrap_or_default());
    blocker_names(conn, workspace, &blockers).await?;
    let (id,): (Uuid,) = sqlx::query_as(
        "INSERT INTO issues (workspace_id, number, title, description, status_id, priority,
                             assignee_id, creator_id, project_id, parent_id, due_date, sort_order,
                             completed_at, canceled_at, evaluate_project, is_goal, light, measure, requires, role_id,
                             contact_id, deal_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
                 COALESCE((SELECT min(sort_order) - 1 FROM issues WHERE status_id = $5), 0),
                 CASE WHEN $12 = 'completed' THEN now() END,
                 CASE WHEN $12 = 'canceled' THEN now() END, $13, $14, $15, $16, $17, $18, $19, $20)
         RETURNING id",
    )
    .bind(workspace)
    .bind(number)
    .bind(&title)
    .bind(&description)
    .bind(status)
    .bind(priority)
    .bind(assignee)
    .bind(actor)
    .bind(project)
    .bind(parent)
    .bind(changes.due_date.flatten())
    .bind(&kind)
    .bind(changes.evaluate_project)
    .bind(changes.goal)
    .bind(changes.light)
    .bind(changes.measure)
    .bind(changes.requires.unwrap_or_default())
    .bind(role)
    .bind(contact)
    .bind(deal)
    .fetch_one(&mut *conn)
    .await?;
    set_labels(conn, id, &labels).await?;
    set_blockers(conn, id, &blockers).await?;
    attachments::take_drafts(conn, workspace, id, actor, &description).await?;
    record(conn, id, actor, "created", None, None).await?;
    Ok(id)
}

/// Finished references have become an ordinary issue (`models::turn`): it goes to the status, or to the backlog.
pub(crate) async fn reopen(
    conn: &mut PgConnection,
    workspace: Uuid,
    id: Uuid,
    actor: Uuid,
    status: Option<Uuid>,
) -> R<()> {
    let from: String = sqlx::query_scalar(
        "SELECT s.name FROM issues i JOIN statuses s ON s.id = i.status_id WHERE i.id = $1",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    let status = match status {
        Some(status) => status,
        None => default_status(conn, workspace).await?.0,
    };
    let (to, kind) = workspace_status(conn, workspace, status).await?;
    sqlx::query(&format!(
        "UPDATE issues SET status_id = $2, {}, updated_at = now() WHERE id = $1",
        stamps("$3")
    ))
    .bind(id)
    .bind(status)
    .bind(kind)
    .execute(&mut *conn)
    .await?;
    record(conn, id, actor, "status", Some(from), Some(to)).await
}

#[derive(FromRow)]
struct Current {
    title: String,
    description: String,
    status_id: Uuid,
    status_name: String,
    status_type: String,
    priority: i16,
    light: Option<bool>,
    requires: Vec<String>,
    assignee_id: Option<Uuid>,
    by_agent: bool,
    role_id: Option<Uuid>,
    role_name: Option<String>,
    project_id: Option<Uuid>,
    parent_id: Option<Uuid>,
    contact_id: Option<Uuid>,
    deal_id: Option<Uuid>,
    due_date: Option<NaiveDate>,
    sort_order: f64,
    /// A video or a 3D model.
    staged: bool,
    is_deal: bool,
}

async fn by_app(conn: &mut PgConnection, user: Uuid) -> R<bool> {
    Ok(
        sqlx::query_scalar("SELECT kind = 'app' FROM users WHERE id = $1")
            .bind(user)
            .fetch_one(conn)
            .await?,
    )
}

/// Applies the changes and logs one activity row per changed field.
pub async fn update_issue(
    app: &App,
    workspace: Uuid,
    actor: Uuid,
    id: Uuid,
    changes: Changes,
) -> R<()> {
    let mut tx = app.pool.begin().await?;
    apply_changes(&mut tx, workspace, actor, id, changes).await?;
    tx.commit().await?;
    Ok(())
}

/// `update_issue` within a transaction of the caller, so a batch of issues commits at once.
pub(crate) async fn apply_changes(
    tx: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    id: Uuid,
    changes: Changes,
) -> R<()> {
    if changes.goal {
        return Err(E::Bad(
            "A goal can be chosen only when the issue is created.",
        ));
    }
    if changes.measure {
        return Err(E::Bad(
            "A measurement can be chosen only when the issue is created.",
        ));
    }
    if changes.evaluate_project {
        return Err(E::Bad(
            "A project evaluation can be chosen only when the issue is created.",
        ));
    }
    let current: Current = sqlx::query_as(
        "SELECT i.title, i.description, i.status_id, s.name AS status_name,
                s.type AS status_type, i.priority, i.light, i.requires, i.assignee_id, i.project_id, i.parent_id,
                i.contact_id, i.deal_id, i.due_date, i.sort_order, i.role_id,
                EXISTS (SELECT 1 FROM deals x WHERE x.issue_id = i.id) AS is_deal,
                EXISTS (SELECT 1 FROM users u WHERE u.id = i.assignee_id AND u.kind = 'app') AS by_agent,
                (SELECT t.name FROM team(i.workspace_id, i.project_id) t
                 WHERE COALESCE(t.base_id, t.id) = i.role_id) AS role_name,
                EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = i.id)
                    OR EXISTS (SELECT 1 FROM project_builds b WHERE b.issue_id = i.id)
                    OR EXISTS (SELECT 1 FROM integration_orders d WHERE d.issue_id = i.id)
                    OR EXISTS (SELECT 1 FROM articles ar WHERE ar.issue_id = i.id)
                    OR EXISTS (SELECT 1 FROM deals dl WHERE dl.issue_id = i.id)
                    OR EXISTS (SELECT 1 FROM models md WHERE md.issue_id = i.id) AS staged
         FROM issues i JOIN statuses s ON s.id = i.status_id
         WHERE i.id = $1 AND i.workspace_id = $2 FOR UPDATE OF i",
    )
    .bind(id)
    .bind(workspace)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::NotFound(MISSING))?;
    if current.staged {
        let moved = changes.status_id.is_some_and(|id| id != current.status_id);
        let elsewhere = changes
            .project_id
            .is_some_and(|id| id != current.project_id);
        let given = changes.assignee_id.flatten().is_some()
            || changes.role.as_ref().is_some_and(Option::is_some);
        if moved || elsewhere || given {
            return Err(E::Bad(
                "The stages of the work set the status, assignee and project of this issue.",
            ));
        }
        // Agents take these by their stages, where nothing looks at blockers.
        if changes
            .blocker_ids
            .as_ref()
            .is_some_and(|ids| !ids.is_empty())
        {
            return Err(E::Bad(
                "Only an ordinary issue can wait for another one. Agents take videos, 3D models, articles, deals and project builds by their stages.",
            ));
        }
    }
    let mut log: Vec<(&str, Option<String>, Option<String>)> = Vec::new();

    let title = match changes.title {
        Some(title) => clean_title(&title)?,
        None => current.title.clone(),
    };
    if title != current.title {
        log.push(("title", Some(current.title.clone()), Some(title.clone())));
    }
    let description = match changes.description {
        Some(description) => clean_description(description)?,
        None => current.description.clone(),
    };
    // Descriptions can be long: the entry only says that it changed.
    if description != current.description {
        log.push(("description", None, None));
    }
    let moved = match changes.status_id {
        Some(status) if by_app(tx, actor).await? => Some(settled(tx, id, status).await?),
        moved => moved,
    };
    let (status, kind) = match moved {
        Some(status) if status != current.status_id => {
            let (name, kind) = workspace_status(tx, workspace, status).await?;
            log.push(("status", Some(current.status_name.clone()), Some(name)));
            (status, kind)
        }
        _ => (current.status_id, current.status_type.clone()),
    };
    let priority = check_priority(changes.priority.unwrap_or(current.priority))?;
    if priority != current.priority {
        log.push((
            "priority",
            Some(current.priority.to_string()),
            Some(priority.to_string()),
        ));
    }
    let light = changes.light.or(current.light);
    if light != current.light {
        let shown = |light: bool| if light { "light" } else { "usual" }.to_owned();
        log.push(("light", current.light.map(shown), light.map(shown)));
    }
    let requires = match changes.requires {
        Some(tags) => computers::requirements(tx, workspace, tags, &current.requires).await?,
        None => current.requires.clone(),
    };
    if requires != current.requires {
        log.push((
            "requires",
            joined(current.requires),
            joined(requires.clone()),
        ));
    }
    let project = changes.project_id.unwrap_or(current.project_id);
    let role = match &changes.role {
        Some(Some(role)) => Some(roles::find(tx, workspace, project, role).await?),
        Some(None) => None,
        // The other project may have no such role.
        None => match current.role_id {
            Some(role) if project != current.project_id => {
                roles::find(tx, workspace, project, &role.to_string())
                    .await
                    .ok()
            }
            role => role.zip(current.role_name.clone()),
        },
    };
    let (role, role_name) = role.unzip();
    let given = role.is_some() && role != current.role_id;
    if role != current.role_id {
        log.push(("role", current.role_name.clone(), role_name));
    }
    let taker = match status == current.status_id {
        true => None,
        false => agent_of(tx, status).await?,
    };
    if let Some(agent) = taker {
        check_taker(tx, agent, project).await?;
    }
    let assignee = match changes.assignee_id {
        _ if taker.is_some() => taker,
        Some(assignee) => assignee,
        // The agent before did it in another role or as the lead; a person keeps the issue.
        None if given && current.by_agent => None,
        None => current.assignee_id,
    };
    if assignee != current.assignee_id {
        let to = match assignee {
            Some(user) => Some(assignee_name(tx, workspace, user).await?),
            None => None,
        };
        let from = user_name(tx, current.assignee_id).await?;
        log.push(("assignee", from, to));
    }
    if let Some(ids) = changes.label_ids {
        let ids = distinct(ids);
        let before = label_ids(tx, id).await?;
        if ids != before {
            let to = label_names(tx, workspace, &ids).await?;
            let from = label_names(tx, workspace, &before).await?;
            set_labels(tx, id, &ids).await?;
            log.push(("labels", joined(from), joined(to)));
        }
    }
    if project != current.project_id {
        let to = project_name(tx, workspace, project).await?;
        // It may be archived, unlike the one the issue goes to.
        let from = sqlx::query_scalar("SELECT name FROM projects WHERE id = $1")
            .bind(current.project_id)
            .fetch_optional(&mut *tx)
            .await?;
        log.push(("project", from, to));
    }
    let parent = changes.parent_id.unwrap_or(current.parent_id);
    if parent != current.parent_id {
        let to = match parent {
            Some(parent) => Some(check_parent(tx, workspace, Some(id), parent).await?),
            None => None,
        };
        let from = identifier_of(tx, current.parent_id).await?;
        log.push(("parent", from, to));
    }
    let before = Client::of(current.contact_id, current.deal_id);
    let client = changes.client.unwrap_or(before);
    if client != before {
        if current.is_deal {
            return Err(E::Bad("A deal has a contact of its own."));
        }
        let to = client_name(tx, workspace, client).await?;
        let from = client_name(tx, workspace, before).await?;
        log.push(("client", from, to));
    }
    let (contact, deal) = Client::columns(client);
    if let Some(ids) = changes.blocker_ids {
        let ids = distinct(ids);
        let before = blocker_ids(tx, id).await?;
        if ids != before {
            let to = blocker_names(tx, workspace, &ids).await?;
            check_blockers(tx, id, &ids).await?;
            let from = blocker_names(tx, workspace, &before).await?;
            set_blockers(tx, id, &ids).await?;
            log.push(("blockers", joined(from), joined(to)));
        }
    }
    let due_date = changes.due_date.unwrap_or(current.due_date);
    if due_date != current.due_date {
        log.push((
            "due_date",
            current.due_date.map(|d| d.to_string()),
            due_date.map(|d| d.to_string()),
        ));
    }
    let sort_order = changes.sort_order.unwrap_or(current.sort_order);
    if !sort_order.is_finite() {
        return Err(E::Bad("Invalid issue order."));
    }
    if log.is_empty() && sort_order == current.sort_order {
        return Ok(());
    }
    sqlx::query(&format!(
        "UPDATE issues SET title = $2, description = $3, status_id = $4, priority = $5,
                assignee_id = $6, project_id = $7, parent_id = $8, due_date = $9, sort_order = $10,
                light = $12, requires = $13, role_id = $14, contact_id = $15, deal_id = $16, {}, updated_at = now()
         WHERE id = $1",
        stamps("$11")
    ))
    .bind(id)
    .bind(&title)
    .bind(&description)
    .bind(status)
    .bind(priority)
    .bind(assignee)
    .bind(project)
    .bind(parent)
    .bind(due_date)
    .bind(sort_order)
    .bind(&kind)
    .bind(light)
    .bind(&requires)
    .bind(role)
    .bind(contact)
    .bind(deal)
    .execute(&mut *tx)
    .await?;
    // A person who moves the issue on has decided what the agent asked about.
    if status != current.status_id {
        sqlx::query(
            "UPDATE issues SET question_id = NULL WHERE id = $1 AND question_id IS NOT NULL
               AND EXISTS (SELECT 1 FROM users WHERE id = $2 AND kind = 'human')",
        )
        .bind(id)
        .bind(actor)
        .execute(&mut *tx)
        .await?;
    }
    for (field, from, to) in log {
        record(tx, id, actor, field, from, to).await?;
    }
    Ok(())
}

/// Issues of a status that changed its type follow the new type.
pub async fn stamp_status(conn: &mut PgConnection, status: Uuid, kind: &str) -> R<()> {
    sqlx::query(&format!(
        "UPDATE issues SET {} WHERE status_id = $1",
        stamps("$2")
    ))
    .bind(status)
    .bind(kind)
    .execute(conn)
    .await?;
    Ok(())
}

/// Moves every issue of a status being deleted to another status.
pub async fn move_status(
    conn: &mut PgConnection,
    from: &Status,
    to: &Status,
    actor: Uuid,
) -> R<()> {
    let moved: Vec<(Uuid,)> = sqlx::query_as(&format!(
        "UPDATE issues SET status_id = $2, {}, updated_at = now() WHERE status_id = $1 RETURNING id",
        stamps("$3")
    ))
    .bind(from.id)
    .bind(to.id)
    .bind(&to.kind)
    .fetch_all(&mut *conn)
    .await?;
    for (issue,) in moved {
        record(
            conn,
            issue,
            actor,
            "status",
            Some(from.name.clone()),
            Some(to.name.clone()),
        )
        .await?;
    }
    Ok(())
}

/// A removed member or a disabled agent leaves its issues, the recurring ones too, and the stages of videos and models
/// without an assignee.
pub async fn unassign(conn: &mut PgConnection, workspace: Uuid, user: Uuid, actor: Uuid) -> R<()> {
    sqlx::query(
        "UPDATE video_stages SET assignee_id = NULL WHERE assignee_id = $2
           AND project_id IN (SELECT id FROM projects WHERE workspace_id = $1)",
    )
    .bind(workspace)
    .bind(user)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "UPDATE recurrences SET assignee_id = NULL WHERE workspace_id = $1 AND assignee_id = $2",
    )
    .bind(workspace)
    .bind(user)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "UPDATE deals SET owner_id = NULL WHERE owner_id = $2
           AND issue_id IN (SELECT id FROM issues WHERE workspace_id = $1)",
    )
    .bind(workspace)
    .bind(user)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "UPDATE deal_forms SET owner_id = NULL WHERE owner_id = $2
           AND project_id IN (SELECT id FROM projects WHERE workspace_id = $1)",
    )
    .bind(workspace)
    .bind(user)
    .execute(&mut *conn)
    .await?;
    roles::forget(conn, workspace, user).await?;
    sqlx::query("UPDATE models SET performer_id = NULL WHERE performer_id = $1")
        .bind(user)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "UPDATE model_parts SET assignee_id = NULL WHERE assignee_id = $1 AND done_at IS NULL",
    )
    .bind(user)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "WITH changed AS (
             UPDATE issues SET assignee_id = NULL, updated_at = now()
             WHERE workspace_id = $1 AND assignee_id = $2 RETURNING id)
         INSERT INTO activity (issue_id, actor_id, kind, from_value)
         SELECT id, $3, 'assignee', (SELECT name FROM users WHERE id = $2) FROM changed",
    )
    .bind(workspace)
    .bind(user)
    .bind(actor)
    .execute(&mut *conn)
    .await?;
    crate::models::rehand(conn, workspace, actor, None).await?;
    articles::rehand(conn, workspace, actor).await
}

/// The stage of an issue goes to another agent: what the one before asked needs no answer, and the tray app sees a change.
pub(crate) async fn reassigned(
    conn: &mut PgConnection,
    issue: Uuid,
    actor: Uuid,
    from: Option<Uuid>,
    to: Uuid,
) -> R<()> {
    sqlx::query("UPDATE issues SET question_id = NULL, updated_at = now() WHERE id = $1")
        .bind(issue)
        .execute(&mut *conn)
        .await?;
    let from = user_name(conn, from).await?;
    let to = user_name(conn, Some(to)).await?;
    record(conn, issue, actor, "assignee", from, to).await
}

/* ---------- Handlers ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueInput {
    #[serde(default)]
    goal: bool,
    #[serde(default)]
    evaluate_project: bool,
    #[serde(default)]
    measure: bool,
    title: Option<String>,
    #[serde(default, deserialize_with = "present")]
    description: Option<Option<String>>,
    status_id: Option<Uuid>,
    #[serde(default, deserialize_with = "present")]
    priority: Option<Option<i16>>,
    light: Option<bool>,
    /// Systems and tags of computers; replace the whole set.
    #[serde(default, deserialize_with = "present")]
    requires: Option<Option<Vec<String>>>,
    #[serde(default, deserialize_with = "present")]
    assignee_id: Option<Option<Uuid>>,
    /// A role of the project's team, by its name or id.
    #[serde(default, deserialize_with = "present")]
    role: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    label_ids: Option<Option<Vec<Uuid>>>,
    #[serde(default, deserialize_with = "present")]
    project_id: Option<Option<Uuid>>,
    /// An id or an identifier.
    #[serde(default, deserialize_with = "present")]
    parent_id: Option<Option<String>>,
    /// Whom it is for: a contact, or a deal by its id or identifier. `null` in either takes the client off.
    #[serde(default, deserialize_with = "present")]
    contact_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "present")]
    deal_id: Option<Option<String>>,
    /// Ids or identifiers; replace the whole set.
    #[serde(default, deserialize_with = "present")]
    blocked_by_ids: Option<Option<Vec<String>>>,
    #[serde(default, deserialize_with = "present")]
    due_date: Option<Option<NaiveDate>>,
    sort_order: Option<f64>,
}

/// Blockers by ids or identifiers.
pub async fn find_blockers(pool: &PgPool, workspace: Uuid, references: &[String]) -> R<Vec<Uuid>> {
    let mut ids = Vec::new();
    for reference in references {
        ids.push(
            find_id(pool, workspace, reference)
                .await?
                .ok_or(E::Bad(BLOCKER_MISSING))?,
        );
    }
    Ok(ids)
}

/// Whom an issue is for by the two fields that say it.
pub(crate) async fn find_client(
    pool: &PgPool,
    workspace: Uuid,
    contact: Option<Option<Uuid>>,
    deal: Option<Option<String>>,
) -> R<Option<Option<Client>>> {
    Ok(match (contact, deal) {
        (Some(Some(_)), Some(Some(_))) => {
            return Err(E::Bad(
                "Name a contact or a deal: with a deal the issue is for its contact.",
            ));
        }
        (Some(Some(contact)), _) => Some(Some(Client::Contact(contact))),
        (_, Some(Some(deal))) => Some(Some(Client::Deal(
            find_id(pool, workspace, &deal)
                .await?
                .ok_or(E::NotFound(deals::MISSING))?,
        ))),
        (None, None) => None,
        _ => Some(None),
    })
}

async fn changes(pool: &PgPool, workspace: Uuid, input: IssueInput) -> R<Changes> {
    let parent_id = match input.parent_id {
        Some(Some(reference)) => Some(Some(
            find_id(pool, workspace, &reference)
                .await?
                .ok_or(E::Bad(PARENT_MISSING))?,
        )),
        Some(None) => Some(None),
        None => None,
    };
    let blocker_ids = match input.blocked_by_ids {
        Some(references) => {
            Some(find_blockers(pool, workspace, &references.unwrap_or_default()).await?)
        }
        None => None,
    };
    let client = find_client(pool, workspace, input.contact_id, input.deal_id).await?;
    Ok(Changes {
        goal: input.goal,
        evaluate_project: input.evaluate_project,
        measure: input.measure,
        title: input.title,
        description: input.description.map(Option::unwrap_or_default),
        status_id: input.status_id,
        priority: input.priority.map(|p| p.unwrap_or(0)),
        light: input.light,
        requires: input.requires.map(Option::unwrap_or_default),
        assignee_id: input.assignee_id,
        role: input.role,
        label_ids: input.label_ids.map(Option::unwrap_or_default),
        project_id: input.project_id,
        parent_id,
        client,
        blocker_ids,
        due_date: input.due_date,
        sort_order: input.sort_order,
    })
}

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(mut filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    filter.include_board_items = ws.role != Role::App || viewer.assistant();
    let issues = query_issues(&app.pool, ws.id, viewer.id, &filter).await?;
    Ok(Json(json!({"issues": issues})))
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<IssueInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let changes = changes(&app.pool, ws.id, input).await?;
    let id = create_issue(&app, ws.id, viewer.id, changes).await?;
    Ok(Json(json!({"issue": fetch(&app.pool, ws.id, id).await?})))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issue_id(&app.pool, ws.id, &identifier).await?;
    Ok(Json(json!({
        "issue": fetch(&app.pool, ws.id, id).await?,
        "children": children(&app.pool, id).await?,
    })))
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<IssueInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issue_id(&app.pool, ws.id, &identifier).await?;
    let changes = changes(&app.pool, ws.id, input).await?;
    update_issue(&app, ws.id, viewer.id, id, changes).await?;
    Ok(Json(json!({"issue": fetch(&app.pool, ws.id, id).await?})))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    delete_issue(&mut tx, &ws, viewer.id, id).await?;
    tx.commit().await?;
    // In the background: the issue is gone already.
    tokio::spawn(storage::sweep(app));
    Ok(StatusCode::NO_CONTENT)
}

/// Deletes the issue within a transaction of the caller; its files leave the storage with `storage::sweep`.
async fn delete_issue(tx: &mut PgConnection, ws: &Ws, actor: Uuid, id: Uuid) -> R<()> {
    if sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS (SELECT 1 FROM project_builds WHERE issue_id = $1)",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?
    {
        return Err(E::Conflict(
            "The issue that creates a project can be deleted only with the project.",
        ));
    }
    let model: Option<(Option<Uuid>, Option<Uuid>, bool)> = sqlx::query_as(
        "SELECT build_id, set_id, is_set FROM models WHERE issue_id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    let (build, set, is_set) = model.unwrap_or_default();
    if build.is_some() || set.is_some() || is_set {
        ws.human()?;
    }
    if is_set
        && sqlx::query_scalar::<_, bool>("SELECT EXISTS (SELECT 1 FROM models WHERE set_id = $1)")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?
    {
        return Err(E::Conflict(
            "The models use the set's reference. Delete them one by one first.",
        ));
    }
    videos::exclude_uploads(tx, &[id]).await?;
    sqlx::query("DELETE FROM issues WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if let Some(build) = build {
        crate::builds::resume(tx, build, actor).await?;
    }
    if let Some(set) = set {
        crate::models::sync_set(tx, set, actor).await?;
    }
    Ok(())
}

/// The most changes one batch takes: as many as one page of the list.
const BATCH_LIMIT: usize = 500;

#[derive(Deserialize)]
pub struct BatchUpdate {
    identifier: String,
    #[serde(flatten)]
    input: IssueInput,
}

#[derive(Deserialize)]
pub struct BatchInput {
    #[serde(default)]
    update: Vec<BatchUpdate>,
    /// Identifiers.
    #[serde(default)]
    delete: Vec<String>,
}

/// One failed change of a batch: the others stand.
#[derive(Serialize)]
pub struct BatchFailure {
    identifier: String,
    code: &'static str,
    message: &'static str,
}

/// Many changes and deletions in one transaction, so lists and agents get one event. Each issue has a savepoint
/// of its own: one that fails rolls back alone and is reported in `failed`.
pub async fn batch(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<BatchInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if input.update.len() + input.delete.len() > BATCH_LIMIT {
        return Err(E::Bad("One request can change up to 500 issues."));
    }
    let mut failed = Vec::new();
    let mut fail = |identifier: String, error: E| {
        let (_, code, message) = error.parts();
        failed.push(BatchFailure {
            identifier,
            code,
            message,
        });
    };
    let mut tx = app.pool.begin().await?;
    let mut updated = Vec::new();
    for BatchUpdate { identifier, input } in input.update {
        let id = match issue_id(&app.pool, ws.id, &identifier).await {
            Ok(id) => id,
            Err(error) => {
                fail(identifier, error);
                continue;
            }
        };
        let changes = match changes(&app.pool, ws.id, input).await {
            Ok(changes) => changes,
            Err(error) => {
                fail(identifier, error);
                continue;
            }
        };
        let mut savepoint = Connection::begin(&mut *tx).await?;
        match apply_changes(&mut savepoint, ws.id, viewer.id, id, changes).await {
            Ok(()) => {
                savepoint.commit().await?;
                updated.push(id);
            }
            Err(error) => fail(identifier, error),
        }
    }
    let mut deleted = false;
    for identifier in input.delete {
        let id = match issue_id(&app.pool, ws.id, &identifier).await {
            Ok(id) => id,
            Err(error) => {
                fail(identifier, error);
                continue;
            }
        };
        let mut savepoint = Connection::begin(&mut *tx).await?;
        match delete_issue(&mut savepoint, &ws, viewer.id, id).await {
            Ok(()) => {
                savepoint.commit().await?;
                updated.retain(|kept| *kept != id);
                deleted = true;
            }
            Err(error) => fail(identifier, error),
        }
    }
    tx.commit().await?;
    if deleted {
        tokio::spawn(storage::sweep(app.clone()));
    }
    let mut issues = Vec::new();
    for id in updated {
        issues.push(fetch(&app.pool, ws.id, id).await?);
    }
    Ok(Json(json!({"issues": issues, "failed": failed})))
}

#[derive(Deserialize)]
pub struct LabelName {
    name: String,
}

pub async fn label_add(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<LabelName>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issue_id(&app.pool, ws.id, &identifier).await?;
    let mut ids = {
        let mut conn = app.pool.acquire().await?;
        let label = labels::find_or_create(&mut conn, ws.id, &input.name).await?;
        let mut ids = label_ids(&mut conn, id).await?;
        ids.push(label.id);
        ids
    };
    ids.sort();
    let changes = Changes {
        label_ids: Some(ids),
        ..Changes::default()
    };
    update_issue(&app, ws.id, viewer.id, id, changes).await?;
    Ok(Json(json!({"issue": fetch(&app.pool, ws.id, id).await?})))
}

pub async fn label_remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier, label)): P<(String, String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issue_id(&app.pool, ws.id, &identifier).await?;
    let mut ids = label_ids(&mut *app.pool.acquire().await?, id).await?;
    ids.retain(|l| *l != label);
    let changes = Changes {
        label_ids: Some(ids),
        ..Changes::default()
    };
    update_issue(&app, ws.id, viewer.id, id, changes).await?;
    Ok(Json(json!({"issue": fetch(&app.pool, ws.id, id).await?})))
}

/// The question needs no answer any more. The issue itself does not change: no activity, same `updated_at`.
pub async fn question_remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issue_id(&app.pool, ws.id, &identifier).await?;
    sqlx::query("UPDATE issues SET question_id = NULL WHERE id = $1 AND question_id IS NOT NULL")
        .bind(id)
        .execute(&app.pool)
        .await?;
    Ok(Json(json!({"issue": fetch(&app.pool, ws.id, id).await?})))
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    id: Uuid,
    #[sqlx(json)]
    actor: User,
    created_at: DateTime<Utc>,
    kind: String,
    from: Option<String>,
    to: Option<String>,
}

pub async fn activity(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = issue_id(&app.pool, ws.id, &identifier).await?;
    let activity: Vec<Activity> = sqlx::query_as(
        "SELECT a.id, json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS actor,
                a.created_at, a.kind, a.from_value AS \"from\", a.to_value AS \"to\"
         FROM activity a JOIN users u ON u.id = a.actor_id
         WHERE a.issue_id = $1 ORDER BY a.created_at, a.seq",
    )
    .bind(id)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"activity": activity})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifiers_ignore_letter_case() {
        assert_eq!(parse_identifier("dom-12"), Some(("DOM".into(), 12)));
        assert_eq!(parse_identifier(" DOM-012 "), Some(("DOM".into(), 12)));
        assert_eq!(parse_identifier("A1-3"), Some(("A1".into(), 3)));
        for bad in [
            "DOM",
            "DOM-",
            "DOM-0",
            "DOM-+1",
            "DOM-1a",
            "-1",
            "1D-1",
            "DOM-99999999999",
        ] {
            assert_eq!(parse_identifier(bad), None, "{bad}");
        }
        assert_eq!(normalized("dom-7").as_deref(), Some("DOM-7"));
    }

    #[test]
    fn no_priority_sorts_after_low() {
        let mut priorities = vec![0, 4, 2, 1, 3];
        priorities.sort_by_key(|p| priority_rank(*p));
        assert_eq!(priorities, [1, 2, 3, 4, 0]);
        assert!(ORDER.contains("(i.priority + 4) % 5"));
    }

    #[test]
    fn filters_split_ids_names_and_none() {
        let id = Uuid::new_v4();
        let values = vec![id.to_string(), "none".into(), " Domovoi ".into()];
        let projects = choice(&values, true);
        assert!(projects.on && projects.none);
        assert_eq!(projects.ids, [id]);
        assert_eq!(projects.names, ["Domovoi"]);
        let statuses = choice(&values, false);
        assert!(!statuses.none);
        assert_eq!(statuses.names, ["none", "Domovoi"]);
        assert!(!choice(&[], true).on);
    }

    #[test]
    fn titles_and_priorities_are_checked() {
        assert!(clean_title(&"я".repeat(255)).is_ok());
        assert!(clean_title(&"я".repeat(256)).is_err());
        assert!(clean_title("  ").is_err());
        assert!(clean_description("я".repeat(100_000)).is_ok());
        assert!(clean_description("я".repeat(100_001)).is_err());
        assert!(check_priority(4).is_ok());
        assert!(check_priority(5).is_err());
        assert!(check_priority(-1).is_err());
    }
}
