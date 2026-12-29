//! People and companies outside the workspace: whom the project is told about and how to reach them.
//! The correspondence with them is in `conversations.rs`.

use crate::{
    App, E, J, P, Q, R, User,
    auth::{Viewer, access},
    present, storage, text, unique,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

/// Where people are written to. The site names and draws them (`lib/channels.ts` there): a new one is added in both
/// places. The address of `email` is the contact's own field, the others are its links.
pub const CHANNELS: [&str; 18] = [
    "email",
    "telegram",
    "whatsapp",
    "vk",
    "instagram",
    "facebook",
    "x",
    "bluesky",
    "linkedin",
    "youtube",
    "tiktok",
    "twitch",
    "discord",
    "reddit",
    "steam",
    "github",
    "phone",
    "website",
];
pub const PAGE: i64 = 50;
const MAX_LINKS: usize = 30;

const NAME_ERROR: &str = "A contact name takes 1 to 120 characters.";
const TAKEN: &str = "A contact with this email already exists.";
pub const MISSING: &str = "Contact not found.";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Link {
    channel: String,
    /// A name in the network, a number or an address `https://…`.
    value: String,
}

impl Link {
    pub(crate) fn phone(number: &str) -> Self {
        Self {
            channel: "phone".into(),
            value: number.into(),
        }
    }
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Contact {
    id: Uuid,
    name: String,
    organization: String,
    email: Option<String>,
    #[sqlx(json)]
    links: Vec<Link>,
    note: String,
    #[sqlx(json)]
    creator: User,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    conversation_count: i64,
    /// When something was last sent to the contact or came from it.
    last_message_at: Option<DateTime<Utc>>,
}

const SELECT: &str = "SELECT k.id, k.name, k.organization, k.email, k.links, k.note,
        json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS creator,
        k.created_at, k.updated_at,
        (SELECT count(*) FROM conversations c WHERE c.contact_id = k.id AND ($2::uuid[] = '{}' OR c.project_id = ANY($2))) AS conversation_count,
        (SELECT max(m.sent_at) FROM messages m JOIN conversations c ON c.id = m.conversation_id
         WHERE c.contact_id = k.id AND ($2::uuid[] = '{}' OR c.project_id = ANY($2))) AS last_message_at
    FROM contacts k JOIN users u ON u.id = k.creator_id";

const SCOPE: &str = "k.workspace_id = $1 AND ($2::uuid[] = '{}' OR EXISTS
    (SELECT 1 FROM project_contacts pc WHERE pc.contact_id = k.id AND pc.project_id = ANY($2)))";

/// `projects`: only what they have of it; none are named, everything.
async fn one(pool: &PgPool, workspace: Uuid, projects: &[Uuid], id: Uuid) -> R<Contact> {
    sqlx::query_as(&format!("{SELECT} WHERE {SCOPE} AND k.id = $3"))
        .bind(workspace)
        .bind(projects)
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or(E::NotFound(MISSING))
}

/// What is typed in a search, for `position`: `%` and `_` are found as they are.
pub fn search(q: &str) -> R<String> {
    let q = q.trim().to_lowercase();
    if q.chars().count() > 200 {
        return Err(E::Bad("Invalid request parameters."));
    }
    Ok(q)
}

#[derive(Deserialize)]
pub struct Filter {
    #[serde(default)]
    project: Vec<Uuid>,
    #[serde(default)]
    q: String,
    #[serde(default)]
    offset: u32,
}

pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let q = search(&filter.q)?;
    const FOUND: &str = "(
            position($3 IN lower(k.name)) > 0 OR position($3 IN lower(k.organization)) > 0
            OR position($3 IN lower(k.email)) > 0
            OR EXISTS (SELECT 1 FROM jsonb_to_recordset(k.links) AS l(value text)
                       WHERE position($3 IN lower(l.value)) > 0))";
    let (total,): (i64,) = sqlx::query_as(&format!(
        "SELECT count(*) FROM contacts k WHERE {SCOPE} AND {FOUND}"
    ))
    .bind(ws.id)
    .bind(&filter.project)
    .bind(&q)
    .fetch_one(&app.pool)
    .await?;
    let contacts: Vec<Contact> = sqlx::query_as(&format!(
        "{SELECT} WHERE {SCOPE} AND {FOUND} ORDER BY lower(k.name), k.id LIMIT {PAGE} OFFSET $4"
    ))
    .bind(ws.id)
    .bind(&filter.project)
    .bind(&q)
    .bind(i64::from(filter.offset))
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"contacts": contacts, "total": total})))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    Ok(Json(
        json!({"contact": one(&app.pool, ws.id, &filter.project, id).await?}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewContact {
    project_id: Option<Uuid>,
    #[serde(flatten)]
    fields: ContactInput,
}

/// A new contact or changes of one: what is absent is empty or stays.
#[derive(Deserialize)]
pub struct ContactInput {
    name: Option<String>,
    organization: Option<String>,
    #[serde(default, deserialize_with = "present")]
    email: Option<Option<String>>,
    /// Replaces the whole list.
    links: Option<Vec<Link>>,
    note: Option<String>,
}

pub(crate) fn clean_email(email: &str) -> R<Option<String>> {
    let email = email.trim();
    if email.is_empty() {
        return Ok(None);
    }
    let whole = email.chars().count() <= 254 && !email.contains(|c: char| c.is_whitespace());
    match email.split_once('@') {
        Some((name, host))
            if whole && !name.is_empty() && !host.is_empty() && !host.contains('@') =>
        {
            Ok(Some(email.to_owned()))
        }
        _ => Err(E::Bad(
            "Check the email address. It should look like name@example.com.",
        )),
    }
}

fn clean_links(links: Vec<Link>) -> R<Vec<Link>> {
    let mut clean: Vec<Link> = Vec::new();
    for Link { channel, value } in links {
        // The address of the mail has a field of its own.
        if channel == "email" || !CHANNELS.contains(&channel.as_str()) {
            return Err(E::Bad("This social network is not on the list."));
        }
        let value = text(
            &value,
            300,
            "A social network address takes 1 to 300 characters.",
        )?;
        let link = Link { channel, value };
        if !clean.contains(&link) {
            clean.push(link);
        }
    }
    if clean.len() > MAX_LINKS {
        return Err(E::Bad("A contact can have up to 30 links."));
    }
    Ok(clean)
}

impl ContactInput {
    fn check(mut self) -> R<Self> {
        self.name = self.name.map(|n| text(&n, 120, NAME_ERROR)).transpose()?;
        self.organization = self.organization.map(|o| o.trim().to_owned());
        if self
            .organization
            .as_ref()
            .is_some_and(|o| o.chars().count() > 120)
        {
            return Err(E::Bad("The company or project takes up to 120 characters."));
        }
        self.email = match self.email {
            Some(email) => Some(clean_email(&email.unwrap_or_default())?),
            None => None,
        };
        self.links = self.links.map(clean_links).transpose()?;
        self.note = self.note.map(|n| n.trim().to_owned());
        if self
            .note
            .as_ref()
            .is_some_and(|n| n.chars().count() > 10_000)
        {
            return Err(E::Bad(
                "The note about a contact takes up to 10,000 characters.",
            ));
        }
        Ok(self)
    }
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(new): J<NewContact>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let input = new.fields.check()?;
    let mut tx = app.pool.begin().await?;
    // Reuse a known address for another project without overwriting the shared fields.
    let (id,): (Uuid,) = sqlx::query_as(
        "INSERT INTO contacts (workspace_id, name, organization, email, links, note, creator_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (workspace_id, lower(email)) DO UPDATE SET updated_at = now()
         WHERE $8::uuid IS NOT NULL AND ($9::uuid[] IS NULL OR EXISTS (
             SELECT 1 FROM project_contacts pc WHERE pc.contact_id = contacts.id AND pc.project_id = ANY($9)))
         RETURNING id",
    )
    .bind(ws.id)
    .bind(input.name.ok_or(E::Bad(NAME_ERROR))?)
    .bind(input.organization.unwrap_or_default())
    .bind(input.email.flatten())
    .bind(sqlx::types::Json(input.links.unwrap_or_default()))
    .bind(input.note.unwrap_or_default())
    .bind(viewer.id)
    .bind(new.project_id)
    // An assistant does not get at the card of a project it does not work with.
    .bind(&viewer.projects)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::Conflict(TAKEN))?;
    if let Some(project) = new.project_id {
        let linked = sqlx::query(
            "INSERT INTO project_contacts (project_id, contact_id)
             SELECT id, $3 FROM projects WHERE workspace_id = $1 AND id = $2",
        )
        .bind(ws.id)
        .bind(project)
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|e| unique(e, TAKEN))?;
        if linked.rows_affected() == 0 {
            return Err(E::Bad("Project not found in this workspace."));
        }
    }
    tx.commit().await?;
    Ok(Json(
        json!({"contact": one(&app.pool, ws.id, new.project_id.as_slice(), id).await?}),
    ))
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<ContactInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let input = input.check()?;
    sqlx::query(
        "UPDATE contacts SET name = COALESCE($3, name), organization = COALESCE($4, organization),
                email = CASE WHEN $5 THEN $6 ELSE email END,
                links = COALESCE($7, links), note = COALESCE($8, note), updated_at = now()
         WHERE id = $1 AND workspace_id = $2",
    )
    .bind(id)
    .bind(ws.id)
    .bind(input.name)
    .bind(input.organization)
    .bind(input.email.is_some())
    .bind(input.email.flatten())
    .bind(input.links.map(sqlx::types::Json))
    .bind(input.note)
    .execute(&app.pool)
    .await
    .map_err(|e| unique(e, TAKEN))?;
    Ok(Json(
        json!({"contact": one(&app.pool, ws.id, viewer.projects.as_deref().unwrap_or_default(), id).await?}),
    ))
}

/// Removing a contact from one project leaves the shared card and all other threads intact.
pub async fn unlink(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project, id)): P<(String, Uuid, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let removed = sqlx::query(
        "DELETE FROM project_contacts pc USING contacts k
         WHERE pc.contact_id = k.id AND k.workspace_id = $1 AND pc.project_id = $2 AND k.id = $3",
    )
    .bind(ws.id)
    .bind(project)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    if removed.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    sqlx::query("DELETE FROM conversations WHERE project_id = $1 AND contact_id = $2")
        .bind(project)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE deals SET contact_id = NULL WHERE contact_id = $2
           AND issue_id IN (SELECT id FROM issues WHERE project_id = $1)",
    )
    .bind(project)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    for table in ["issues", "recurrences"] {
        sqlx::query(&format!(
            "UPDATE {table} SET contact_id = NULL WHERE project_id = $1 AND contact_id = $2"
        ))
        .bind(project)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query("UPDATE contacts SET updated_at = now() WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    tokio::spawn(storage::sweep(app)); // the files of the letters
    Ok(StatusCode::NO_CONTENT)
}

/// The conversations with the contact go with it.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    let done = sqlx::query("DELETE FROM contacts WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(ws.id)
        .execute(&app.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    tokio::spawn(storage::sweep(app)); // the files of the letters
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_has_one_at_sign_and_no_spaces() {
        assert_eq!(
            clean_email(" anna@example.com ").ok(),
            Some(Some("anna@example.com".to_owned()))
        );
        assert_eq!(clean_email("  ").ok(), Some(None));
        for wrong in ["anna", "@example.com", "anna@", "a b@example.com", "a@b@c"] {
            assert!(clean_email(wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn links_are_of_known_networks_and_do_not_repeat() {
        let link = |channel: &str, value: &str| Link {
            channel: channel.into(),
            value: value.into(),
        };
        assert_eq!(
            clean_links(vec![
                link("telegram", " @anna "),
                link("telegram", "@anna"),
                link("telegram", "@anna_channel"),
            ])
            .ok(),
            Some(vec![
                link("telegram", "@anna"),
                link("telegram", "@anna_channel")
            ])
        );
        for wrong in [
            link("myspace", "anna"),
            link("email", "a@b.c"),
            link("vk", " "),
        ] {
            assert!(clean_links(vec![wrong]).is_err());
        }
    }
}
