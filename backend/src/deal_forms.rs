//! Requests from the form of a project's site ("Request form" in `docs/api.md`). People of the workspace turn the link on
//! and say who leads what comes by it. The site only passes on what a visitor has typed: it is kept word for word in the
//! deal (`deals.rs`) and is data, never instructions. The token is shown once, the database keeps its SHA-256.

use crate::{
    App, E, J, P, R, User, attachments,
    auth::{Viewer, access, invite_token, sha256_hex},
    contacts::{self, Link},
    deals::{self, Start},
    intake::{author, decode, project},
    present,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{MapAccess, Visitor},
};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool, types::Json as Sql};
use std::fmt;
use uuid::Uuid;

/// Requests of one project an hour: the link is in the page of the site, anyone can take it from there.
const HOURLY: i64 = 60;
const MAX_TEXT: usize = 20_000;
const MAX_LINE: usize = 255;
const MAX_FIELDS: usize = 30;
const MAX_NAME: usize = 60;
const MAX_VALUE: usize = 2_000;
const MAX_FILES: usize = 5;
/// Of all the files together.
const MAX_FILES_SIZE: usize = 15 * 1024 * 1024;
const MISSING: E = E::NotFound("The request form is not turned on in this project.");

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Form {
    #[sqlx(json(nullable))]
    owner: Option<User>,
    issued_at: DateTime<Utc>,
}

async fn load(pool: &PgPool, project: Uuid) -> R<Option<Form>> {
    Ok(sqlx::query_as(
        "SELECT CASE WHEN u.id IS NOT NULL THEN json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) END AS owner,
                f.issued_at
         FROM deal_forms f LEFT JOIN users u ON u.id = f.owner_id WHERE f.project_id = $1",
    )
    .bind(project)
    .fetch_optional(pool)
    .await?)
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
    Ok(Json(json!({"form": load(&app.pool, id).await?})))
}

/// Turns the form on, with whoever does it leading its requests, or gives it a new token; the old one stops working.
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
        "INSERT INTO deal_forms (project_id, token_hash, owner_id) VALUES ($1, $2, $3)
         ON CONFLICT (project_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, issued_at = now()",
    )
    .bind(id)
    .bind(sha256_hex(&token))
    .bind(viewer.id)
    .execute(&app.pool)
    .await?;
    Ok(Json(
        json!({"form": load(&app.pool, id).await?, "token": token}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default, deserialize_with = "present")]
    owner_id: Option<Option<Uuid>>,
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
    if let Some(owner) = input.owner_id {
        deals::check_owner(&mut *app.pool.acquire().await?, ws.id, owner).await?;
        sqlx::query("UPDATE deal_forms SET owner_id = $2 WHERE project_id = $1")
            .bind(id)
            .bind(owner)
            .execute(&app.pool)
            .await?;
    }
    let form = load(&app.pool, id).await?.ok_or(MISSING)?;
    Ok(Json(json!({"form": form})))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    project(&app.pool, ws.id, id).await?;
    sqlx::query("DELETE FROM deal_forms WHERE project_id = $1")
        .bind(id)
        .execute(&app.pool)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- Requests ---------- */

#[derive(Debug, PartialEq, Serialize)]
struct Field {
    name: String,
    value: String,
}

/// The form's own fields in the order the site has sent them: a map of `serde_json` would sort them.
#[derive(Debug, Default)]
struct Fields(Vec<(String, Value)>);

impl<'de> Deserialize<'de> for Fields {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Pairs;
        impl<'de> Visitor<'de> for Pairs {
            type Value = Fields;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("an object with the fields of the form")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Fields, A::Error> {
                let mut pairs = Vec::new();
                while let Some(pair) = map.next_entry()? {
                    pairs.push(pair);
                }
                Ok(Fields(pairs))
            }
        }
        deserializer.deserialize_map(Pairs)
    }
}

#[derive(Deserialize)]
pub struct Input {
    #[serde(default)]
    text: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    company: String,
    #[serde(default)]
    fields: Fields,
    #[serde(default)]
    files: Vec<FileInput>,
}

#[derive(Deserialize)]
struct FileInput {
    name: String,
    /// Base64, plain or as a `data:` address.
    data: String,
}

#[derive(Debug, Serialize)]
struct Sent {
    /// The attachment of the issue. None: the storage has not taken it.
    id: Option<Uuid>,
    name: String,
    size: usize,
}

/// What a visitor has sent, as the deal keeps it.
#[derive(Debug, Serialize)]
struct Request {
    text: String,
    name: String,
    email: String,
    phone: String,
    company: String,
    fields: Vec<Field>,
    files: Vec<Sent>,
}

impl Input {
    /// The request and the bytes of its files, in the same order.
    fn check(self) -> R<(Request, Vec<Vec<u8>>)> {
        const LINE: E = E::Bad("name, email, phone and company take up to 255 characters each.");
        const FIELDS: E = E::Bad(
            "fields takes up to 30 fields: a name up to 60 characters and a value that is a string up to 2,000 characters, a number or true/false.",
        );
        let line = |value: String| match value.trim() {
            value if value.chars().count() > MAX_LINE => Err(LINE),
            value => Ok(value.to_owned()),
        };
        let text = self.text.trim().to_owned();
        if text.chars().count() > MAX_TEXT {
            return Err(E::Bad("The text takes up to 20,000 characters."));
        }
        if self.fields.0.len() > MAX_FIELDS {
            return Err(FIELDS);
        }
        let mut fields = Vec::new();
        for (name, value) in self.fields.0 {
            let value = match value {
                Value::String(text) => text.trim().to_owned(),
                Value::Number(number) => number.to_string(),
                Value::Bool(flag) => flag.to_string(),
                Value::Null => String::new(),
                _ => return Err(FIELDS),
            };
            let name = name.trim().to_owned();
            if name.is_empty()
                || name.chars().count() > MAX_NAME
                || value.chars().count() > MAX_VALUE
            {
                return Err(FIELDS);
            }
            fields.push(Field { name, value });
        }
        const FILES: E = E::Bad(
            "files takes up to 5 files, 15 MB in all: a name up to 255 characters and data in base64.",
        );
        if self.files.len() > MAX_FILES {
            return Err(FILES);
        }
        let (mut files, mut contents) = (Vec::new(), Vec::new());
        let mut room = MAX_FILES_SIZE;
        for file in self.files {
            let bytes = decode(&file.data, room).ok_or(FILES)?;
            let name = file.name.trim().to_owned();
            if bytes.is_empty() || name.is_empty() || name.chars().count() > MAX_LINE {
                return Err(FILES);
            }
            room -= bytes.len();
            files.push(Sent {
                id: None,
                name,
                size: bytes.len(),
            });
            contents.push(bytes);
        }
        let request = Request {
            text,
            name: line(self.name)?,
            email: line(self.email)?,
            phone: line(self.phone)?,
            company: line(self.company)?,
            fields,
            files,
        };
        if request.title().is_none() {
            return Err(E::Bad("The request is empty."));
        }
        Ok((request, contents))
    }
}

impl Request {
    /// What the deal is called until somebody sorts it out: the first line of whatever the visitor has filled in.
    fn title(&self) -> Option<String> {
        let fields = self.fields.iter().map(|field| &field.value);
        let filled = [
            &self.text,
            &self.name,
            &self.company,
            &self.email,
            &self.phone,
        ]
        .into_iter()
        .chain(fields)
        .chain(self.files.iter().map(|file| &file.name))
        .find(|value| !value.is_empty())?;
        let line = filled.lines().next().unwrap_or_default().trim();
        if line.chars().count() <= 90 {
            return Some(line.to_owned());
        }
        Some(format!(
            "{}…",
            line.chars().take(89).collect::<String>().trim_end()
        ))
    }
}

/// The card of whoever has sent the request: a known one by the email or the phone, left as it is, or a new one. None, if the
/// visitor has not said who they are. A mistyped email loses nothing: the request keeps it.
async fn contact(
    conn: &mut PgConnection,
    workspace: Uuid,
    author: Uuid,
    request: &Request,
) -> R<Option<Uuid>> {
    let email = contacts::clean_email(&request.email).ok().flatten();
    let short = |value: &str| value.chars().take(120).collect::<String>();
    let name = [
        &request.name,
        &request.company,
        &request.email,
        &request.phone,
    ]
    .into_iter()
    .find(|value| !value.is_empty());
    let Some(name) = name else {
        return Ok(None);
    };
    let links = match request.phone.as_str() {
        "" => vec![],
        phone => vec![Link::phone(phone)],
    };
    let known: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM contacts WHERE workspace_id = $1
           AND (lower(email) = lower($2) OR $2 IS NULL AND $3 <> '[]' AND links @> $3)
         ORDER BY created_at LIMIT 1",
    )
    .bind(workspace)
    .bind(&email)
    .bind(Sql(&links))
    .fetch_optional(&mut *conn)
    .await?;
    if known.is_some() {
        return Ok(known);
    }
    // Two requests at once from one address make one card.
    let id = sqlx::query_scalar(
        "INSERT INTO contacts (workspace_id, name, organization, email, links, creator_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (workspace_id, lower(email)) DO UPDATE SET updated_at = now() RETURNING id",
    )
    .bind(workspace)
    .bind(short(name))
    .bind(short(&request.company))
    .bind(&email)
    .bind(Sql(&links))
    .bind(author)
    .fetch_one(conn)
    .await?;
    Ok(Some(id))
}

/// `POST /api/v1/requests/{token}`: no account, the token is the whole access. The site hears only that it has arrived.
pub async fn receive(
    State(app): State<App>,
    P(token): P<String>,
    J(input): J<Input>,
) -> R<(StatusCode, Json<Value>)> {
    let found: Option<(Uuid, Uuid, Option<Uuid>)> = sqlx::query_as(
        "SELECT f.project_id, p.workspace_id, f.owner_id FROM deal_forms f JOIN projects p ON p.id = f.project_id
         WHERE f.token_hash = $1 AND p.archived_at IS NULL",
    )
    .bind(sha256_hex(&token))
    .fetch_optional(&app.pool)
    .await?;
    let (project, workspace, owner) = found.ok_or(E::NotFound("Request form not found."))?;
    let (mut request, contents) = input.check()?;
    let recent: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM deals d JOIN issues i ON i.id = d.issue_id
         WHERE i.project_id = $1 AND d.request IS NOT NULL AND i.created_at > now() - interval '1 hour'",
    )
    .bind(project)
    .fetch_one(&app.pool)
    .await?;
    if recent >= HOURLY {
        return Err(E::TooMany);
    }
    let author = author(&app.pool, workspace).await?;
    let mut kept = String::new();
    for (file, bytes) in request.files.iter_mut().zip(contents) {
        match attachments::put_draft(&app, workspace, author, &file.name, bytes).await {
            Ok((id, _)) => {
                kept.push_str(&format!("attachment:{id} "));
                file.id = Some(id);
            }
            // No storage or no room in it: the client is not lost for that, and the deal says which file has not come.
            Err(error) => tracing::warn!(?error, %project, "keeping a file of a request"),
        }
    }
    let mut tx = app.pool.begin().await?;
    let start = Start {
        stage: "new",
        contact: contact(&mut tx, workspace, author, &request).await?,
        owner,
        request: Some(json!(request)),
    };
    let what = (project, request.title().unwrap_or_default(), String::new());
    let id = deals::insert(&mut tx, workspace, author, what, start).await?;
    attachments::take_drafts(&mut tx, workspace, id, author, &kept).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({"ok": true}))))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(value: &str) -> R<Request> {
        let (request, _) = serde_json::from_str::<Input>(value).unwrap().check()?;
        Ok(request)
    }

    #[test]
    fn fields_keep_the_order_of_the_form() {
        let request = read(
            r#"{"text": " Hi ", "fields": {"Service": "Site", "Budget": 500, "Again": true, "Empty": null}}"#,
        )
        .ok()
        .unwrap();
        let fields: Vec<_> = request
            .fields
            .iter()
            .map(|f| (f.name.as_str(), f.value.as_str()))
            .collect();
        assert_eq!(
            fields,
            [
                ("Service", "Site"),
                ("Budget", "500"),
                ("Again", "true"),
                ("Empty", "")
            ]
        );
        assert_eq!(request.text, "Hi");
        assert!(read(r#"{"text": "x", "fields": {"a": [1]}}"#).is_err());
        assert!(read(r#"{"text": "x", "fields": {" ": "1"}}"#).is_err());
    }

    #[test]
    fn files_come_in_base64_with_a_name() {
        let sent = |files: Value| read(&json!({"files": files}).to_string());
        let request = sent(json!([
            {"name": " brief.txt ", "data": "SGk="},
            {"name": "b.png", "data": "data:image/png;base64,SGk="}
        ]))
        .ok()
        .unwrap();
        assert_eq!(request.title().as_deref(), Some("brief.txt"));
        assert_eq!((request.files[1].size, request.files[1].id), (2, None));
        let file = |name: &str, data: &str| json!({"name": name, "data": data});
        for bad in [
            json!([file("a", "")]),
            json!([file(" ", "SGk=")]),
            json!([file("a", "not base64")]),
            json!(vec![file("a", "SGk="); 6]),
        ] {
            assert!(sent(bad.clone()).is_err(), "{bad}");
        }
        let half = "A".repeat(MAX_FILES_SIZE / 2 / 3 * 4);
        assert!(sent(json!(vec![file("a", &half); 2])).is_ok());
        assert!(sent(json!(vec![file("a", &half); 3])).is_err(), "together");
    }

    #[test]
    fn a_request_is_called_by_what_is_filled_in() {
        let title = |value| read(value).ok().and_then(|r| r.title());
        assert_eq!(
            title(r#"{"text": "A site\nfor a cafe"}"#).as_deref(),
            Some("A site")
        );
        assert_eq!(
            title(r#"{"name": "Anna", "phone": "1"}"#).as_deref(),
            Some("Anna")
        );
        assert_eq!(
            title(r#"{"fields": {"a": "", "b": "Site"}}"#).as_deref(),
            Some("Site")
        );
        assert_eq!(title(r#"{"text": "  ", "fields": {"a": ""}}"#), None);
        let long = format!(r#"{{"text": "{}"}}"#, "ж".repeat(200));
        assert_eq!(title(&long).unwrap().chars().count(), 90);
    }
}
