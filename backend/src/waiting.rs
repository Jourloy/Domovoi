//! What waits for a person ("Waiting for you" on the site): the number beside a project in the menu. The bot in `telegram.rs`
//! writes about the same things. Next to it goes the number of finished issues the person has not opened yet.

use crate::{
    App, J, P, R,
    articles::{HELD, article_json},
    auth::{Viewer, access},
    comments::{self, Ask},
    deals::DEAL_JSON,
    issues,
    models::MODEL_JSON,
    videos::VIDEO_JSON,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

/// The same rules as `waitsFor`, `modelWaitsFor` and `dealWaitsFor` of the site, as a query to put into a larger one. `person` is the one
/// it waits for, NULL stands for everyone in the workspace.
pub(crate) fn asks() -> String {
    format!(
        "SELECT i.id AS issue_id, 'question' AS kind, c.id AS about, c.created_at AS at, NULL::uuid AS person,
                u.name AS agent
         FROM issues i JOIN comments c ON c.id = i.question_id JOIN users u ON u.id = c.author_id
         UNION ALL
         SELECT i.id, 'build', i.id, b.stage_at, i.creator_id, ''
         FROM project_builds b JOIN issues i ON i.id = b.issue_id
         WHERE b.stage IN ('analysis_review', 'references_review') AND i.question_id IS NULL
         UNION ALL
         SELECT i.id, CASE WHEN x.stage = 'idea' THEN 'idea' WHEN x.is_reference THEN 'reference' ELSE 'model' END, i.id, x.stage_at,
                ({MODEL_JSON} -> 'assignee' ->> 'id')::uuid, ''
         FROM models x JOIN issues i ON i.id = x.issue_id
         WHERE x.stage NOT IN ('assets', 'saved') AND i.question_id IS NULL
         UNION ALL
         SELECT i.id, CASE ar.stage WHEN 'idea' THEN 'idea' ELSE 'article' END, i.id, ar.stage_at,
                ({} -> 'assignee' ->> 'id')::uuid, ''
         FROM articles ar JOIN issues i ON i.id = ar.issue_id
         WHERE ar.stage <> 'published' AND i.question_id IS NULL AND NOT (ar.stage = 'publication' AND NOT {HELD})
         UNION ALL
         SELECT i.id, 'deal', i.id, x.stage_at, ({DEAL_JSON} -> 'assignee' ->> 'id')::uuid, ''
         FROM deals x JOIN issues i ON i.id = x.issue_id
         WHERE x.stage IN ('new', 'sorted') AND i.question_id IS NULL
         UNION ALL
         SELECT i.id, 'client', i.id, x.remind_at, x.owner_id, ''
         FROM deals x JOIN issues i ON i.id = x.issue_id
         WHERE x.remind_at <= now() AND i.question_id IS NULL
         UNION ALL
         SELECT i.id, CASE x.stage WHEN 'idea' THEN 'idea' ELSE 'video' END, i.id, x.stage_at,
                CASE x.stage WHEN 'idea' THEN i.creator_id ELSE ({VIDEO_JSON} -> 'assignee' ->> 'id')::uuid END, ''
         FROM videos x JOIN issues i ON i.id = x.issue_id
         WHERE x.stage <> 'published' AND NOT x.imported AND i.question_id IS NULL
           -- Planned on YouTube: it comes out by itself.
           AND NOT (x.stage = 'publication' AND (
               SELECT bool_and(b.published_at IS NOT NULL OR y.scheduled_at IS NOT NULL)
                      AND bool_or(y.scheduled_at IS NOT NULL)
               FROM video_posts b LEFT JOIN youtube_uploads y
                    ON y.channel_id = b.channel_id AND y.video_id = b.youtube_id
               WHERE b.issue_id = i.id) IS TRUE)",
        article_json()
    )
}

/// Whether somebody else has finished the issue `i` with the status `s` since the person last opened it. Finished is
/// completed, or handed to people: the path of the issue leads to the status, and no agent takes it from there.
/// Videos, models, articles, deals and builds are left out: a person accepts those on their own pages.
pub(crate) fn unseen(person: &str) -> String {
    format!(
        "(i.question_id IS NULL
          AND (s.type = 'completed' OR {})
          AND NOT EXISTS (SELECT 1 FROM videos x WHERE x.issue_id = i.id)
          AND NOT EXISTS (SELECT 1 FROM models x WHERE x.issue_id = i.id)
          AND NOT EXISTS (SELECT 1 FROM articles x WHERE x.issue_id = i.id)
          AND NOT EXISTS (SELECT 1 FROM deals x WHERE x.issue_id = i.id)
          AND NOT EXISTS (SELECT 1 FROM project_builds x WHERE x.issue_id = i.id)
          AND EXISTS (
              SELECT 1 FROM members m
              CROSS JOIN LATERAL (SELECT v.actor_id, v.created_at FROM activity v
                                  WHERE v.issue_id = i.id AND v.kind = 'status'
                                  ORDER BY v.created_at DESC, v.seq DESC LIMIT 1) v
              LEFT JOIN issue_views w ON w.issue_id = i.id AND w.user_id = m.user_id
              WHERE m.workspace_id = i.workspace_id AND m.user_id = {person} AND v.actor_id <> m.user_id
                AND v.created_at > GREATEST(m.joined_at, w.seen_at)))",
        handed()
    )
}

/// Whether the path has brought the issue `i` with the status `s` to people: it leads there, and no agent takes it from there.
pub(crate) fn handed() -> &'static str {
    "(s.type = 'started' AND (
          SELECT bool_or(w.to_id = s.id) AND NOT bool_or(w.status_id = s.id
                     AND step_agent(w.kind, i.workspace_id, i.project_id) IS NOT NULL) FROM workflow_steps w
          WHERE w.workspace_id = i.workspace_id) IS TRUE)"
}

/// The person has opened the issue. It changes something only for a finished one they have not seen.
pub async fn seen(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    mark(&app, ws.id, viewer.id, &[id]).await
}

#[derive(Deserialize)]
pub struct SeenInput {
    ids: Vec<Uuid>,
}

/// The person needs no look at these: the same as opening each of them. Ids that are not of the workspace are skipped.
pub async fn seen_many(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<SeenInput>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    mark(&app, ws.id, viewer.id, &input.ids).await
}

async fn mark(app: &App, workspace: Uuid, person: Uuid, ids: &[Uuid]) -> R<StatusCode> {
    let changed = sqlx::query(&format!(
        "INSERT INTO issue_views (issue_id, user_id)
         SELECT i.id, $2 FROM issues i JOIN statuses s ON s.id = i.status_id
         WHERE i.workspace_id = $3 AND i.id = ANY($1) AND {}
         ON CONFLICT (issue_id, user_id) DO UPDATE SET seen_at = now()",
        unseen("$2")
    ))
    .bind(ids)
    .bind(person)
    .bind(workspace)
    .execute(&app.pool)
    .await?;
    if changed.rows_affected() > 0 {
        // The mark goes away on their other screens too.
        sqlx::query("SELECT pg_notify('changes', $1)")
            .bind(workspace.to_string())
            .execute(&app.pool)
            .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// How many issues of each project wait for the person, how many of them have a section of their own in the menu, and
/// how many are finished and not seen; projects and sections without any are not listed.
pub async fn projects(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let (counts, sections): (Value, Value) = sqlx::query_as(&format!(
        "SELECT COALESCE(jsonb_object_agg(project_id, issues), '{{}}'::jsonb),
                COALESCE(jsonb_object_agg(project_id, sections) FILTER (WHERE sections IS NOT NULL), '{{}}'::jsonb)
         FROM (SELECT project_id, sum(issues) AS issues,
                      jsonb_object_agg(section, issues) FILTER (WHERE section IS NOT NULL) AS sections
               FROM (SELECT i.project_id, count(DISTINCT i.id) AS issues,
                            CASE WHEN v.issue_id IS NOT NULL THEN 'videos' WHEN m.is_reference THEN 'references'
                                 WHEN m.issue_id IS NOT NULL THEN 'models'
                                 WHEN EXISTS (SELECT 1 FROM articles x WHERE x.issue_id = i.id) THEN 'articles'
                                 WHEN EXISTS (SELECT 1 FROM deals x WHERE x.issue_id = i.id) THEN 'deals' END AS section
                     FROM ({}) a JOIN issues i ON i.id = a.issue_id JOIN projects p ON p.id = i.project_id
                     LEFT JOIN videos v ON v.issue_id = i.id LEFT JOIN models m ON m.issue_id = i.id
                     WHERE i.workspace_id = $1 AND (a.person IS NULL OR a.person = $2)
                       AND i.archived_at IS NULL AND p.archived_at IS NULL
                     GROUP BY 1, 3) x
               GROUP BY project_id) y",
        asks()
    ))
    .bind(ws.id)
    .bind(viewer.id)
    .fetch_one(&app.pool)
    .await?;
    let done: Value = sqlx::query_scalar(&format!(
        "SELECT COALESCE(jsonb_object_agg(project_id, issues), '{{}}'::jsonb) FROM (
             SELECT i.project_id, count(*) AS issues
             FROM issues i JOIN statuses s ON s.id = i.status_id JOIN projects p ON p.id = i.project_id
             WHERE i.workspace_id = $1 AND i.archived_at IS NULL AND p.archived_at IS NULL AND {}
             GROUP BY i.project_id) x",
        unseen("$2")
    ))
    .bind(ws.id)
    .bind(viewer.id)
    .fetch_one(&app.pool)
    .await?;
    Ok(Json(
        json!({ "projects": counts, "sections": sections, "done": done }),
    ))
}

/// An issue whose agent has stopped by itself and only waits to be started again.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Stopped {
    id: Uuid,
    identifier: String,
    title: String,
    project_id: Option<Uuid>,
    agent_id: Uuid,
    #[serde(skip)]
    comment_id: Uuid,
    body: String,
    at: DateTime<Utc>,
}

/// Those of agents that are turned off are left out: nobody would answer there.
async fn stopped_in(pool: &PgPool, workspace: Uuid) -> R<Vec<Stopped>> {
    Ok(sqlx::query_as(
        "SELECT i.id, t.key || '-' || i.number AS identifier, i.title, i.project_id, u.id AS agent_id,
                c.id AS comment_id, c.body, c.created_at AS at
         FROM issues i JOIN workspaces t ON t.id = i.workspace_id
         JOIN comments c ON c.id = i.question_id JOIN users u ON u.id = c.author_id
         LEFT JOIN projects p ON p.id = i.project_id
         WHERE i.workspace_id = $1 AND c.retry AND u.disabled_at IS NULL
           AND i.archived_at IS NULL AND p.archived_at IS NULL
         ORDER BY c.created_at DESC, c.id",
    )
    .bind(workspace)
    .fetch_all(pool)
    .await?)
}

pub async fn stopped(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    Ok(Json(json!({"issues": stopped_in(&app.pool, ws.id).await?})))
}

#[derive(Deserialize)]
pub struct RetryInput {
    ids: Vec<Uuid>,
}

/// Answers the agents of these issues for the person, as a reply under each comment would: the tray app needs no more to
/// go on. Issues that have not stopped, or have been started again already, are skipped.
pub async fn retry(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<RetryInput>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    for issue in stopped_in(&app.pool, ws.id).await? {
        if !input.ids.contains(&issue.id) {
            continue;
        }
        // One transaction each: the feed goes by the time of a comment, so many must not share it.
        comments::add(
            &app,
            ws.id,
            issue.id,
            viewer.id,
            "Try again: go on from where you stopped.",
            Some(issue.comment_id),
            Ask::Nothing,
        )
        .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
