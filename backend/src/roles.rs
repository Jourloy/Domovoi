//! The team of agents ("Team" in `docs/api.md`): the lead and the roles of a workspace or a project. Who takes which work
//! is decided in the database (`team`, `skilled`, `performers` in `0110_roles.sql`), so the site, the app and the paths
//! agree on it.

use crate::{
    App, E, J, P, R, articles,
    auth::{Viewer, access},
    automation::{announce, plain},
    models, requests, rules,
    stage_files::{self, StageFile},
    storage, text, unique,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

const MISSING: &str = "Role not found.";
/// Agents of one role: more of them would only wait for each other.
const MAX_HANDS: usize = 6;
/// The roles that work on 3D models: `domovoi model` gives the files to their agents.
const WITH_FILES: [&str; 5] = ["lead", "artist", "modeller", "animator", "checker"];
const MAX_ROLES: i64 = 50;
const LONGEST: usize = 10_000;

/// What a role can do, each with the standard text of how to work. A custom role has none.
pub(crate) const CRAFTS: [(&str, &str); 11] = [
    ("lead", include_str!("roles/lead.md")),
    ("artist", include_str!("roles/artist.md")),
    ("modeller", include_str!("roles/modeller.md")),
    ("animator", include_str!("roles/animator.md")),
    ("checker", include_str!("roles/checker.md")),
    ("developer", include_str!("roles/developer.md")),
    ("sound", include_str!("roles/sound.md")),
    ("writer", include_str!("roles/writer.md")),
    ("researcher", include_str!("roles/researcher.md")),
    ("sales", include_str!("roles/sales.md")),
    ("custom", ""),
];

pub(crate) fn craft(skill: &str) -> &'static str {
    CRAFTS
        .iter()
        .find(|(name, _)| *name == skill)
        .map_or("", |(_, text)| text.trim())
}

/// The role of the issue `i` for a query: as its project has it.
pub(crate) const ROLE_JSON: &str = "CASE WHEN i.role_id IS NOT NULL THEN (
    SELECT json_build_object('id', i.role_id, 'name', t.name, 'skill', t.skill)
    FROM team(i.workspace_id, i.project_id) t WHERE COALESCE(t.base_id, t.id) = i.role_id) END";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hand {
    agent_id: Uuid,
    /// Which model the agent does this work on; empty — its own.
    #[serde(default)]
    model: String,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Role {
    id: Uuid,
    project_id: Option<Uuid>,
    /// The role of the workspace this is the project's version of.
    base_id: Option<Uuid>,
    skill: String,
    name: String,
    summary: String,
    /// `None` — the standard text.
    craft: Option<String>,
    instructions: String,
    enabled: bool,
    #[sqlx(json)]
    hands: Vec<Hand>,
    #[sqlx(json(nullable))]
    auto_accept: Option<AutoAccept>,
    /// Whom it may ask, where the owner has changed the standard (`requests.rs`).
    #[sqlx(json)]
    asks: Vec<requests::Rule>,
    created_at: DateTime<Utc>,
    /// What it has to take into account in its work on 3D models.
    #[sqlx(skip)]
    files: Vec<StageFile>,
}

/// When what the role has made for a 3D model goes on without a person: `always`, or when the scores of the check reach
/// `threshold`, each of them (`minimum`) or their average (`average`).
#[derive(Clone, Serialize, Deserialize, FromRow)]
pub struct AutoAccept {
    pub rule: String,
    /// f64: an f32 would come out as 9.699999809265137.
    pub threshold: Option<f64>,
}

const COLUMNS: &str =
    "id, project_id, base_id, skill, name, summary, craft, instructions, enabled, hands, asks, created_at,
     CASE WHEN auto_accept IS NOT NULL THEN json_build_object('rule', auto_accept, 'threshold', auto_threshold) END AS auto_accept";

/// Those of the workspace and of all its projects.
async fn load(conn: &mut PgConnection, workspace: Uuid) -> R<Vec<Role>> {
    Ok(sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM roles r WHERE workspace_id = $1
           AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = r.project_id AND p.archived_at IS NOT NULL)
         ORDER BY skill <> 'lead', created_at, id"
    ))
    .bind(workspace)
    .fetch_all(conn)
    .await?)
}

/// The role a name or an id stands for in the project's team. The lead is not one of them: an issue without a role is its.
pub(crate) async fn find(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Option<Uuid>,
    reference: &str,
) -> R<(Uuid, String)> {
    sqlx::query_as(
        "SELECT COALESCE(t.base_id, t.id), t.name FROM team($1, $2) t
         WHERE t.enabled AND t.skill <> 'lead'
           AND (t.id::text = $3 OR t.base_id::text = $3 OR lower(t.name) = lower($3))
         ORDER BY t.project_id NULLS LAST LIMIT 1",
    )
    .bind(workspace)
    .bind(project)
    .bind(reference.trim())
    .fetch_optional(conn)
    .await?
    .ok_or(E::Bad("The project's team has no such role."))
}

#[derive(FromRow)]
struct Teller {
    id: Uuid,
    skill: String,
    name: String,
    craft: Option<String>,
    instructions: String,
}

/// What an agent is told of its role: how to work, what the owner has added and whom it may ask. `role` is an id or a skill.
pub(crate) async fn told(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Option<Uuid>,
    role: &str,
) -> R<String> {
    let named = role == "performer";
    let role: Option<Teller> = sqlx::query_as(
        "SELECT COALESCE(t.base_id, t.id) AS id, t.skill, t.name, t.craft, t.instructions FROM team($1, $2) t
         WHERE t.enabled AND (t.id::text = $3 OR t.base_id::text = $3 OR t.skill = $3)
         ORDER BY t.project_id NULLS LAST, t.created_at LIMIT 1",
    )
    .bind(workspace)
    .bind(project)
    .bind(role)
    .fetch_optional(&mut *conn)
    .await?;
    let Some(role) = role else {
        // An agent named in the issue has no role there. It may ask whom the lead may.
        return match named {
            true => requests::told(conn, workspace, project, None).await,
            false => Ok(String::new()),
        };
    };
    let parts = [
        role.craft
            .as_deref()
            .unwrap_or_else(|| craft(&role.skill))
            .trim(),
        role.instructions.trim(),
    ];
    let text = parts.into_iter().filter(|p| !p.is_empty());
    let text = text.collect::<Vec<_>>().join("\n\n");
    let mut told = Vec::new();
    if !text.is_empty() {
        told.push(format!("# Your role: {}\n\n{text}", role.name));
    }
    let asks = requests::told(conn, workspace, project, Some(role.id)).await?;
    if !asks.is_empty() {
        told.push(asks);
    }
    Ok(told.join("\n\n"))
}

/// Who else works in the project, for an agent to give work to; empty when there is only the lead.
pub(crate) async fn roster(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Option<Uuid>,
) -> R<String> {
    let team: Vec<(String, String)> = sqlx::query_as(
        "SELECT t.name, t.summary FROM team($1, $2) t
         WHERE t.enabled AND t.skill NOT IN ('lead', 'checker') AND t.hands <> '[]' ORDER BY t.created_at, t.id",
    )
    .bind(workspace)
    .bind(project)
    .fetch_all(conn)
    .await?;
    if team.is_empty() {
        return Ok(String::new());
    }
    let list: Vec<String> = team
        .iter()
        .map(|(name, summary)| match summary.as_str() {
            "" => format!("- {name}"),
            summary => format!("- {name}: {summary}"),
        })
        .collect();
    Ok(format!(
        "# The team\n\nThe roles of this project and when to give them work. An issue goes to a role with `--role NAME` in \
         `domovoi create` or `domovoi update`; without a role and an assignee the lead does it. A role or an assignee the \
         owner has chosen stays.\n\n{}",
        list.join("\n")
    ))
}

/// An agent that is gone leaves its roles too.
pub(crate) async fn forget(conn: &mut PgConnection, workspace: Uuid, agent: Uuid) -> R<()> {
    sqlx::query(
        "UPDATE roles r SET hands = COALESCE((SELECT jsonb_agg(x.hand ORDER BY x.n)
             FROM jsonb_array_elements(r.hands) WITH ORDINALITY AS x(hand, n)
             WHERE x.hand ->> 'agentId' <> $2::text), '[]')
         WHERE r.workspace_id = $1 AND r.hands @> jsonb_build_array(jsonb_build_object('agentId', $2::text))",
    )
    .bind(workspace)
    .bind(agent)
    .execute(conn)
    .await?;
    Ok(())
}

/* ---------- Handlers ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    name: String,
    #[serde(default)]
    summary: String,
    craft: Option<String>,
    #[serde(default)]
    instructions: String,
    #[serde(default = "yes")]
    enabled: bool,
    #[serde(default)]
    hands: Vec<Hand>,
    auto_accept: Option<AutoAccept>,
    /// Without it the rules stay as they are.
    asks: Option<Vec<requests::Rule>>,
    /// Files uploaded for it (`stage_files.rs`).
    #[serde(default)]
    files: Vec<Uuid>,
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct New {
    project_id: Option<Uuid>,
    /// Makes the project's version of this role of the workspace; the skill comes from it.
    base_id: Option<Uuid>,
    #[serde(default)]
    skill: String,
    #[serde(flatten)]
    input: Input,
}

/// The input as it is stored.
async fn checked(
    conn: &mut PgConnection,
    workspace: Uuid,
    skill: &str,
    mut input: Input,
) -> R<Input> {
    let long = "The instructions of a role take up to 10,000 characters.";
    input.name = text(&input.name, 40, "A role name takes 1 to 40 characters.")?;
    input.summary = rules::clean(
        &input.summary,
        500,
        "When to give work to a role takes up to 500 characters.",
    )?;
    input.instructions = rules::clean(&input.instructions, LONGEST, long)?;
    input.craft = input
        .craft
        .map(|text| rules::clean(&text, LONGEST, long))
        .transpose()?
        // Saved unchanged, it goes on changing with the server.
        .filter(|text| text != craft(skill));
    if input.hands.len() > MAX_HANDS {
        return Err(E::Bad("A role can have up to 6 agents."));
    }
    if skill == "lead" {
        if input.hands.len() != 1 {
            return Err(E::Bad("Choose the agent that leads."));
        }
        input.enabled = true;
    }
    if !input.hands.iter().all(|h| plain(&h.model)) {
        return Err(E::Bad("The model, reasoning effort or mode is not valid."));
    }
    input.auto_accept = accepts(skill, input.auto_accept)?;
    if let Some(asks) = input.asks.take() {
        input.asks = Some(requests::checked(conn, workspace, asks).await?);
    }
    if !input.files.is_empty() && !WITH_FILES.contains(&skill) {
        return Err(E::Bad("This role takes no files."));
    }
    let mut agents: Vec<Uuid> = input.hands.iter().map(|h| h.agent_id).collect();
    agents.sort_unstable();
    agents.dedup();
    let known: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM users WHERE id = ANY($1) AND workspace_id = $2 AND kind = 'app' AND disabled_at IS NULL",
    )
    .bind(&agents)
    .bind(workspace)
    .fetch_all(conn)
    .await?;
    if known.len() != agents.len() {
        return Err(E::Bad("Agent not found. It may have been disconnected."));
    }
    if skill == "artist" && !known.iter().all(|name| models::draws(name)) {
        return Err(E::Bad(
            "Only Codex and Antigravity (Gemini) draw references.",
        ));
    }
    Ok(input)
}

/// What the role may let pass without a person, as it is stored; for a checker, the bar below which issues go back.
fn accepts(skill: &str, accept: Option<AutoAccept>) -> R<Option<AutoAccept>> {
    let Some(AutoAccept { rule, threshold }) = accept else {
        return Ok(None);
    };
    match rule.as_str() {
        "always" if ["artist", "modeller", "animator"].contains(&skill) => Ok(Some(AutoAccept {
            rule,
            threshold: None,
        })),
        // Only issues and finished models are scored.
        "average" | "minimum" if ["modeller", "checker"].contains(&skill) => {
            // A tenth at most, as the reports show scores.
            let threshold = threshold
                .map(|t| (t * 10.0).round() / 10.0)
                .filter(|t| *t > 0.0 && *t <= 10.0)
                .ok_or(E::Bad(
                    "The auto-accept threshold must be between 0.1 and 10.",
                ))?;
            Ok(Some(AutoAccept {
                rule,
                threshold: Some(threshold),
            }))
        }
        _ => Err(E::Bad("Unknown auto-accept rule.")),
    }
}

/// The team has changed: whoever does the stages of 3D models and articles now goes on with them, and open pages read it again.
async fn changed(conn: &mut PgConnection, workspace: Uuid, actor: Uuid) -> R<()> {
    models::rehand(conn, workspace, actor, None).await?;
    articles::rehand(conn, workspace, actor).await?;
    announce(conn, workspace).await
}

fn taken(error: sqlx::Error) -> E {
    unique(error, "There is a role with this name already.")
}

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut roles = load(&mut *app.pool.acquire().await?, ws.id).await?;
    if let Some(reach) = &viewer.projects {
        roles.retain(|r| r.project_id.is_none_or(|id| reach.contains(&id)));
    }
    for file in stage_files::of_roles(&app, ws.id).await? {
        if let Some(role) = roles.iter_mut().find(|r| Some(r.id) == file.role_id) {
            role.files.push(file);
        }
    }
    let standards: serde_json::Map<String, Value> = CRAFTS
        .iter()
        .map(|(skill, _)| ((*skill).to_owned(), json!(craft(skill))))
        .collect();
    Ok(Json(
        json!({"roles": roles, "standards": standards, "askStandards": requests::standard()}),
    ))
}

/// The lead of a workspace that has none, when the app sets it up.
pub(crate) async fn first_lead(conn: &mut PgConnection, workspace: Uuid, agent: Uuid) -> R<()> {
    sqlx::query(
        "INSERT INTO roles (workspace_id, skill, name, hands)
         VALUES ($1, 'lead', 'Lead', jsonb_build_array(jsonb_build_object('agentId', $2::uuid, 'model', '')))
         ON CONFLICT DO NOTHING",
    )
    .bind(workspace)
    .bind(agent)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(new): J<New>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    if let Some(project) = new.project_id {
        let known: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL)",
        )
        .bind(project)
        .bind(ws.id)
        .fetch_one(&mut *tx)
        .await?;
        if !known {
            return Err(E::Bad("Project not found. It may have been deleted."));
        }
    }
    let skill = match new.base_id {
        Some(base) => {
            let skill: Option<String> = sqlx::query_scalar(
                "SELECT skill FROM roles WHERE id = $1 AND workspace_id = $2 AND project_id IS NULL",
            )
            .bind(base)
            .bind(ws.id)
            .fetch_optional(&mut *tx)
            .await?;
            skill
                .filter(|_| new.project_id.is_some())
                .ok_or(E::NotFound(MISSING))?
        }
        None => new.skill,
    };
    if !CRAFTS.iter().any(|(name, _)| *name == skill) {
        return Err(E::Bad("Unknown kind of role."));
    }
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM roles WHERE workspace_id = $1 AND project_id IS NOT DISTINCT FROM $2",
    )
    .bind(ws.id)
    .bind(new.project_id)
    .fetch_one(&mut *tx)
    .await?;
    if count >= MAX_ROLES {
        return Err(E::Conflict("A team can have up to 50 roles."));
    }
    let input = checked(&mut tx, ws.id, &skill, new.input).await?;
    let mut role: Role = sqlx::query_as(&format!(
        "INSERT INTO roles (workspace_id, project_id, base_id, skill, name, summary, craft, instructions, enabled, hands,
                            auto_accept, auto_threshold, asks)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, COALESCE($13, '[]')) RETURNING {COLUMNS}"
    ))
    .bind(ws.id)
    .bind(new.project_id)
    .bind(new.base_id)
    .bind(&skill)
    .bind(&input.name)
    .bind(&input.summary)
    .bind(&input.craft)
    .bind(&input.instructions)
    .bind(input.enabled)
    .bind(sqlx::types::Json(&input.hands))
    .bind(input.auto_accept.as_ref().map(|a| &a.rule))
    .bind(input.auto_accept.as_ref().and_then(|a| a.threshold))
    .bind(input.asks.as_ref().map(sqlx::types::Json))
    .fetch_one(&mut *tx)
    .await
    .map_err(taken)?;
    stage_files::set_role(&mut tx, ws.id, role.id, &input.files).await?;
    changed(&mut tx, ws.id, viewer.id).await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app.clone())); // the files taken off
    let files = stage_files::of_roles(&app, ws.id).await?;
    role.files = files
        .into_iter()
        .filter(|f| f.role_id == Some(role.id))
        .collect();
    Ok(Json(json!({ "role": role })))
}

pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let skill: String = sqlx::query_scalar(
        "SELECT skill FROM roles WHERE id = $1 AND workspace_id = $2 FOR UPDATE",
    )
    .bind(id)
    .bind(ws.id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::NotFound(MISSING))?;
    let input = checked(&mut tx, ws.id, &skill, input).await?;
    let mut role: Role = sqlx::query_as(&format!(
        "UPDATE roles SET name = $2, summary = $3, craft = $4, instructions = $5, enabled = $6, hands = $7,
                          auto_accept = $8, auto_threshold = $9, asks = COALESCE($10, asks)
         WHERE id = $1 RETURNING {COLUMNS}"
    ))
    .bind(id)
    .bind(&input.name)
    .bind(&input.summary)
    .bind(&input.craft)
    .bind(&input.instructions)
    .bind(input.enabled)
    .bind(sqlx::types::Json(&input.hands))
    .bind(input.auto_accept.as_ref().map(|a| &a.rule))
    .bind(input.auto_accept.as_ref().and_then(|a| a.threshold))
    .bind(input.asks.as_ref().map(sqlx::types::Json))
    .fetch_one(&mut *tx)
    .await
    .map_err(taken)?;
    stage_files::set_role(&mut tx, ws.id, role.id, &input.files).await?;
    changed(&mut tx, ws.id, viewer.id).await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app.clone())); // the files taken off
    let files = stage_files::of_roles(&app, ws.id).await?;
    role.files = files
        .into_iter()
        .filter(|f| f.role_id == Some(role.id))
        .collect();
    Ok(Json(json!({ "role": role })))
}

/// Without its version a project takes the role of the workspace again; issues of a removed role go to the lead.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let done = sqlx::query("DELETE FROM roles WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(ws.id)
        .execute(&mut *tx)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    changed(&mut tx, ws.id, viewer.id).await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app.clone())); // the files taken off
    Ok(StatusCode::NO_CONTENT)
}
