//! The owner's rules for agents: common ones, those of a project and notes on a computer ("Rules for agents" in
//! `docs/api.md`). They are put together only here, so what the site shows is what an agent gets. Files of projects stay
//! as they are: AGENTS.md is read by the agent's own program.

use crate::{
    App, E, J, P, Q, R,
    auth::{Role, Viewer, access},
    automation::announce,
    computers, present, roles,
};
use axum::{Json, extract::State, http::StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

/// The common rules of a workspace whose owner has not written any.
const STANDARD: &str = include_str!("rules.md");
/// The longest rules, common or of a project.
const LONGEST: usize = 10_000;

const PREAMBLE: &str = "These are the rules of the owner for agents. What Domovoi itself tells you about its commands, \
statuses and the main branch stays in force. Where the rest disagrees, the narrower wins: the issue, then the rules of its \
project given here or with the issue, then the project's own AGENTS.md or CLAUDE.md, then the common rules.";

/// Rules may be empty, unlike names.
pub fn clean(value: &str, max: usize, error: &'static str) -> R<String> {
    let value = value.trim();
    if value.chars().count() > max {
        return Err(E::Bad(error));
    }
    Ok(value.to_owned())
}

fn clean_rules(value: &str) -> R<String> {
    clean(value, LONGEST, "Rules take up to 10,000 characters.")
}

/// The parts that have a text, each under its heading; empty when none has.
fn written(common: &str, project: Option<(&str, &str)>, computer: Option<(&str, &str)>) -> String {
    let mut parts = vec![("Common rules".to_owned(), common)];
    parts.extend(project.map(|(name, text)| (format!("The project “{name}”"), text)));
    parts.extend(computer.map(|(name, text)| (format!("This computer, “{name}”"), text)));
    let parts: Vec<String> = parts
        .into_iter()
        .filter(|(_, text)| !text.trim().is_empty())
        .map(|(title, text)| format!("## {title}\n\n{}", text.trim()))
        .collect();
    if parts.is_empty() {
        return String::new();
    }
    format!("# Rules for agents\n\n{PREAMBLE}\n\n{}", parts.join("\n\n"))
}

#[derive(sqlx::FromRow)]
struct Row {
    common: Option<String>,
    project: Option<String>,
    project_rules: Option<String>,
    computer: Option<String>,
    notes: Option<String>,
}

/// What an agent is told as it starts in this project on this computer. Its role and the team come only from an app that
/// asks for them: one before them has no `--role`.
pub async fn compose(
    conn: &mut PgConnection,
    workspace: Uuid,
    project: Option<Uuid>,
    computer: Option<Uuid>,
) -> R<String> {
    let row: Row = sqlx::query_as(
        "SELECT w.agent_rules AS common, p.name AS project, p.agent_rules AS project_rules, c.name AS computer, c.notes
         FROM workspaces w LEFT JOIN projects p ON p.id = $2 AND p.workspace_id = w.id
         LEFT JOIN computers c ON c.id = $3 AND c.workspace_id = w.id
         WHERE w.id = $1",
    )
    .bind(workspace)
    .bind(project)
    .bind(computer)
    .fetch_one(conn)
    .await?;
    // Not 404: an app takes that for an API without rules.
    if project.is_some() && row.project.is_none() || computer.is_some() && row.computer.is_none() {
        return Err(E::Bad("There is no such project or computer."));
    }
    Ok(written(
        row.common.as_deref().unwrap_or(STANDARD),
        row.project.as_deref().zip(row.project_rules.as_deref()),
        row.computer.as_deref().zip(row.notes.as_deref()),
    ))
}

pub async fn get(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let (own, projects): (Option<String>, Value) = sqlx::query_as(
        "SELECT w.agent_rules, (SELECT COALESCE(json_object_agg(p.id, p.agent_rules), '{}') FROM projects p
                                WHERE p.workspace_id = w.id AND p.agent_rules <> '' AND p.archived_at IS NULL)
         FROM workspaces w WHERE w.id = $1",
    )
    .bind(ws.id)
    .fetch_one(&app.pool)
    .await?;
    let standard = STANDARD.trim();
    Ok(Json(json!({
        "custom": own.is_some(), "text": own.as_deref().unwrap_or(standard), "standard": standard, "projects": projects,
    })))
}

#[derive(Deserialize)]
pub struct Place {
    project: Option<Uuid>,
    /// An app is told of its own computer, whatever it asks for.
    computer: Option<Uuid>,
    /// The role the agent works in, by its id or skill; empty for work without one. The answer has the team then.
    role: Option<String>,
}

pub async fn text(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(place): Q<Place>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut conn = app.pool.acquire().await?;
    let computer = match ws.role {
        Role::App => computers::of(&mut conn, ws.id, &viewer).await?,
        _ => place.computer,
    };
    let mut parts = vec![compose(&mut conn, ws.id, place.project, computer).await?];
    let mut role = String::new();
    if let Some(name) = &place.role {
        role = roles::told(&mut conn, ws.id, place.project, name).await?;
        parts.push(role.clone());
        parts.push(roles::roster(&mut conn, ws.id, place.project).await?);
    }
    parts.retain(|part| !part.is_empty());
    Ok(Json(json!({ "text": parts.join("\n\n"), "role": role })))
}

#[derive(Deserialize)]
pub struct Common {
    /// `null` brings the standard text back; it has to be there, so that a request without it does not.
    #[serde(deserialize_with = "present")]
    text: Option<Option<String>>,
}

pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Common>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let text = input
        .text
        .flatten()
        .as_deref()
        .map(clean_rules)
        .transpose()?;
    let mut tx = app.pool.begin().await?;
    sqlx::query("UPDATE workspaces SET agent_rules = $2 WHERE id = $1")
        .bind(ws.id)
        // Saved unchanged, it goes on changing with the server.
        .bind(text.filter(|text| text != STANDARD.trim()))
        .execute(&mut *tx)
        .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct OfProject {
    text: String,
}

pub async fn put_project(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<OfProject>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let done = sqlx::query(
        "UPDATE projects SET agent_rules = $3 WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL",
    )
    .bind(id)
    .bind(ws.id)
    .bind(clean_rules(&input.text)?)
    .execute(&mut *tx)
    .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound("Project not found."));
    }
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_parts_with_a_text_are_told_from_the_widest_to_the_narrowest() {
        assert_eq!(written(" ", Some(("Farm", "")), None), "");
        let all = written(
            "Be brief.\n",
            Some(("Farm", "Use Unity 6.")),
            Some(("PC", "D:\\Unity")),
        );
        assert!(all.starts_with("# Rules for agents\n\nThese are the rules of the owner"));
        assert!(all.ends_with(
            "## Common rules\n\nBe brief.\n\n## The project “Farm”\n\nUse Unity 6.\n\n## This computer, “PC”\n\nD:\\Unity"
        ));
        assert!(!written("", Some(("Farm", "x")), Some(("PC", " "))).contains("PC"));
    }
}
