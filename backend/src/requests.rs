//! What a role asks of another one while it works ("Requests between roles" in `docs/api.md`). The agent that asks writes the
//! task itself, ends its run and waits: each thing asked for is an issue its own one is blocked by. Whom a role may ask, and
//! whether a person decides, the owner sets in the team (`roles.rs`). Whoever asked judges the result instead of a person.

use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, access},
    comments::{self, Ask},
    issues::{self, Changes},
    models, text,
};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, types::Json as Db};
use uuid::Uuid;

/// What one request may hold and one role may ask of another for one issue by itself.
pub(crate) const MOST: i32 = 5;
/// How many requests may stand one behind another.
const DEEPEST: i64 = 3;
/// How many times the asker may send a result back before a person has to look at it.
const RETURNS: i32 = 2;

/// Whether a role may ask another: `no`, `ask` — a person decides, `free` — by itself, up to `max` things for one issue.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    pub role_id: Uuid,
    pub mode: String,
    pub max: i32,
}

/// What holds until the owner changes it, by the skills of who asks and who is asked. Everything else is `no`.
const STANDARD: [(&str, &str, &str, i32); 11] = [
    ("lead", "artist", "free", 5),
    ("lead", "modeller", "ask", 1),
    ("lead", "animator", "ask", 1),
    ("lead", "developer", "free", 3),
    ("lead", "sound", "free", 3),
    ("lead", "writer", "free", 3),
    ("lead", "custom", "free", 3),
    ("modeller", "artist", "free", 5),
    ("animator", "artist", "free", 3),
    ("animator", "modeller", "ask", 1),
    ("developer", "modeller", "ask", 1),
];

/// For the site, which draws the rules of a whole team.
pub(crate) fn standard() -> Value {
    STANDARD
        .iter()
        .map(|(from, to, mode, max)| json!({"from": from, "to": to, "mode": mode, "max": max}))
        .collect()
}

/// A member of the team as requests know it: `id` is the one issues have.
#[derive(FromRow)]
struct Member {
    id: Uuid,
    name: String,
    skill: String,
    summary: String,
    asks: Db<Vec<Rule>>,
}

const MEMBER: &str = "COALESCE(t.base_id, t.id) AS id, t.name, t.skill, t.summary, t.asks";
/// Whom one can ask at all: the lead gives work out itself, and the checker only scores.
const ASKED: &str = "t.enabled AND t.hands <> '[]' AND t.skill NOT IN ('lead', 'checker')";

impl Member {
    /// How this role may ask the other one.
    fn may(&self, other: &Self) -> (&str, i32) {
        if let Some(rule) = self.asks.iter().find(|r| r.role_id == other.id) {
            return (&rule.mode, rule.max);
        }
        STANDARD
            .iter()
            .find(|(from, to, ..)| *from == self.skill && *to == other.skill)
            .map_or(("no", 1), |(_, _, mode, max)| (mode, *max))
    }
}

/// The rules as they are stored: one for a role, only for roles there are.
pub(crate) async fn checked(
    conn: &mut PgConnection,
    workspace: Uuid,
    mut rules: Vec<Rule>,
) -> R<Vec<Rule>> {
    let known: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM roles WHERE workspace_id = $1")
        .bind(workspace)
        .fetch_all(conn)
        .await?;
    let mut seen = Vec::new();
    rules.retain(|r| {
        let new = known.contains(&r.role_id) && !seen.contains(&r.role_id);
        seen.push(r.role_id);
        new
    });
    if !rules
        .iter()
        .all(|r| ["no", "ask", "free"].contains(&r.mode.as_str()) && (1..=MOST).contains(&r.max))
    {
        return Err(E::Bad("Unknown rule of asking another role."));
    }
    Ok(rules)
}

/// What an agent is told of whom its role may ask, the lead without one; empty when it is nobody.
pub(crate) async fn told(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Option<Uuid>,
    role: Option<Uuid>,
) -> R<String> {
    let team: Vec<Member> = sqlx::query_as(&format!(
        "SELECT {MEMBER} FROM team($1, $2) t WHERE COALESCE(t.base_id, t.id) = $3 OR t.skill = 'lead' OR {ASKED} ORDER BY t.created_at, t.id"
    ))
    .bind(workspace)
    .bind(project)
    .bind(role)
    .fetch_all(conn)
    .await?;
    let Some(asker) = team
        .iter()
        .find(|m| role.map_or(m.skill == "lead", |id| m.id == id))
    else {
        return Ok(String::new());
    };
    let list: Vec<String> = team
        .iter()
        .filter(|m| m.id != asker.id && m.skill != "lead")
        .filter_map(|m| {
            let how = match asker.may(m) {
                ("free", max) => format!("you may ask by yourself, up to {max} for one issue"),
                ("ask", _) => "the owner decides each time".into(),
                _ => return None,
            };
            let when = match m.summary.as_str() {
                "" => String::new(),
                summary => format!(" ({summary})"),
            };
            Some(format!("- {}{when}: {how}.", m.name))
        })
        .collect();
    if list.is_empty() {
        return Ok(String::new());
    }
    Ok(format!(
        "# Whom you may ask\n\nWhen the issue cannot be done well without something another role makes, ask for it with \
         `domovoi ask` instead of doing without it or making it yourself. First see whether the project or the issue has it \
         already, and ask for everything at once.\n\n{}",
        list.join("\n")
    ))
}

/// The requests of the issue `i` for a query, the oldest first, with what came of them.
pub(crate) const REQUESTS_JSON: &str = "(SELECT json_agg(json_build_object('id', q.id, 'state', q.state, 'role',
        json_build_object('id', q.role_id, 'name', q.role_name, 'skill', COALESCE(qr.skill, 'custom')), 'items', q.items,
        'issues', COALESCE((SELECT json_agg(json_build_object('id', x.id, 'identifier', t.key || '-' || x.number, 'title', x.title,
                'model', EXISTS (SELECT 1 FROM models xm WHERE xm.issue_id = x.id), 'returns', x.request_returns,
                'status', json_build_object('id', xs.id, 'name', xs.name, 'type', xs.type, 'position', xs.position)) ORDER BY x.number)
            FROM issues x JOIN statuses xs ON xs.id = x.status_id WHERE x.request_id = q.id), '[]'::json)) ORDER BY q.created_at)
    FROM role_requests q LEFT JOIN roles qr ON qr.id = q.role_id WHERE q.issue_id = i.id)";

/// An issue somebody works on, as far as asking on it needs.
#[derive(FromRow)]
struct Work {
    id: Uuid,
    identifier: String,
    title: String,
    workspace_id: Uuid,
    project_id: Option<Uuid>,
    status_id: Uuid,
    status_type: String,
    priority: i16,
    /// The person who judges what no role may: whoever made the issue, or an owner.
    person: Uuid,
    /// An ordinary issue or a 3D model with stages of its own.
    can_ask: bool,
    is_model: bool,
    model_agent: Option<Uuid>,
    model_role: Option<Uuid>,
}

async fn work(conn: &mut PgConnection, workspace: Uuid, id: Uuid) -> R<Work> {
    sqlx::query_as(
        "SELECT i.id, t.key || '-' || i.number AS identifier, i.title, i.workspace_id, i.project_id, i.status_id,
                s.type AS status_type, i.priority,
                (SELECT m.user_id FROM members m WHERE m.workspace_id = i.workspace_id
                 ORDER BY m.user_id = i.creator_id DESC, m.role = 'owner' DESC, m.joined_at LIMIT 1) AS person,
                NOT (i.is_goal OR i.evaluate_project OR i.measure OR md.build_id IS NOT NULL
                     OR EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = i.id)
                     OR EXISTS (SELECT 1 FROM articles a WHERE a.issue_id = i.id)
                     OR EXISTS (SELECT 1 FROM deals d WHERE d.issue_id = i.id)
                     OR EXISTS (SELECT 1 FROM project_builds b WHERE b.issue_id = i.id)
                     OR EXISTS (SELECT 1 FROM integration_orders d WHERE d.issue_id = i.id)) AS can_ask,
                md.issue_id IS NOT NULL AS is_model, md.agent_id AS model_agent, md.role_id AS model_role
         FROM issues i JOIN workspaces t ON t.id = i.workspace_id JOIN statuses s ON s.id = i.status_id
         LEFT JOIN models md ON md.issue_id = i.id
         WHERE i.id = $1 AND i.workspace_id = $2 FOR UPDATE OF i",
    )
    .bind(id)
    .bind(workspace)
    .fetch_optional(conn)
    .await?
    .ok_or(E::NotFound("Issue not found."))
}

impl Work {
    /// The role the agent does the issue in: that of the stage or of the issue, otherwise it leads.
    async fn asker(&self, conn: &mut PgConnection, agent: Uuid) -> R<Member> {
        if !self.can_ask {
            return Err(E::Conflict(
                "Only an ordinary issue or a 3D model can ask other roles.",
            ));
        }
        let role: Option<Uuid> = if self.is_model {
            if self.model_agent != Some(agent) {
                return Err(E::Conflict(
                    "Another assignee does this stage of the 3D model.",
                ));
            }
            self.model_role
        } else {
            let role: Option<Option<Uuid>> = sqlx::query_scalar(
                "SELECT (p ->> 'roleId')::uuid FROM jsonb_array_elements(performers($1)) p WHERE p ->> 'id' = $2::text LIMIT 1",
            )
            .bind(self.id)
            .bind(agent)
            .fetch_optional(&mut *conn)
            .await?;
            match role {
                Some(role) => role,
                // Whoever writes the issue up for somebody else.
                None => {
                    let leads: bool = sqlx::query_scalar(
                        "SELECT skilled($1, $2, 'lead') IS NOT DISTINCT FROM $3",
                    )
                    .bind(self.workspace_id)
                    .bind(self.project_id)
                    .bind(agent)
                    .fetch_one(&mut *conn)
                    .await?;
                    if !leads {
                        return Err(E::Conflict("Another agent does this issue."));
                    }
                    None
                }
            }
        };
        sqlx::query_as(&format!(
            "SELECT {MEMBER} FROM team($1, $2) t WHERE t.id = $3 OR t.base_id = $3 OR t.skill = 'lead'
             ORDER BY t.skill = 'lead' LIMIT 1"
        ))
        .bind(self.workspace_id)
        .bind(self.project_id)
        .bind(role)
        .fetch_optional(conn)
        .await?
        .ok_or(E::Conflict("The project has no team to ask."))
    }

    /// Whoever asks does not work on the issue while it waits: it goes back to the status of that agent. An issue nobody
    /// has begun, or one an agent takes from its status anyway, stays.
    async fn put_back(&self, conn: &mut PgConnection, actor: Uuid) -> R<()> {
        if self.is_model || self.status_type != "started" {
            return Ok(());
        }
        let status: Option<Uuid> =
            sqlx::query_scalar("SELECT id FROM statuses WHERE agent_id = $1")
                .bind(actor)
                .fetch_optional(&mut *conn)
                .await?;
        match status {
            Some(status) if status != self.status_id => {
                issues::reopen(conn, self.workspace_id, self.id, actor, Some(status)).await
            }
            _ => Ok(()),
        }
    }
}

/// Gives an issue that was asked for to the first agent of its role that takes issues in the project, by turns as in
/// `performers`. Without one it waits for a person.
async fn hand(conn: &mut PgConnection, issue: Uuid) -> R<()> {
    sqlx::query(
        "UPDATE issues i SET status_id = s.id, assignee_id = s.agent_id
         FROM (SELECT s.id, s.agent_id FROM issues i, jsonb_array_elements(performers(i.id)) WITH ORDINALITY AS x(p, n)
               JOIN statuses s ON s.agent_id = (x.p ->> 'id')::uuid
               WHERE i.id = $1 AND takes(i.project_id, s.agent_id) ORDER BY x.n LIMIT 1) s
         WHERE i.id = $1",
    )
    .bind(issue)
    .execute(conn)
    .await?;
    Ok(())
}

/// Where an agent's move of an issue leads. What another role has asked for needs no person: in the status where one would
/// look at it, because the path leads there and no agent takes it on, it is completed.
pub(crate) async fn settled(conn: &mut PgConnection, issue: Uuid, status: Uuid) -> R<Uuid> {
    Ok(sqlx::query_scalar(
        "SELECT d.id FROM issues i JOIN statuses s ON s.id = $2 AND s.type = 'started'
         JOIN LATERAL (SELECT id FROM statuses WHERE workspace_id = i.workspace_id AND type = 'completed'
                       ORDER BY position LIMIT 1) d ON true
         WHERE i.id = $1 AND i.request_id IS NOT NULL AND (
             SELECT bool_or(w.to_id = s.id) AND NOT bool_or(w.status_id = s.id
                        AND step_agent(w.kind, i.workspace_id, i.project_id) IS NOT NULL)
             FROM workflow_steps w WHERE w.workspace_id = i.workspace_id)",
    )
    .bind(issue)
    .bind(status)
    .fetch_optional(conn)
    .await?
    .unwrap_or(status))
}

/// One thing asked for.
#[derive(Clone, Serialize, Deserialize)]
pub struct Item {
    title: String,
    task: String,
}

#[derive(FromRow)]
struct Request {
    id: Uuid,
    agent_id: Option<Uuid>,
    role_id: Option<Uuid>,
    items: Db<Vec<Item>>,
    state: String,
    comment_id: Option<Uuid>,
}

/// Everything asked for becomes issues of the role, and the issue it is for waits until they are done. An artist, a modeller
/// and an animator make a reference, a model and an animation; the rest, and a second role of the same skill, get
/// ordinary issues.
async fn begin(conn: &mut PgConnection, work: &Work, request: &Request, person: Uuid) -> R<()> {
    let gone = E::Conflict("The role is no longer in the team.");
    let role: Option<(String, bool)> = sqlx::query_as(&format!(
        "SELECT t.skill, t.id = (SELECT s.id FROM skilled_role($1, $2, t.skill) s) FROM team($1, $2) t
         WHERE COALESCE(t.base_id, t.id) = $3 AND {ASKED}"
    ))
    .bind(work.workspace_id)
    .bind(work.project_id)
    .bind(request.role_id)
    .fetch_optional(&mut *conn)
    .await?;
    let (Some((skill, first)), Some(role)) = (role, request.role_id) else {
        return Err(gone);
    };
    let made = match skill.as_str() {
        "artist" => Some("reference"),
        "modeller" => Some("model"),
        "animator" => Some("animation"),
        _ => None,
    }
    .filter(|_| first);
    let actor = request.agent_id.unwrap_or(person);
    let mut waits_for = Vec::new();
    for item in request.items.iter() {
        let task = format!(
            "{}\n\n{} “{}” waits for this: read it for what the result is needed for.",
            item.task, work.identifier, work.title
        );
        let changes = Changes {
            title: Some(item.title.clone()),
            project_id: Some(work.project_id),
            parent_id: Some(Some(work.id)),
            priority: Some(work.priority),
            role: made.is_none().then(|| Some(role.to_string())),
            ..Changes::default()
        };
        // Reviews of a model wait for whoever made it, and that has to be a person.
        let creator = if made.is_some() { work.person } else { actor };
        let id = issues::insert_issue(conn, work.workspace_id, creator, changes).await?;
        // An agent's text must never claim the draft attachments of a person.
        sqlx::query("UPDATE issues SET description = $2, request_id = $3 WHERE id = $1")
            .bind(id)
            .bind(task)
            .bind(request.id)
            .execute(&mut *conn)
            .await?;
        if let Some(kind) = made {
            models::requested(conn, id, actor, kind).await?;
        } else {
            hand(conn, id).await?;
        }
        waits_for.push(id);
    }
    issues::add_blockers(conn, work.workspace_id, actor, work.id, &waits_for).await
}

/* ---------- Handlers ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    /// A name or an id.
    role: String,
    items: Vec<Item>,
    /// The comment of a person that allows it.
    approval_id: Option<Uuid>,
}

/// An agent asks another role for something its issue needs.
pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let work = work(&mut tx, ws.id, id).await?;
    if ["completed", "canceled"].contains(&work.status_type.as_str()) {
        return Err(E::Conflict("The issue is closed."));
    }
    let asker = work.asker(&mut tx, viewer.id).await?;
    let asked: Member = sqlx::query_as(&format!(
        "SELECT {MEMBER} FROM team($1, $2) t WHERE {ASKED}
           AND (t.id::text = $3 OR t.base_id::text = $3 OR lower(t.name) = lower($3))
         ORDER BY t.project_id NULLS LAST LIMIT 1"
    ))
    .bind(ws.id)
    .bind(work.project_id)
    .bind(input.role.trim())
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::Bad("The project's team has no such role to ask."))?;

    let count = input.items.len() as i32;
    if !(1..=MOST).contains(&count) {
        return Err(E::Bad("Ask for 1 to 5 things at once."));
    }
    let mut items = Vec::new();
    for item in &input.items {
        items.push(Item {
            title: issues::clean_title(&item.title)?,
            task: text(
                &item.task,
                10_000,
                "Describe what you ask for, up to 10,000 characters.",
            )?,
        });
    }

    let (depth, before): (i64, bool) = sqlx::query_as(
        "WITH RECURSIVE up(issue_id, role, depth) AS (
             SELECT q.issue_id, q.from_role_id, 1::bigint FROM issues i JOIN role_requests q ON q.id = i.request_id WHERE i.id = $1
             UNION ALL
             SELECT q.issue_id, q.from_role_id, up.depth + 1
             FROM up JOIN issues i ON i.id = up.issue_id JOIN role_requests q ON q.id = i.request_id WHERE up.depth < 10)
         SELECT COALESCE(max(depth), 0), COALESCE(bool_or(role = $2), false) FROM up",
    )
    .bind(id)
    .bind(asked.id)
    .fetch_one(&mut *tx)
    .await?;
    if before || asked.id == asker.id {
        return Err(E::Conflict(
            "That role waits for this work itself. Do it without asking, or ask the owner.",
        ));
    }
    if depth >= DEEPEST {
        return Err(E::Conflict(
            "Three roles wait for this work already. Do it without asking, or ask the owner.",
        ));
    }

    if let Some(comment) = input.approval_id {
        let fits: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM comments c JOIN members m ON m.user_id = c.author_id AND m.workspace_id = $3
                            WHERE c.id = $1 AND c.issue_id = $2)
                AND NOT EXISTS (SELECT 1 FROM role_requests WHERE approval_id = $1)",
        )
        .bind(comment)
        .bind(id)
        .bind(ws.id)
        .fetch_one(&mut *tx)
        .await?;
        if !fits {
            return Err(E::Bad(
                "Only a person's comment on this issue can allow a request, and each allows one.",
            ));
        }
    }
    let had: i64 = sqlx::query_scalar(
        "SELECT COALESCE(sum(jsonb_array_length(items)), 0)::bigint FROM role_requests
         WHERE issue_id = $1 AND role_id = $2 AND state = 'granted'",
    )
    .bind(id)
    .bind(asked.id)
    .fetch_one(&mut *tx)
    .await?;
    let granted = match asker.may(&asked) {
        _ if input.approval_id.is_some() => true,
        ("free", max) => had + i64::from(count) <= i64::from(max),
        ("ask", _) => false,
        _ => {
            return Err(E::Conflict(
                "Your role may not ask this one. Do it without asking, or ask the owner.",
            ));
        }
    };

    // Only the last question stands.
    sqlx::query("DELETE FROM role_requests WHERE issue_id = $1 AND state = 'asked'")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let comment = if granted {
        None
    } else {
        let list: Vec<String> = items
            .iter()
            .enumerate()
            .map(|(n, item)| format!("{}. **{}**\n\n{}", n + 1, item.title, item.task))
            .collect();
        let body = format!(
            "I need the role “{}” to make this before I can go on. Allow it or decline it on the page of the issue.\n\n{}",
            asked.name,
            list.join("\n\n")
        );
        Some(comments::insert(&mut tx, id, viewer.id, &body, None, Ask::Answer).await?)
    };
    let request: Request = sqlx::query_as(
        "INSERT INTO role_requests (issue_id, agent_id, from_role_id, role_id, role_name, items, state, comment_id, approval_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, agent_id, role_id, items, state, comment_id",
    )
    .bind(id)
    .bind(viewer.id)
    .bind(asker.id)
    .bind(asked.id)
    .bind(&asked.name)
    .bind(Db(&items))
    .bind(if granted { "granted" } else { "asked" })
    .bind(comment)
    .bind(input.approval_id)
    .fetch_one(&mut *tx)
    .await?;
    if granted {
        begin(&mut tx, &work, &request, work.person).await?;
    }
    work.put_back(&mut tx, viewer.id).await?;
    let requests = of_issue(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(json!({"granted": granted, "requests": requests})))
}

async fn of_issue(conn: &mut PgConnection, issue: Uuid) -> R<Value> {
    let found: Option<Value> = sqlx::query_scalar(&format!(
        "SELECT {REQUESTS_JSON} FROM issues i JOIN workspaces t ON t.id = i.workspace_id WHERE i.id = $1"
    ))
    .bind(issue)
    .fetch_one(conn)
    .await?;
    Ok(found.unwrap_or_else(|| json!([])))
}

#[derive(Deserialize)]
pub struct Decision {
    allow: bool,
}

/// A person allows a request or declines it; either way the agent goes on.
pub async fn decide(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier, request)): P<(String, String, Uuid)>,
    J(input): J<Decision>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let work = work(&mut tx, ws.id, id).await?;
    let request: Request = sqlx::query_as(
        "SELECT id, agent_id, role_id, items, state, comment_id FROM role_requests WHERE id = $1 AND issue_id = $2",
    )
    .bind(request)
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .filter(|r: &Request| r.state == "asked")
    .ok_or(E::Conflict("The request has already been decided on."))?;
    sqlx::query("UPDATE role_requests SET state = $2 WHERE id = $1")
        .bind(request.id)
        .bind(if input.allow { "granted" } else { "declined" })
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE issues SET question_id = NULLIF(question_id, $2), updated_at = now() WHERE id = $1",
    )
    .bind(id)
    .bind(request.comment_id)
    .execute(&mut *tx)
    .await?;
    if input.allow {
        begin(&mut tx, &work, &request, viewer.id).await?;
    }
    let requests = of_issue(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(json!({"requests": requests})))
}

#[derive(Deserialize)]
pub struct ReturnInput {
    comment: String,
}

/// The asker sends back what it has got, with what to change, and waits for it again.
pub async fn send_back(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<ReturnInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let id = issues::issue_id(&app.pool, ws.id, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let asked: Option<(Uuid, i32)> = sqlx::query_as(
        "SELECT q.issue_id, i.request_returns FROM issues i JOIN role_requests q ON q.id = i.request_id WHERE i.id = $1",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?;
    let (asker, returns) = asked.ok_or(E::Conflict("No other role has asked for this issue."))?;
    let asker = work(&mut tx, ws.id, asker).await?;
    asker.asker(&mut tx, viewer.id).await?;
    let result = work(&mut tx, ws.id, id).await?;
    if result.status_type != "completed" {
        return Err(E::Conflict("There is no result to send back yet."));
    }
    if returns >= RETURNS {
        return Err(E::Conflict(
            "It has already been sent back twice. Take it as it is, or ask the owner.",
        ));
    }
    sqlx::query("UPDATE issues SET request_returns = request_returns + 1 WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    comments::insert(&mut tx, id, viewer.id, &input.comment, None, Ask::Nothing).await?;
    if result.is_model {
        models::redo(&mut tx, id, viewer.id).await?;
    } else {
        // It goes back to whoever did it.
        let status: Option<Uuid> = sqlx::query_scalar(
            "SELECT s.id FROM issues i JOIN statuses s ON s.agent_id = i.assignee_id WHERE i.id = $1",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
        issues::reopen(&mut tx, ws.id, id, viewer.id, status).await?;
    }
    asker.put_back(&mut tx, viewer.id).await?;
    let requests = of_issue(&mut tx, asker.id).await?;
    tx.commit().await?;
    Ok(Json(json!({"requests": requests})))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn member(id: u128, skill: &str, asks: Vec<Rule>) -> Member {
        Member {
            id: Uuid::from_u128(id),
            name: skill.into(),
            skill: skill.into(),
            summary: String::new(),
            asks: Db(asks),
        }
    }

    #[test]
    fn the_owner_s_rule_goes_before_the_standard_one() {
        let artist = member(1, "artist", vec![]);
        assert_eq!(member(2, "modeller", vec![]).may(&artist), ("free", 5));
        assert_eq!(artist.may(&member(2, "modeller", vec![])), ("no", 1));
        let rule = Rule {
            role_id: artist.id,
            mode: "ask".into(),
            max: 2,
        };
        assert_eq!(member(2, "modeller", vec![rule]).may(&artist), ("ask", 2));
    }
}
