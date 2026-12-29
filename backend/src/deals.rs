//! Deals with clients ("Deals" in `docs/api.md`): issues that go through fixed stages instead of statuses. A request from
//! the form of a site (`deal_forms.rs`) begins as `new`: an agent sorts it out, and from there on a person leads the deal.
//! Who sorts requests out says the team, through `deal_hand` in the database.

use crate::{
    App, E, J, P, Q, R, User,
    archive::ISSUE_DELETES,
    auth::{Role, Viewer, Ws, access},
    contacts,
    issues::{self, Changes, ProjectRef, choice},
    present,
    videos::{follow_to, touch},
};
use axum::{Json, extract::State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

pub(crate) const MISSING: &str = "Deal not found.";
const LIST_LIMIT: i64 = 500;

/// Where a deal is, as the issue `i` of a query shows it, and whom it waits for.
pub(crate) const DEAL_JSON: &str =
    "(SELECT json_build_object('stage', d.stage, 'stageAt', d.stage_at, 'assignee',
        (SELECT json_build_object('id', du.id, 'name', du.name, 'kind', du.kind) FROM users du WHERE du.id =
            COALESCE(CASE d.stage WHEN 'new' THEN (SELECT h.agent FROM deal_hand(d.issue_id) h) END, d.owner_id)))
      FROM deals d WHERE d.issue_id = i.id)";

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Deal {
    id: Uuid,
    identifier: String,
    title: String,
    /// What the client wants, in the words of whoever has sorted the request out. Empty in a list.
    description: String,
    #[sqlx(json)]
    project: ProjectRef,
    stage: String,
    stage_at: DateTime<Utc>,
    /// Whoever it waits for: the agent that sorts it out, then its owner.
    #[sqlx(json(nullable))]
    assignee: Option<User>,
    #[sqlx(json(nullable))]
    owner: Option<User>,
    /// When to write to the client again.
    remind_at: Option<DateTime<Utc>>,
    /// `{value, currency}`.
    amount: Option<Value>,
    /// `{id, name, organization, email}`.
    contact: Option<Value>,
    /// What came from the form, word for word. Only in a single deal.
    request: Option<Value>,
    #[sqlx(json)]
    creator: User,
    /// The role in which the agent sorts it out, and the model the owner wants for that.
    role: Option<Value>,
    agent_model: Option<String>,
    question_id: Option<Uuid>,
    comment_count: i64,
    conversation_count: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    deletes_at: Option<DateTime<Utc>>,
}

/// With `$1` for the workspace.
fn select(full: bool) -> String {
    let long = |value: &'static str, empty: &'static str| if full { value } else { empty };
    format!(
        "SELECT i.id, t.key || '-' || i.number AS identifier, i.title, {} AS description,
                json_build_object('id', p.id, 'name', p.name) AS project, d.stage, d.stage_at, d.remind_at,
                CASE WHEN d.amount IS NOT NULL THEN jsonb_build_object('value', trim_scale(d.amount),
                     'currency', d.currency) END AS amount,
                {DEAL_JSON} -> 'assignee' AS assignee,
                CASE WHEN o.id IS NOT NULL THEN json_build_object('id', o.id, 'name', o.name, 'kind', o.kind) END AS owner,
                CASE WHEN k.id IS NOT NULL THEN jsonb_build_object('id', k.id, 'name', k.name,
                     'organization', k.organization, 'email', k.email) END AS contact,
                {} AS request,
                json_build_object('id', c.id, 'name', c.name, 'kind', c.kind) AS creator,
                CASE WHEN h.role IS NOT NULL THEN jsonb_build_object('id', h.role) END AS role, h.model AS agent_model,
                i.question_id, (SELECT count(*) FROM comments x WHERE x.issue_id = i.id) AS comment_count,
                (SELECT count(*) FROM conversations x WHERE x.deal_id = i.id) AS conversation_count,
                i.created_at, i.updated_at, {ISSUE_DELETES} AS deletes_at
         FROM deals d
         JOIN issues i ON i.id = d.issue_id
         JOIN workspaces t ON t.id = i.workspace_id
         JOIN projects p ON p.id = i.project_id
         JOIN users c ON c.id = i.creator_id
         LEFT JOIN users o ON o.id = d.owner_id
         LEFT JOIN contacts k ON k.id = d.contact_id
         LEFT JOIN LATERAL deal_hand(i.id) h ON d.stage = 'new'
         WHERE i.workspace_id = $1",
        long("i.description", "''"),
        long("d.request", "NULL::jsonb"),
    )
}

async fn answer(app: &App, ws: &Ws, id: Uuid) -> R<Json<Value>> {
    let deal: Deal = sqlx::query_as(&format!("{} AND i.id = $2", select(true)))
        .bind(ws.id)
        .bind(id)
        .fetch_optional(&app.pool)
        .await?
        .ok_or(E::NotFound(MISSING))?;
    Ok(Json(json!({"deal": deal})))
}

#[derive(Deserialize)]
pub struct Filter {
    #[serde(default)]
    project: Vec<String>,
    #[serde(default)]
    stage: Vec<String>,
    contact: Option<Uuid>,
}

/// Those that have waited longest first; the closed ones are the first to be cut off.
pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let project = choice(&filter.project, false);
    let deals: Vec<Deal> = sqlx::query_as(&format!(
        "SELECT * FROM ({} AND i.archived_at IS NULL AND p.archived_at IS NULL
           AND (NOT $2 OR p.id = ANY($3) OR lower(p.name) IN (SELECT lower(x) FROM unnest($4::text[]) x))
           AND (cardinality($5::text[]) = 0 OR d.stage = ANY($5)) AND ($6::uuid IS NULL OR d.contact_id = $6)
         ORDER BY d.stage IN ('won', 'lost'), d.stage_at DESC LIMIT {LIST_LIMIT}) found ORDER BY stage_at, id",
        select(false)
    ))
    .bind(ws.id)
    .bind(project.on)
    .bind(&project.ids)
    .bind(&project.names)
    .bind(&filter.stage)
    .bind(filter.contact)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"deals": deals})))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = deal_id(&app, &ws, &identifier).await?;
    answer(&app, &ws, id).await
}

async fn deal_id(app: &App, ws: &Ws, identifier: &str) -> R<Uuid> {
    issues::find_id(&app.pool, ws.id, identifier)
        .await?
        .ok_or(E::NotFound(MISSING))
}

async fn check_contact(conn: &mut PgConnection, workspace: Uuid, id: Option<Uuid>) -> R<()> {
    let known: bool = sqlx::query_scalar(
        "SELECT $1::uuid IS NULL OR EXISTS (SELECT 1 FROM contacts WHERE id = $1 AND workspace_id = $2)",
    )
    .bind(id)
    .bind(workspace)
    .fetch_one(conn)
    .await?;
    known.then_some(()).ok_or(E::NotFound(contacts::MISSING))
}

pub(crate) async fn check_owner(
    conn: &mut PgConnection,
    workspace: Uuid,
    id: Option<Uuid>,
) -> R<()> {
    let known: bool = sqlx::query_scalar(
        "SELECT $1::uuid IS NULL OR EXISTS (SELECT 1 FROM members WHERE user_id = $1 AND workspace_id = $2)",
    )
    .bind(id)
    .bind(workspace)
    .fetch_one(conn)
    .await?;
    known
        .then_some(())
        .ok_or(E::Bad("A person of this workspace leads a deal."))
}

/// What a deal begins with, besides the issue itself.
pub(crate) struct Start {
    pub stage: &'static str,
    pub contact: Option<Uuid>,
    pub owner: Option<Uuid>,
    pub request: Option<Value>,
}

pub(crate) async fn insert(
    conn: &mut PgConnection,
    workspace: Uuid,
    actor: Uuid,
    (project, title, description): (Uuid, String, String),
    start: Start,
) -> R<Uuid> {
    let changes = Changes {
        title: Some(title),
        description: Some(description),
        project_id: Some(Some(project)),
        ..Changes::default()
    };
    let id = issues::insert_issue(conn, workspace, actor, changes).await?;
    sqlx::query(
        "INSERT INTO deals (issue_id, stage, contact_id, owner_id, request) VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(start.stage)
    .bind(start.contact)
    .bind(start.owner)
    .bind(start.request)
    .execute(&mut *conn)
    .await?;
    Ok(id)
}

/// What a deal is worth.
#[derive(Deserialize)]
pub struct Amount {
    value: f64,
    currency: String,
}

async fn set_amount(conn: &mut PgConnection, id: Uuid, amount: Option<Amount>) -> R<()> {
    let (value, currency) = match amount {
        Some(Amount { value, currency }) => {
            let known = currency.len() == 3 && currency.bytes().all(|b| b.is_ascii_uppercase());
            if !(0.0..=999_999_999_999.0).contains(&value) || !known {
                return Err(E::Bad(
                    "The amount is a number from 0 to 999,999,999,999 with a currency code like USD.",
                ));
            }
            (Some(value), Some(currency))
        }
        None => (None, None),
    };
    sqlx::query("UPDATE deals SET amount = $2::float8, currency = $3 WHERE issue_id = $1")
        .bind(id)
        .bind(value)
        .bind(currency)
        .execute(conn)
        .await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInput {
    project_id: Uuid,
    title: String,
    #[serde(default)]
    description: String,
    contact_id: Option<Uuid>,
    amount: Option<Amount>,
}

/// Whoever writes a deal down has sorted it out already. A person leads their own; what an agent has written down waits
/// for a person to take it.
pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<CreateInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let person = ws.role != Role::App;
    let mut tx = app.pool.begin().await?;
    check_contact(&mut tx, ws.id, input.contact_id).await?;
    let start = Start {
        stage: "sorted",
        contact: input.contact_id,
        owner: person.then_some(viewer.id),
        request: None,
    };
    let what = (input.project_id, input.title, input.description);
    let id = insert(&mut tx, ws.id, viewer.id, what, start).await?;
    set_amount(&mut tx, id, input.amount).await?;
    if person {
        move_to(&mut tx, id, viewer.id, "sorted", "talks").await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

async fn move_to(conn: &mut PgConnection, id: Uuid, actor: Uuid, from: &str, stage: &str) -> R<()> {
    let types: &[&str] = match stage {
        "new" | "sorted" => &["backlog", "unstarted"],
        "talks" | "offer" => &["started", "unstarted"],
        "won" => &["completed"],
        "lost" => &["canceled"],
        _ => return Err(E::Bad("Unknown stage of a deal.")),
    };
    // A deal nobody leads any more needs no reminder.
    sqlx::query(
        "UPDATE deals SET stage = $2, stage_at = now(),
                remind_at = CASE WHEN $2 IN ('talks', 'offer') THEN remind_at END
         WHERE issue_id = $1",
    )
    .bind(id)
    .bind(stage)
    .execute(&mut *conn)
    .await?;
    follow_to(conn, id, actor, (from, stage), types).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchInput {
    title: Option<String>,
    description: Option<String>,
    #[serde(default, deserialize_with = "present")]
    contact_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "present")]
    owner_id: Option<Option<Uuid>>,
    #[serde(default, deserialize_with = "present")]
    remind_at: Option<Option<DateTime<Utc>>>,
    #[serde(default, deserialize_with = "present")]
    amount: Option<Option<Amount>>,
    stage: Option<String>,
}

/// A person moves a deal as they like. An agent only hands on a request it has been given to sort out.
pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<PatchInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = deal_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let (now, agent): (String, Option<Uuid>) = sqlx::query_as(
        "SELECT d.stage, (SELECT h.agent FROM deal_hand(d.issue_id) h) FROM deals d WHERE d.issue_id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::NotFound(MISSING))?;
    if ws.role == Role::App {
        if input.owner_id.is_some() {
            return Err(E::Forbidden);
        }
        if let Some(stage) = &input.stage
            && (now != "new" || stage != "sorted" || agent != Some(viewer.id))
        {
            return Err(E::Conflict(
                "An agent only sorts out a new request it was given. A person moves the deal on from there.",
            ));
        }
    }
    let changes = Changes {
        title: input.title,
        description: input.description,
        ..Changes::default()
    };
    issues::apply_changes(&mut tx, ws.id, viewer.id, id, changes).await?;
    if let Some(contact) = input.contact_id {
        check_contact(&mut tx, ws.id, contact).await?;
        sqlx::query("UPDATE deals SET contact_id = $2 WHERE issue_id = $1")
            .bind(id)
            .bind(contact)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(owner) = input.owner_id {
        check_owner(&mut tx, ws.id, owner).await?;
        sqlx::query("UPDATE deals SET owner_id = $2 WHERE issue_id = $1")
            .bind(id)
            .bind(owner)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(amount) = input.amount {
        set_amount(&mut tx, id, amount).await?;
    }
    match input.stage {
        Some(stage) if stage != now => move_to(&mut tx, id, viewer.id, &now, &stage).await?,
        _ => touch(&mut tx, id).await?,
    }
    if let Some(at) = input.remind_at {
        let set = sqlx::query(
            "UPDATE deals SET remind_at = $2 WHERE issue_id = $1 AND ($2 IS NULL OR stage IN ('talks', 'offer'))",
        )
        .bind(id)
        .bind(at)
        .execute(&mut *tx)
        .await?;
        if set.rows_affected() == 0 {
            return Err(E::Bad("A reminder needs a deal in talks or with an offer."));
        }
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// We have written to the client: a reminder that has come has done its work. A letter from before that day does not count.
pub(crate) async fn written(conn: &mut PgConnection, message: Uuid) -> R<()> {
    sqlx::query(
        "UPDATE deals d SET remind_at = NULL
         FROM messages m JOIN conversations c ON c.id = m.conversation_id
         WHERE m.id = $1 AND d.issue_id = c.deal_id AND m.direction = 'out' AND m.status IN ('sent', 'delivered', 'read')
           AND d.remind_at <= now() AND m.sent_at >= d.remind_at - interval '9 hours'",
    )
    .bind(message)
    .execute(conn)
    .await?;
    Ok(())
}

/// Tells the open pages of the site about the reminders that have come since the last look a minute ago: nothing else has
/// changed, so nothing else tells them.
pub async fn remind(app: &App) {
    let told = sqlx::query(
        "SELECT pg_notify('changes', x.id) FROM (
             SELECT DISTINCT i.workspace_id::text AS id FROM deals d JOIN issues i ON i.id = d.issue_id
             WHERE d.remind_at <= now() AND d.remind_at > now() - interval '90 seconds') x",
    )
    .execute(&app.pool)
    .await;
    if let Err(error) = told {
        tracing::error!(%error, "telling about reminders");
    }
}
