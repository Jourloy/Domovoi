//! Comments of issues and the feed agents read new ones from.

use crate::{
    App, E, J, P, Q, R, User,
    articles::article_json,
    auth::{Role, Viewer, Ws, access},
    deals::DEAL_JSON,
    issues::{self, ProjectRef, STATUS_JSON, choice},
    mentions,
    models::MODEL_JSON,
    statuses::Status,
    videos::{StageMark, VIDEO_JSON},
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

const MISSING: &str = "Comment not found.";
const FEED_LIMIT: i64 = 200;

#[derive(Debug, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: Uuid,
    pub issue_id: Uuid,
    pub parent_id: Option<Uuid>,
    #[sqlx(json)]
    pub author: User,
    pub body: String,
    pub evaluation: bool,
    pub report: Option<Value>,
    pub retry: bool,
    /// The enabled agents called in the body: filled by `with_mentions`.
    #[sqlx(skip)]
    pub mentions: Vec<User>,
    pub created_at: DateTime<Utc>,
    pub edited_at: Option<DateTime<Utc>>,
}

const COMMENT_SELECT: &str = "SELECT m.id, m.issue_id, m.parent_id,
        json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS author,
        m.body, m.evaluation, m.report, m.retry, m.created_at, m.edited_at
    FROM comments m JOIN users u ON u.id = m.author_id";

/// What an agent's comment asks of people.
#[derive(Clone, Copy, PartialEq)]
pub enum Ask {
    Nothing,
    Answer,
    /// Only to start the run that has stopped again.
    Retry,
}

impl From<bool> for Ask {
    fn from(question: bool) -> Self {
        if question {
            Self::Answer
        } else {
            Self::Nothing
        }
    }
}

pub fn clean_body(body: &str) -> R<String> {
    crate::text(body, 50_000, "A comment takes 1 to 50,000 characters.")
}

/// Finds whom the comments, all of one workspace, call.
async fn with_mentions<'c>(
    db: impl sqlx::PgExecutor<'c>,
    workspace: Uuid,
    comments: impl Iterator<Item = &mut Comment>,
) -> R<()> {
    let agents: Vec<User> = sqlx::query_as(
        "SELECT id, name, kind FROM users
         WHERE workspace_id = $1 AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(workspace)
    .fetch_all(db)
    .await?;
    for comment in comments {
        comment.mentions = mentions::find(&comment.body, &agents);
    }
    Ok(())
}

pub async fn of_issue(pool: &PgPool, workspace: Uuid, issue: Uuid) -> R<Vec<Comment>> {
    let mut comments: Vec<Comment> = sqlx::query_as(&format!(
        "{COMMENT_SELECT} WHERE m.issue_id = $1 ORDER BY m.created_at, m.id"
    ))
    .bind(issue)
    .fetch_all(pool)
    .await?;
    with_mentions(pool, workspace, comments.iter_mut()).await?;
    Ok(comments)
}

async fn one(conn: &mut PgConnection, workspace: Uuid, id: Uuid) -> R<Comment> {
    let mut comment: Comment = sqlx::query_as(&format!("{COMMENT_SELECT} WHERE m.id = $1"))
        .bind(id)
        .fetch_one(&mut *conn)
        .await?;
    with_mentions(conn, workspace, std::iter::once(&mut comment)).await?;
    Ok(comment)
}

/// Only a mention or a reply in an agent's thread answers a question. Team discussion leaves
/// the issue revision alone so it cannot resume a failed run or invalidate an assessment.
pub async fn add(
    app: &App,
    workspace: Uuid,
    issue: Uuid,
    author: Uuid,
    body: &str,
    parent: Option<Uuid>,
    ask: Ask,
) -> R<Comment> {
    let mut tx = app.pool.begin().await?;
    let id = insert(&mut tx, issue, author, body, parent, ask).await?;
    let comment = one(&mut tx, workspace, id).await?;
    // An assistant speaks for the owner.
    if comment.author.kind != "app" {
        sqlx::query(
            "UPDATE issues SET updated_at = now(), question_id = NULL
             WHERE id = $1 AND ($2 OR EXISTS (
                 SELECT 1 FROM comments m JOIN users u ON u.id = m.author_id
                 WHERE m.id = $3 AND u.kind = 'app' AND u.disabled_at IS NULL
             ))",
        )
        .bind(issue)
        .bind(!comment.mentions.is_empty())
        .bind(comment.parent_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(comment)
}

/// Stage changes update the issue themselves. An agent can also leave a question here.
pub(crate) async fn insert(
    conn: &mut PgConnection,
    issue: Uuid,
    author: Uuid,
    body: &str,
    parent: Option<Uuid>,
    ask: Ask,
) -> R<Uuid> {
    let body = clean_body(body)?;
    let parent = match parent {
        None => None,
        Some(parent) => {
            let root: Option<(Uuid,)> = sqlx::query_as(
                "SELECT COALESCE(parent_id, id) FROM comments WHERE id = $1 AND issue_id = $2",
            )
            .bind(parent)
            .bind(issue)
            .fetch_optional(&mut *conn)
            .await?;
            Some(
                root.ok_or(E::Bad("The comment you are replying to was not found."))?
                    .0,
            )
        }
    };
    let (id,): (Uuid,) = sqlx::query_as(
        "INSERT INTO comments (issue_id, parent_id, author_id, body, retry) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(issue)
    .bind(parent)
    .bind(author)
    .bind(&body)
    .bind(ask == Ask::Retry)
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query(
        "UPDATE issues SET updated_at = now(), question_id = CASE WHEN $3 THEN $4 ELSE question_id END
         WHERE id = $1 AND (SELECT kind FROM users WHERE id = $2) = 'app'",
    )
    .bind(issue)
    .bind(author)
    .bind(ask != Ask::Nothing)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    Ok(id)
}

/// The author of a comment of the workspace.
async fn author(pool: &PgPool, workspace: Uuid, id: Uuid) -> R<Uuid> {
    let row: Option<(Uuid,)> = sqlx::query_as(
        "SELECT m.author_id FROM comments m JOIN issues i ON i.id = m.issue_id
         WHERE m.id = $1 AND i.workspace_id = $2",
    )
    .bind(id)
    .bind(workspace)
    .fetch_optional(pool)
    .await?;
    row.map(|(author,)| author).ok_or(E::NotFound(MISSING))
}

/// Only the author edits a comment.
pub async fn edit(app: &App, ws: &Ws, viewer: Uuid, id: Uuid, body: &str) -> R<Comment> {
    if author(&app.pool, ws.id, id).await? != viewer {
        return Err(E::Forbidden);
    }
    sqlx::query("UPDATE comments SET body = $2, report = NULL, edited_at = now() WHERE id = $1")
        .bind(id)
        .bind(clean_body(body)?)
        .execute(&app.pool)
        .await?;
    one(&mut *app.pool.acquire().await?, ws.id, id).await
}

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    Ok(Json(
        json!({"comments": of_issue(&app.pool, ws.id, issue).await?}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentInput {
    body: String,
    parent_id: Option<Uuid>,
    #[serde(default)]
    question: bool,
    #[serde(default)]
    retry: bool,
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<CommentInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let issue = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let comment = add(
        &app,
        ws.id,
        issue,
        viewer.id,
        &input.body,
        input.parent_id,
        if input.question && input.retry {
            Ask::Retry
        } else {
            input.question.into()
        },
    )
    .await?;
    Ok(Json(json!({"comment": comment})))
}

#[derive(Deserialize)]
pub struct BodyInput {
    body: String,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<BodyInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let comment = edit(&app, &ws, viewer.id, id, &input.body).await?;
    Ok(Json(json!({"comment": comment})))
}

/// The author or an owner; replies go with their root.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if author(&app.pool, ws.id, id).await? != viewer.id && ws.role != Role::Owner {
        return Err(E::Forbidden);
    }
    sqlx::query("DELETE FROM comments WHERE id = $1")
        .bind(id)
        .execute(&app.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- Feed ---------- */

#[derive(Debug, Serialize, Deserialize)]
pub struct FeedParent {
    pub id: Uuid,
    pub author: User,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FeedIssue {
    #[serde(rename = "evaluateProject")]
    pub evaluate_project: bool,
    pub light: Option<bool>,
    pub identifier: String,
    pub title: String,
    pub status: Status,
    pub project: Option<ProjectRef>,
    /// Only for a video.
    pub video: Option<StageMark>,
    /// Only for a 3D model.
    pub model: Option<StageMark>,
    pub article: Option<StageMark>,
    /// Only for a deal.
    pub deal: Option<StageMark>,
    pub build: Option<StageMark>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct FeedItem {
    #[sqlx(flatten)]
    #[serde(flatten)]
    pub comment: Comment,
    #[sqlx(json(nullable))]
    pub parent: Option<FeedParent>,
    #[sqlx(json)]
    pub issue: FeedIssue,
}

#[derive(Deserialize)]
pub struct FeedQuery {
    since: Option<String>,
    #[serde(default)]
    project: Vec<String>,
}

/// Comments newer than `since`, oldest first, at most 200.
pub async fn feed(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(query): Q<FeedQuery>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let since = match query.since.as_deref().map(str::trim) {
        None | Some("") => None,
        Some(value) => Some(
            DateTime::parse_from_rfc3339(value)
                .map_err(|_| E::Bad("since must be a time in the RFC 3339 format."))?
                .with_timezone(&Utc),
        ),
    };
    let project = choice(&query.project, true);
    let article = article_json();
    let mut comments: Vec<FeedItem> = sqlx::query_as(&format!(
        "SELECT m.id, m.issue_id, m.parent_id,
                json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS author,
                m.body, m.evaluation, m.report, m.retry, m.created_at, m.edited_at,
                CASE WHEN pm.id IS NULL THEN NULL ELSE json_build_object('id', pm.id, 'author',
                     json_build_object('id', pu.id, 'name', pu.name, 'kind', pu.kind)) END AS parent,
                json_build_object('identifier', t.key || '-' || i.number, 'title', i.title,
                     'status', {STATUS_JSON}, 'evaluateProject', i.evaluate_project, 'light', i.light,
                     'project', CASE WHEN p.id IS NULL THEN NULL
                                     ELSE json_build_object('id', p.id, 'name', p.name) END,
                     'video', {VIDEO_JSON}, 'model', {MODEL_JSON}, 'article', {article}, 'deal', {DEAL_JSON}, 'build',
                     (SELECT json_build_object('stage', b.stage, 'stageAt', b.stage_at, 'assignee',
                          CASE WHEN u.id IS NULL THEN NULL ELSE json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END)
                      FROM project_builds b LEFT JOIN users u ON u.id = b.assignee_id WHERE b.issue_id = i.id)) AS issue
         FROM comments m
         JOIN users u ON u.id = m.author_id
         JOIN issues i ON i.id = m.issue_id
         JOIN workspaces t ON t.id = i.workspace_id
         JOIN statuses s ON s.id = i.status_id
         LEFT JOIN projects p ON p.id = i.project_id
         LEFT JOIN comments pm ON pm.id = m.parent_id
         LEFT JOIN users pu ON pu.id = pm.author_id
         WHERE i.workspace_id = $1 AND ($2::timestamptz IS NULL OR m.created_at > $2)
           AND (NOT $3 OR ($4 AND i.project_id IS NULL) OR i.project_id = ANY($5)
                OR lower(p.name) IN (SELECT lower(x) FROM unnest($6::text[]) x))
         ORDER BY m.created_at, m.id LIMIT {FEED_LIMIT}"
    ))
    .bind(ws.id)
    .bind(since)
    .bind(project.on)
    .bind(project.none)
    .bind(&project.ids)
    .bind(&project.names)
    .fetch_all(&app.pool)
    .await?;
    with_mentions(
        &app.pool,
        ws.id,
        comments.iter_mut().map(|item| &mut item.comment),
    )
    .await?;
    Ok(Json(json!({"comments": comments})))
}
