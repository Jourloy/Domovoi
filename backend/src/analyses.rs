//! One-off research. Only the tray holding the current stage's lease can append a section.
use crate::{
    App, E, J, P, Q, R, archive, attachments,
    auth::{Role, Viewer, access},
    computers, projects, storage, text,
};
use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
pub enum MarketMode {
    #[serde(rename = "market")]
    Market,
}

#[derive(Deserialize, Serialize)]
pub enum DecisionMode {
    #[serde(rename = "decision")]
    Decision,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketSource {
    market_id: Uuid,
    niche: u8,
    // Always take the evidence from the finished report in this workspace.
    #[serde(skip_deserializing)]
    context: Value,
}

#[derive(Deserialize, Serialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Brief {
    Decision {
        mode: DecisionMode,
        #[serde(rename = "projectId")]
        project_id: Uuid,
        change: String,
        #[serde(default)]
        current: String,
        #[serde(default)]
        focus: String,
        #[serde(skip_deserializing, rename = "type")]
        kind: String,
        #[serde(skip_deserializing)]
        project: Value,
    },
    Market {
        mode: MarketMode,
        #[serde(rename = "type")]
        kind: String,
        topic: String,
        #[serde(default)]
        platform: String,
        #[serde(default)]
        focus: String,
    },
    Idea {
        #[serde(rename = "type")]
        kind: String,
        name: String,
        idea: String,
        focus: String,
        #[serde(default)]
        domain: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        source: Option<MarketSource>,
    },
}

#[derive(Deserialize)]
pub struct Create {
    #[serde(default, rename = "attachmentIds")]
    attachment_ids: Vec<Uuid>,
    /// The agent for every stage; none lets any enabled agent take each stage.
    #[serde(default, rename = "agentId")]
    agent_id: Option<Uuid>,
    #[serde(flatten)]
    brief: Brief,
}

const MAX_TEXT: usize = 20_000;

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(Create {
        mut brief,
        attachment_ids,
        agent_id,
    }): J<Create>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    if attachment_ids.len() > 10 {
        return Err(E::Bad("An analysis can have up to 10 files."));
    }
    let (stage, kind, focus) = match &mut brief {
        Brief::Decision {
            project_id,
            change,
            current,
            focus,
            kind,
            project,
            ..
        } => {
            *change = text(
                change,
                MAX_TEXT,
                "Describe the change in up to 20,000 characters.",
            )?;
            *current = current.trim().to_owned();
            if current.chars().count() > MAX_TEXT {
                return Err(E::Bad(
                    "Shorten the description of the current version to 20,000 characters.",
                ));
            }
            // Pin the same project context for every stage, even after edits or deletion.
            (*kind, *project) = sqlx::query_as(
                "SELECT coalesce(type,'other'), jsonb_build_object('name',name,'description',description,
                    'state',state,'platforms',platforms,'engine',engine,'framework',framework,'languages',languages)
                 FROM projects WHERE workspace_id = $1 AND id = $2 AND archived_at IS NULL",
            )
            .bind(ws.id)
            .bind(*project_id)
            .fetch_optional(&app.pool)
            .await?
            .ok_or(E::Bad("Choose a project of this workspace."))?;
            ("context", kind, focus)
        }
        Brief::Market {
            kind,
            topic,
            platform,
            focus,
            ..
        } => {
            *topic = text(topic, 120, "Enter a topic, up to 120 characters.")?;
            *platform = platform.trim().to_owned();
            if platform.chars().count() > 120 {
                return Err(E::Bad("Shorten the platform name to 120 characters."));
            }
            ("landscape", kind, focus)
        }
        Brief::Idea {
            kind,
            name,
            idea,
            domain,
            focus,
            ..
        } => {
            *name = text(name, 120, "Enter a name, up to 120 characters.")?;
            *idea = text(
                idea,
                MAX_TEXT,
                "Describe the idea in up to 20,000 characters.",
            )?;
            *domain = domain.trim().to_owned();
            if domain.len() > 63
                || domain.starts_with('-')
                || domain.ends_with('-')
                || !domain
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            {
                return Err(E::Bad(
                    "A domain takes up to 63 Latin letters, digits or hyphens, without the top-level domain.",
                ));
            }
            ("naming", kind, focus)
        }
    };
    *focus = focus.trim().to_owned();
    if focus.chars().count() > MAX_TEXT {
        return Err(E::Bad("Shorten the details to 20,000 characters."));
    }
    if !projects::TYPES.contains(&kind.as_str()) {
        return Err(E::Bad("Choose a product type."));
    }
    let mut tx = app.pool.begin().await?;
    if let Some(agent) = agent_id {
        chosen(&mut tx, ws.id, agent).await?;
    }
    if let Brief::Idea {
        source: Some(source),
        kind,
        ..
    } = &mut brief
    {
        source.context = sqlx::query_scalar(
            "SELECT jsonb_build_object('topic', brief->'topic', 'platform', brief->'platform',
                'audience', sections#>'{landscape,audience}', 'gap', sections#>'{landscape,gap}',
                'direction', sections#>'{opportunities,directions}' -> $4::int)
             FROM idea_analyses WHERE workspace_id = $1 AND id = $2 AND stage = 'done'
                AND brief->>'mode' = 'market' AND brief->>'type' = $3
                AND (sections#>'{opportunities,directions}' -> $4::int) IS NOT NULL FOR KEY SHARE",
        )
        .bind(ws.id)
        .bind(source.market_id)
        .bind(&*kind)
        .bind(i32::from(source.niche))
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(E::Bad(
            "Choose a niche from a finished report on this market.",
        ))?;
    }
    let id: Uuid = sqlx::query_scalar("INSERT INTO idea_analyses (workspace_id, created_by, brief, stage, assignee_id) VALUES ($1,$2,$3,$4,$5) RETURNING id")
        .bind(ws.id).bind(viewer.id).bind(sqlx::types::Json(brief)).bind(stage).bind(agent_id).fetch_one(&mut *tx).await?;
    if !attachment_ids.is_empty() {
        let taken = sqlx::query(
            "UPDATE attachments SET analysis_id = $1, workspace_id = NULL
             WHERE workspace_id = $2 AND author_id = $3 AND upload_id IS NULL AND id = ANY($4)",
        )
        .bind(id)
        .bind(ws.id)
        .bind(viewer.id)
        .bind(&attachment_ids)
        .execute(&mut *tx)
        .await?;
        if taken.rows_affected() != attachment_ids.len() as u64 {
            return Err(E::Bad("Could not attach all the files. Upload them again."));
        }
    }
    tx.commit().await?;
    Ok(Json(json!({"id":id})))
}

const SUMMARY: &str = "jsonb_build_object('id', id, 'mode', coalesce(brief->>'mode','idea'),
    'name', coalesce(brief->>'name', brief#>>'{project,name}', concat_ws(' · ',brief->>'topic',nullif(brief->>'platform',''))), 'type', brief->>'type',
    'focus', CASE brief->>'mode' WHEN 'market' THEN left(brief->>'focus', 500) WHEN 'decision' THEN left(brief->>'change', 500) END,
    'stage', stage, 'agentId', CASE WHEN claimed_at > now() - interval '45 minutes' THEN agent_id END,
    'assigneeId', assignee_id,
    'createdAt', created_at, 'finishedAt', finished_at)";

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    Ok(Json(
        json!({"analyses": summaries(&app, ws.id, false).await?}),
    ))
}

/// Either the reports in use or the archived ones.
pub(crate) async fn summaries(
    app: &App,
    workspace: Uuid,
    archived: bool,
) -> sqlx::Result<Vec<Value>> {
    sqlx::query_scalar(&format!(
        "SELECT {SUMMARY} || jsonb_build_object('deletesAt', {}) FROM idea_analyses
         WHERE workspace_id = $1 AND (archived_at IS NOT NULL) = $2
         ORDER BY COALESCE(archived_at, created_at) DESC, created_at DESC",
        archive::ANALYSIS_DELETES
    ))
    .bind(workspace)
    .bind(archived)
    .fetch_all(&app.pool)
    .await
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut report = load(&app, ws.id, id).await?;
    report["attachments"] = json!(attachments::of_analysis(&app, id).await?);
    Ok(Json(report))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut tx = app.pool.begin().await?;
    if !delete(&mut tx, ws.id, id).await? {
        return Err(E::NotFound("Not found."));
    }
    tx.commit().await?;
    tokio::spawn(storage::sweep(app));
    Ok(StatusCode::NO_CONTENT)
}

/// Removes a report with its runs. Its files go with the next `storage::sweep`.
async fn delete(conn: &mut PgConnection, workspace: Uuid, id: Uuid) -> sqlx::Result<bool> {
    let found = sqlx::query("DELETE FROM idea_analyses WHERE workspace_id = $1 AND id = $2")
        .bind(workspace)
        .bind(id)
        .execute(&mut *conn)
        .await?;
    if found.rows_affected() == 0 {
        return Ok(false);
    }
    sqlx::query(
        "UPDATE idea_analyses SET brief = brief - 'source'
         WHERE workspace_id = $1 AND brief#>>'{source,marketId}' = $2",
    )
    .bind(workspace)
    .bind(id.to_string())
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "DELETE FROM agent_runs WHERE workspace_id = $1 AND kind = 'analysis' AND issue = $2",
    )
    .bind(workspace)
    .bind(id.to_string())
    .execute(&mut *conn)
    .await?;
    Ok(true)
}

/// Deletes archived reports past the term of their workspace. A report stays while an unfinished build
/// or an idea still being analysed reads it.
pub(crate) async fn expire(app: &App) -> sqlx::Result<()> {
    let mut tx = app.pool.begin().await?;
    let expired: Vec<(Uuid, Uuid)> = sqlx::query_as(
        "SELECT a.workspace_id, a.id FROM idea_analyses a JOIN workspaces w ON w.id = a.workspace_id
         WHERE a.archived_at < now() - make_interval(days => w.delete_after)
             AND NOT EXISTS (
                 SELECT 1 FROM idea_analyses reader
                 LEFT JOIN project_builds b ON b.analysis_id = reader.id AND b.stage <> 'done'
                 WHERE reader.workspace_id = a.workspace_id
                     AND (reader.id = a.id OR reader.brief#>>'{source,marketId}' = a.id::text)
                     AND (reader.finished_at IS NULL OR b.issue_id IS NOT NULL))
         FOR UPDATE OF a SKIP LOCKED",
    )
    .fetch_all(&mut *tx)
    .await?;
    for (workspace, id) in expired {
        delete(&mut tx, workspace, id).await?;
    }
    tx.commit().await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInput {
    /// Nobody: any enabled agent may take the stages.
    agent_id: Option<Uuid>,
}

/// Another agent goes on with the report from the stage it stands at. One that failed starts again there.
pub async fn agent(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<AgentInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let mut tx = app.pool.begin().await?;
    if let Some(agent) = input.agent_id {
        chosen(&mut tx, ws.id, agent).await?;
    }
    // The run of an agent that may go on keeps its claim; the result of any other is refused from now on.
    let changed = sqlx::query(
        "UPDATE idea_analyses a SET assignee_id = $3, failures = 0, finished_at = NULL,
             claim = CASE WHEN kept THEN claim END,
             claimed_at = CASE WHEN kept THEN claimed_at END,
             agent_id = CASE WHEN kept THEN agent_id END,
             stage = CASE WHEN stage <> 'failed' THEN stage ELSE
                 (SELECT step FROM unnest(CASE brief->>'mode'
                      WHEN 'market' THEN ARRAY['landscape','preferences','opportunities']
                      WHEN 'decision' THEN ARRAY['context','comparison','conclusion']
                      ELSE ARRAY['naming','market','strategy'] END) WITH ORDINALITY steps(step, place)
                  WHERE NOT jsonb_exists(sections, step) ORDER BY place LIMIT 1) END
         FROM (SELECT id AS report, $3 IS NULL OR agent_id IS NOT DISTINCT FROM $3 AS kept
               FROM idea_analyses WHERE workspace_id = $1 AND id = $2 AND stage <> 'done' FOR UPDATE) found
         WHERE a.id = report",
    )
    .bind(ws.id)
    .bind(id)
    .bind(input.agent_id)
    .execute(&mut *tx)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(E::Conflict("The report is already finished or deleted."));
    }
    tx.commit().await?;
    get(viewer, State(app), P((slug, id))).await
}

/// An agent of the workspace a person chose for a report.
async fn chosen(conn: &mut PgConnection, workspace: Uuid, agent: Uuid) -> R<()> {
    sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM users WHERE id = $1 AND workspace_id = $2 AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(agent)
    .bind(workspace)
    .fetch_optional(conn)
    .await?
    .ok_or(E::Bad("Choose an agent of this workspace."))?;
    Ok(())
}

pub(crate) async fn load(app: &App, workspace: Uuid, id: Uuid) -> R<Value> {
    let analysis: Value = sqlx::query_scalar(&format!(
        "SELECT {SUMMARY} || jsonb_build_object('brief',brief, 'deletesAt', {},
        'sections', CASE WHEN stage = 'done' THEN sections END)
        FROM idea_analyses
        WHERE workspace_id = $1 AND id = $2",
        archive::ANALYSIS_DELETES
    ))
    .bind(workspace)
    .bind(id)
    .fetch_one(&app.pool)
    .await?;
    Ok(analysis)
}

const AVAILABLE: &str =
    "finished_at IS NULL AND (claim IS NULL OR claimed_at <= now() - interval '45 minutes')";

#[derive(Deserialize)]
pub struct Capabilities {
    #[serde(default)]
    market: bool,
    #[serde(default)]
    decision: bool,
    #[serde(default, rename = "optionalDomain")]
    optional_domain: bool,
    #[serde(default)]
    attachments: bool,
    /// The tray gives a report with a chosen agent to that agent only.
    #[serde(default)]
    agents: bool,
}

pub async fn queue(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(client): Q<Capabilities>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let mut conn = app.pool.acquire().await?;
    // One without a project, or whose project has been deleted, is for the main computer.
    let computer = computers::of(&mut conn, ws.id, &viewer).await?;
    let jobs: Vec<Value> = sqlx::query_scalar(&format!(
        "SELECT json_build_object('id',id,'stage',stage,'attempt',failures,'agentId',assignee_id)
        FROM idea_analyses WHERE workspace_id = $1 AND {AVAILABLE}
        AND ($5 OR NOT EXISTS (SELECT 1 FROM attachments WHERE analysis_id = idea_analyses.id))
        AND ($6 OR assignee_id IS NULL)
        AND COALESCE((SELECT computer_id FROM projects WHERE workspace_id = $1 AND id::text = brief->>'projectId'),
                     main_computer($1)) IS NOT DISTINCT FROM $7
        AND ((brief->>'mode' IS NULL AND ($4 OR brief->>'domain' <> ''))
             OR ($2 AND brief->>'mode' = 'market')
             OR ($3 AND brief->>'mode' = 'decision')) ORDER BY created_at"
    ))
    .bind(ws.id)
    .bind(client.market)
    .bind(client.decision)
    .bind(client.optional_domain)
    .bind(client.attachments)
    .bind(client.agents)
    .bind(computer)
    .fetch_all(&mut *conn)
    .await?;
    Ok(Json(json!({"jobs":jobs})))
}

/// The tray can be offline when a report is deleted. Check only IDs from its local history.
pub async fn missing(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(ids): J<Vec<Uuid>>,
) -> R<Json<Vec<Uuid>>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let missing = sqlx::query_scalar(
        "SELECT item FROM unnest($2::uuid[]) item
         WHERE NOT EXISTS (SELECT 1 FROM idea_analyses WHERE workspace_id = $1 AND id = item)",
    )
    .bind(ws.id)
    .bind(ids)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(missing))
}

#[derive(Deserialize)]
pub struct Claim {
    stage: String,
}

pub async fn claim(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Claim>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let mut job: Value = sqlx::query_scalar(&format!(
        "UPDATE idea_analyses SET agent_id = $3, claim = gen_random_uuid(), claimed_at = now()
        WHERE workspace_id = $1 AND id = $2 AND stage = $4 AND {AVAILABLE}
        AND EXISTS (SELECT 1 FROM agent_settings WHERE agent_id = $3 AND enabled)
        AND (assignee_id IS NULL OR assignee_id = $3)
        RETURNING json_build_object('claim',claim,'brief',brief,'sections',sections)"
    ))
    .bind(ws.id)
    .bind(id)
    .bind(viewer.id)
    .bind(input.stage)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::Conflict("This stage is not available to this agent."))?;
    job["attachments"] = json!(attachments::of_analysis(&app, id).await?);
    Ok(Json(job))
}

#[derive(Deserialize)]
pub struct ResultInput {
    stage: String,
    claim: Uuid,
    result: Option<Value>,
    /// Without a result: the agent could not work now, so the attempt does not count.
    #[serde(default)]
    later: bool,
}

pub async fn finish(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<ResultInput>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let next = match input.stage.as_str() {
        "naming" => "market",
        "market" => "strategy",
        "landscape" => "preferences",
        "preferences" => "opportunities",
        "context" => "comparison",
        "comparison" => "conclusion",
        "strategy" | "opportunities" | "conclusion" => "done",
        _ => return Err(E::Bad("Unknown analysis stage.")),
    };
    if let Some(value) = &input.result
        && !valid(&input.stage, value)
    {
        return Err(E::Bad("Check the fields and links of the report."));
    }
    let changed = sqlx::query("UPDATE idea_analyses SET
        sections = CASE WHEN $6::jsonb IS NULL THEN sections ELSE sections || jsonb_build_object(stage, $6) END,
        stage = CASE WHEN $6 IS NOT NULL THEN $7 WHEN failures > 0 AND NOT $8 THEN 'failed' ELSE stage END,
        failures = CASE WHEN $6 IS NOT NULL THEN 0 WHEN $8 THEN failures ELSE failures + 1 END,
        finished_at = CASE WHEN ($6 IS NULL AND failures > 0 AND NOT $8) OR ($6 IS NOT NULL AND $7 = 'done') THEN now() END,
        claim = NULL, claimed_at = NULL, agent_id = NULL
        WHERE workspace_id = $1 AND id = $2 AND agent_id = $3 AND claim = $4 AND stage = $5
        AND (stage <> 'naming' OR $6 IS NULL OR (brief->>'domain' = '') = ($6->'domains' = '[]'::jsonb))
        AND finished_at IS NULL AND claimed_at > now() - interval '45 minutes'")
        .bind(ws.id).bind(id).bind(viewer.id).bind(input.claim).bind(input.stage).bind(input.result).bind(next).bind(input.later)
        .execute(&app.pool).await?;
    if changed.rows_affected() == 0 {
        return Err(E::Conflict(
            "The stage is not available, or the result does not match the request.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

fn fields(row: &Value, keys: &[&str]) -> bool {
    keys.iter().all(|key| {
        row[key]
            .as_str()
            .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 1200)
    })
}

fn source(row: &Value) -> bool {
    row["url"]
        .as_str()
        .and_then(|s| reqwest::Url::parse(s).ok())
        .is_some_and(|url| {
            matches!(url.scheme(), "https" | "http")
                && url.has_host()
                && url.username().is_empty()
                && url.password().is_none()
        })
}

fn valid(stage: &str, section: &Value) -> bool {
    let rows = |name: &str, min, check: fn(&Value) -> bool| {
        section[name]
            .as_array()
            .is_some_and(|items| (min..=20).contains(&items.len()) && items.iter().all(check))
    };
    if matches!(stage, "strategy" | "opportunities" | "conclusion")
        && let Some(summary) = section.get("highlights")
        && !fields(summary, &["takeaway", "nextStep", "confidence"])
    {
        return false;
    }
    let verdict = section["verdict"].as_str().unwrap_or_default();
    let min_sources = usize::from(verdict != "unknown");
    match stage {
        "context" => {
            fields(section, &["baseline", "goal", "assumptions"])
                && rows("evidence", 0, |v| {
                    fields(v, &["title", "detail"]) && source(v)
                })
        }
        "comparison" => {
            ["current", "proposed"]
                .iter()
                .all(|key| fields(&section[*key], &["benefit", "drawback", "cost"]))
                && rows("impact", 1, |v| {
                    fields(v, &["audience", "current", "proposed"])
                })
        }
        "conclusion" => {
            matches!(verdict, "keep" | "change" | "test")
                && fields(
                    section,
                    &[
                        "recommendation",
                        "confidence",
                        "counterargument",
                        "experiment",
                        "adoptIf",
                        "stopIf",
                    ],
                )
        }
        "naming" => {
            matches!(verdict, "collision" | "similar" | "clear" | "unknown")
                && fields(section, &["summary", "scope", "alternatives"])
                && rows("checks", min_sources, |v| {
                    fields(v, &["title", "detail"]) && source(v)
                })
                && rows("domains", 0, |v| {
                    fields(v, &["domain"])
                        && v["checkedAt"]
                            .as_str()
                            .is_some_and(|s| chrono::DateTime::parse_from_rfc3339(s).is_ok())
                        && source(v)
                        && matches!(
                            v["status"].as_str(),
                            Some("registered" | "missing" | "unknown")
                        )
                })
        }
        "market" | "landscape" => {
            let landscape = stage == "landscape";
            let Some(items) = section["competitors"].as_array() else {
                return false;
            };
            let min = usize::from(matches!(verdict, "crowded" | "moderate"));
            (!landscape || valid_coverage(&section["coverage"], items.len()))
                && matches!(verdict, "crowded" | "moderate" | "sparse" | "unknown")
                && fields(section, &["summary", "audience", "demand", "gap", "limits"])
                && rows("signals", min_sources, |v| {
                    fields(v, &["title", "detail"]) && source(v)
                })
                && (min..=20).contains(&items.len())
                && items.iter().all(|v| {
                    fields(v, &["name", "overlap", "price", "signal", "weakness"])
                        && source(v)
                        && v.get("match").is_none_or(valid_match)
                        && (!landscape
                            || v.get("activity").is_some_and(|a| {
                                a.is_null()
                                    || (fields(a, &["metric", "period"])
                                        && source(a)
                                        && a["value"].as_u64().is_some())
                            }))
                })
        }
        "preferences" => {
            fields(section, &["method"])
                && valid_reviews(section)
                && rows("pains", 0, |v| fields(v, &["title", "detail"]) && source(v))
        }
        "strategy" | "opportunities" => {
            fields(section, &["recommendation", "confidence", "firstStep"])
                && section.get("economics").is_none_or(valid_economics)
                && rows("directions", 2, |v| {
                    fields(v, &["title", "change", "reason", "risk", "test"])
                })
        }
        _ => false,
    }
}

// How close a competitor is to the idea. Older trays omit it.
fn valid_match(row: &Value) -> bool {
    fields(row, &["same", "difference"])
        && ["audience", "need", "offer", "price"].iter().all(|key| {
            row.get(*key)
                .is_some_and(|v| v.is_null() || v.as_u64().is_some_and(|n| n <= 2))
        })
}

// Older trays omit the estimate or name a missing input instead, never a zero cost.
fn valid_economics(row: &Value) -> bool {
    if row.get("missing").is_some() {
        return fields(row, &["missing"]) && row.as_object().is_some_and(|obj| obj.len() == 1);
    }
    let Ok([low, base, high]) = serde_json::from_value::<[u64; 3]>(row["sales"].clone()) else {
        return false;
    };
    if !(low < base && base < high) {
        return false;
    }
    // The web client does its arithmetic in integer hundredths.
    let cents = |key: &str| {
        let value = row[key].as_f64()? * 100.0;
        (value >= 0.0 && (value - value.round()).abs() < 0.000_001).then_some(value.round())
    };
    let (Some(price), Some(cost), Some(fixed)) =
        (cents("price"), cents("unitCost"), cents("fixedCosts"))
    else {
        return false;
    };
    price > 0.0
        && price.max(cost) * high as f64 + fixed <= 9_007_199_254_740_991.0
        && fields(row, &["offer", "unit", "assumptions"])
        && row.get("assumed").is_none_or(|v| {
            serde_json::from_value::<Vec<String>>(v.clone()).is_ok_and(|keys| {
                keys.len() <= 4
                    && keys.iter().all(|key| {
                        matches!(key.as_str(), "price" | "unitCost" | "fixedCosts" | "sales")
                    })
            })
        })
        && row["currency"]
            .as_str()
            .is_some_and(|v| v.len() == 3 && v.bytes().all(|b| b.is_ascii_uppercase()))
        && row["sources"].as_array().is_some_and(|items| {
            items.len() <= 20
                && items
                    .iter()
                    .all(|v| fields(v, &["title", "detail"]) && source(v))
        })
}

fn valid_coverage(row: &Value, shown: usize) -> bool {
    let Some(examined) = row["examined"].as_u64() else {
        return false;
    };
    examined >= shown as u64
        && fields(row, &["scope"])
        && row
            .get("total")
            .is_some_and(|total| total.is_null() || total.as_u64().is_some_and(|n| n >= examined))
        && (source(row) || (examined == 0 && row["total"].is_null() && row["url"].is_null()))
}

fn valid_reviews(section: &Value) -> bool {
    let (Some(axes), Some(reviews)) = (section["axes"].as_array(), section["reviews"].as_array())
    else {
        return false;
    };
    if axes.len() > 6 || reviews.len() > 60 {
        return false;
    }
    let mut labels = std::collections::HashSet::new();
    for axis in axes {
        let Some(label) = axis.as_str().map(str::trim) else {
            return false;
        };
        if label.is_empty() || label.chars().count() > 60 || !labels.insert(label.to_lowercase()) {
            return false;
        }
    }
    let mut seen = std::collections::HashSet::new();
    let mut mentioned = std::collections::HashSet::new();
    for review in reviews {
        if !fields(review, &["product", "detail"])
            || !source(review)
            || !seen.insert((review["product"].as_str(), review["detail"].as_str()))
        {
            return false;
        }
        let Some(likes) = review["likes"].as_array() else {
            return false;
        };
        let mut unique = std::collections::HashSet::new();
        for axis in likes {
            let Some(id) = axis.as_u64() else {
                return false;
            };
            if id == 0 || id > axes.len() as u64 || !unique.insert(id) {
                return false;
            }
            mentioned.insert(id);
        }
    }
    mentioned.len() == axes.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn estimates_are_optional_but_an_incomplete_or_unsafe_model_is_not_a_forecast() {
        let direction = json!({"title":"A","change":"B","reason":"C","risk":"D","test":"E"});
        let mut report = json!({"recommendation":"Try","confidence":"Low","firstStep":"Demo",
            "directions":[direction,direction]});
        assert!(valid("strategy", &report));
        report["highlights"] = json!({"takeaway":"Try","nextStep":"Demo","confidence":"Low"});
        report["economics"] = json!({"missing":"Unknown costs"});
        assert!(valid("opportunities", &report));
        let model = json!({"offer":"Game","unit":"Copy","currency":"USD","price":9.99,
            "unitCost":2,"fixedCosts":750,"sales":[0,100,200],"assumptions":"Test",
            "sources":[{"title":"Price","detail":"Store","url":"https://example.org"}]});
        report["economics"] = model.clone();
        assert!(valid("strategy", &report));
        assert!(valid("opportunities", &report));
        report["economics"]["assumed"] = json!(["price", "sales"]);
        assert!(valid("strategy", &report));
        for (key, bad) in [
            ("price", json!(0)),
            ("price", json!(4.555)),
            ("unitCost", json!(-1)),
            ("fixedCosts", Value::Null),
            ("sales", json!([1, 2])),
            ("sales", json!([1, 2, 2])),
            ("sales", json!([0, 2, 1])),
            ("sales", json!([0, 1.5, 3])),
            ("sales", json!([0, 1, 9007199254740991_i64])),
            ("currency", json!("$")),
            ("missing", json!("No price")),
            ("assumed", json!(["margin"])),
            ("assumed", json!("price")),
            (
                "sources",
                json!([{"title":"A","detail":"B","url":"javascript:alert(1)"}]),
            ),
        ] {
            report["economics"] = model.clone();
            report["economics"][key] = bad;
            assert!(!valid("strategy", &report), "{key}");
        }
        report["economics"] = model;
        report["highlights"]["nextStep"] = Value::Null;
        assert!(!valid("opportunities", &report));
    }

    #[test]
    fn closeness_to_the_idea_is_optional_but_complete() {
        let mut report = json!({"verdict":"unknown","summary":"A","audience":"B","demand":"C","gap":"D",
            "limits":"E","signals":[],"competitors":[{"name":"Atlas","overlap":"Maps","price":"9",
            "signal":"Peak","weakness":"Slow","url":"https://example.org"}]});
        assert!(valid("market", &report));
        let close = json!({"audience":2,"need":1,"offer":0,"price":null,"same":"Maps","difference":"Co-op"});
        report["competitors"][0]["match"] = close.clone();
        assert!(valid("market", &report));
        for (key, bad) in [
            ("audience", json!(3)),
            ("need", json!("2")),
            ("offer", json!(-1)),
            ("same", json!("")),
            ("difference", Value::Null),
        ] {
            report["competitors"][0]["match"] = close.clone();
            report["competitors"][0]["match"][key] = bad;
            assert!(!valid("market", &report), "{key}");
        }
        let mut partial = close;
        partial.as_object_mut().unwrap().remove("price");
        report["competitors"][0]["match"] = partial;
        assert!(!valid("market", &report));
    }
}
