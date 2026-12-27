//! Bug reports from a project's game or site ("Bug intake" in `docs/api.md`). People of the workspace turn the link
//! on, choose the status and the labels of new reports, re-issue or remove the link. The app that sends a report only
//! tells what happened: title, text, its own fields and screenshots. The token is shown once, the database keeps its
//! SHA-256. Reports are created by the workspace's `intake` user, which is neither a person nor an agent.

use crate::{
    App, E, J, P, R, attachments,
    auth::{Viewer, access, invite_token, sha256_hex},
    issues::{self, Changes},
};
use axum::{Json, extract::State, http::StatusCode};
use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

/// The name of the author of reports and of requests from forms (`deal_forms.rs`).
const AUTHOR: &str = "Intake";
/// Reports of one project an hour: the token lives inside a game, anyone can take it from there.
const HOURLY: i64 = 60;
const MAX_SCREENSHOTS: usize = 3;
const MAX_SCREENSHOT: usize = 5 * 1024 * 1024;
const MAX_TEXT: usize = 20_000;
const MAX_DETAILS: usize = 30;
const MAX_KEY: usize = 60;
const MAX_VALUE: usize = 500;
/// A report with all its screenshots in base64, or a request with its files (`deal_forms.rs`).
pub const MAX_BODY: usize = 24 * 1024 * 1024;
const MISSING: E = E::NotFound("Bug intake is not turned on in this project.");
const BAD_SCREENSHOT: E = E::Bad("A screenshot must be a PNG, JPEG or WebP in base64, up to 5 MB.");

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Intake {
    status_id: Uuid,
    label_ids: Vec<Uuid>,
    issued_at: DateTime<Utc>,
}

async fn load(pool: &PgPool, project: Uuid) -> R<Option<Intake>> {
    Ok(sqlx::query_as(
        "SELECT b.status_id, b.issued_at,
                ARRAY(SELECT l.label_id FROM bug_intake_labels l JOIN labels n ON n.id = l.label_id
                      WHERE l.project_id = b.project_id ORDER BY lower(n.name), n.id) AS label_ids
         FROM bug_intakes b WHERE b.project_id = $1",
    )
    .bind(project)
    .fetch_optional(pool)
    .await?)
}

pub(crate) async fn project(pool: &PgPool, workspace: Uuid, id: Uuid) -> R<()> {
    let found: Option<(Uuid,)> =
        sqlx::query_as("SELECT id FROM projects WHERE id = $1 AND workspace_id = $2")
            .bind(id)
            .bind(workspace)
            .fetch_optional(pool)
            .await?;
    found.map(|_| ()).ok_or(E::NotFound("Project not found."))
}

/* ---------- Settings ---------- */

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    project(&app.pool, ws.id, id).await?;
    Ok(Json(json!({"intake": load(&app.pool, id).await?})))
}

/// Turns the intake on or gives it a new token; the old one stops working. A new intake puts reports where a new issue
/// goes by default, the first backlog status, or the first unstarted one.
pub async fn issue(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    project(&app.pool, ws.id, id).await?;
    let token = invite_token();
    sqlx::query(
        "INSERT INTO bug_intakes (project_id, token_hash, status_id)
         SELECT $1, $2, id FROM statuses WHERE workspace_id = $3 AND type IN ('backlog', 'unstarted') AND agent_id IS NULL
         ORDER BY type = 'backlog' DESC, position LIMIT 1
         ON CONFLICT (project_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, issued_at = now()",
    )
    .bind(id)
    .bind(sha256_hex(&token))
    .bind(ws.id)
    .execute(&app.pool)
    .await?;
    Ok(Json(
        json!({"intake": load(&app.pool, id).await?, "token": token}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    status_id: Option<Uuid>,
    label_ids: Option<Vec<Uuid>>,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Settings>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    project(&app.pool, ws.id, id).await?;
    let mut tx = app.pool.begin().await?;
    let found: Option<(Uuid,)> =
        sqlx::query_as("SELECT project_id FROM bug_intakes WHERE project_id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    found.ok_or(MISSING)?;
    if let Some(status) = input.status_id {
        let updated = sqlx::query(
            "UPDATE bug_intakes SET status_id = $2 WHERE project_id = $1
               AND EXISTS (SELECT 1 FROM statuses WHERE id = $2 AND workspace_id = $3)",
        )
        .bind(id)
        .bind(status)
        .bind(ws.id)
        .execute(&mut *tx)
        .await?;
        if updated.rows_affected() == 0 {
            return Err(E::Bad("Choose a status of this workspace."));
        }
    }
    if let Some(mut labels) = input.label_ids {
        labels.sort();
        labels.dedup();
        sqlx::query("DELETE FROM bug_intake_labels WHERE project_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
        let added = sqlx::query(
            "INSERT INTO bug_intake_labels (project_id, label_id)
             SELECT $1, id FROM labels WHERE workspace_id = $3 AND id = ANY($2)",
        )
        .bind(id)
        .bind(&labels)
        .bind(ws.id)
        .execute(&mut *tx)
        .await?;
        if added.rows_affected() != labels.len() as u64 {
            return Err(E::Bad("Choose labels of this workspace."));
        }
    }
    tx.commit().await?;
    Ok(Json(json!({"intake": load(&app.pool, id).await?})))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    project(&app.pool, ws.id, id).await?;
    sqlx::query("DELETE FROM bug_intakes WHERE project_id = $1")
        .bind(id)
        .execute(&app.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- Reports ---------- */

#[derive(Deserialize)]
pub struct Report {
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    details: Map<String, Value>,
    #[serde(default)]
    screenshots: Vec<String>,
}

/// A table cell: one line, no column breaks.
fn cell(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('|', "\\|")
        .replace(['\r', '\n'], " ")
}

/// The app's own fields as a Markdown table, in the order of their names.
fn details(fields: &Map<String, Value>) -> R<String> {
    const BAD: E = E::Bad(
        "details takes up to 30 fields: a name up to 60 characters and a value that is a string up to 500 characters, a number or true/false.",
    );
    if fields.len() > MAX_DETAILS {
        return Err(BAD);
    }
    let mut table = String::from("| Field | Value |\n| --- | --- |");
    for (key, value) in fields {
        let value = match value {
            Value::String(text) => text.clone(),
            Value::Number(number) => number.to_string(),
            Value::Bool(flag) => flag.to_string(),
            _ => return Err(BAD),
        };
        let key = key.trim();
        if key.is_empty() || key.chars().count() > MAX_KEY || value.chars().count() > MAX_VALUE {
            return Err(BAD);
        }
        table.push_str(&format!("\n| {} | {} |", cell(key), cell(&value)));
    }
    Ok(table)
}

/// A file in base64, plain or as a `data:` address, up to `max` bytes.
pub(crate) fn decode(encoded: &str, max: usize) -> Option<Vec<u8>> {
    let encoded = match encoded.strip_prefix("data:") {
        Some(url) => url.split_once(";base64,")?.1,
        None => encoded,
    };
    if encoded.len() > max.div_ceil(3) * 4 {
        return None;
    }
    STANDARD
        .decode(encoded)
        .ok()
        .filter(|bytes| bytes.len() <= max)
}

/// The picture and its extension, by the first bytes: the file is kept as it came.
fn screenshot(encoded: &str) -> R<(Vec<u8>, &'static str)> {
    let bytes = decode(encoded, MAX_SCREENSHOT).ok_or(BAD_SCREENSHOT)?;
    let extension = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "jpg"
    } else if bytes.len() > 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        "webp"
    } else {
        return Err(BAD_SCREENSHOT);
    };
    Ok((bytes, extension))
}

/// The workspace's author of reports, made on its first report.
pub(crate) async fn author(pool: &PgPool, workspace: Uuid) -> R<Uuid> {
    sqlx::query(
        "INSERT INTO users (kind, name, workspace_id) VALUES ('intake', $2, $1)
         ON CONFLICT (workspace_id) WHERE kind = 'intake' DO NOTHING",
    )
    .bind(workspace)
    .bind(AUTHOR)
    .execute(pool)
    .await?;
    let (id,): (Uuid,) =
        sqlx::query_as("SELECT id FROM users WHERE workspace_id = $1 AND kind = 'intake'")
            .bind(workspace)
            .fetch_one(pool)
            .await?;
    Ok(id)
}

/// `POST /api/v1/intake/{token}`: no account, the token is the whole access.
pub async fn report(
    State(app): State<App>,
    P(token): P<String>,
    J(report): J<Report>,
) -> R<(StatusCode, Json<Value>)> {
    let found: Option<(Uuid, Uuid, Uuid, Vec<Uuid>)> = sqlx::query_as(
        "SELECT b.project_id, p.workspace_id, b.status_id,
                ARRAY(SELECT label_id FROM bug_intake_labels l WHERE l.project_id = b.project_id)
         FROM bug_intakes b JOIN projects p ON p.id = b.project_id
         WHERE b.token_hash = $1 AND p.archived_at IS NULL",
    )
    .bind(sha256_hex(&token))
    .fetch_optional(&app.pool)
    .await?;
    let (project, workspace, status, labels) =
        found.ok_or(E::NotFound("Bug intake link not found."))?;

    let title = issues::clean_title(&report.title)?;
    let text = report.description.trim();
    if text.chars().count() > MAX_TEXT {
        return Err(E::Bad("The description takes up to 20,000 characters."));
    }
    if report.screenshots.len() > MAX_SCREENSHOTS {
        return Err(E::Bad("A report can have up to 3 screenshots."));
    }
    let mut parts = Vec::new();
    if !text.is_empty() {
        parts.push(text.to_owned());
    }
    if !report.details.is_empty() {
        parts.push(details(&report.details)?);
    }
    let shots = report
        .screenshots
        .iter()
        .map(|encoded| screenshot(encoded))
        .collect::<R<Vec<_>>>()?;
    if !shots.is_empty() {
        app.storage()?;
    }

    let (recent,): (i64,) = sqlx::query_as(
        "SELECT count(*) FROM issues i JOIN users u ON u.id = i.creator_id
         WHERE i.project_id = $1 AND u.kind = 'intake' AND i.created_at > now() - interval '1 hour'
           AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.issue_id = i.id)",
    )
    .bind(project)
    .fetch_one(&app.pool)
    .await?;
    if recent >= HOURLY {
        return Err(E::TooMany);
    }
    let author = author(&app.pool, workspace).await?;
    for (number, (bytes, extension)) in shots.into_iter().enumerate() {
        let name = format!("screenshot-{}.{extension}", number + 1);
        let (_, markdown) = attachments::put_draft(&app, workspace, author, &name, bytes).await?;
        parts.push(markdown);
    }

    let changes = Changes {
        title: Some(title),
        description: Some(parts.join("\n\n")),
        status_id: Some(status),
        label_ids: Some(labels),
        project_id: Some(Some(project)),
        ..Changes::default()
    };
    let id = issues::create_issue(&app, workspace, author, changes).await?;
    let (identifier,): (String,) = sqlx::query_as(
        "SELECT w.key || '-' || i.number FROM issues i JOIN workspaces w ON w.id = i.workspace_id WHERE i.id = $1",
    )
    .bind(id)
    .fetch_one(&app.pool)
    .await?;
    Ok((StatusCode::CREATED, Json(json!({"identifier": identifier}))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn details_make_a_table_of_one_line_cells() {
        let fields = json!({"version": "1.2 | beta", "fps": 60, "vr": false, "log": "a\nb"});
        let table = details(fields.as_object().unwrap()).ok().unwrap();
        assert_eq!(
            table,
            "| Field | Value |\n| --- | --- |\n| fps | 60 |\n| log | a b |\n| version | 1.2 \\| beta |\n| vr | false |"
        );
        assert!(details(json!({"nested": {"a": 1}}).as_object().unwrap()).is_err());
        assert!(details(json!({" ": "x"}).as_object().unwrap()).is_err());
    }

    #[test]
    fn screenshots_are_known_pictures() {
        let png = STANDARD.encode(b"\x89PNG\r\n\x1a\n....");
        assert_eq!(screenshot(&png).ok().map(|s| s.1), Some("png"));
        let jpeg = format!(
            "data:image/jpeg;base64,{}",
            STANDARD.encode([0xff, 0xd8, 0xff, 0xe0])
        );
        assert_eq!(screenshot(&jpeg).ok().map(|s| s.1), Some("jpg"));
        let webp = STANDARD.encode(b"RIFF\0\0\0\0WEBPVP8 ");
        assert_eq!(screenshot(&webp).ok().map(|s| s.1), Some("webp"));
        assert!(screenshot(&STANDARD.encode(b"<svg></svg>")).is_err());
        assert!(screenshot("not base64").is_err());
    }
}
