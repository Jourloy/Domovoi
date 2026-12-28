//! Profile, workspaces, members and invites.

use crate::{
    App, E, J, P, R, User,
    auth::{self, Kind, Viewer, access},
    issues, labels, projects, statuses, text, unique,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

const NAME_ERROR: &str = "Enter a name, up to 80 characters.";

#[derive(Serialize, FromRow)]
struct WorkspaceRole {
    id: Uuid,
    slug: String,
    name: String,
    role: String,
}

/// What the tray app may expect of the server. The app updates by itself and a server of one's own does not, so the app
/// asks its owner to update a server with a smaller number. Raise it with `API` in `desktop/src/domovoi.js` when a new
/// app cannot work with an older server.
const API: u32 = 1;

pub async fn me(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    let workspaces: Vec<WorkspaceRole> = match viewer.kind {
        Kind::Human => sqlx::query_as(
            "SELECT w.id, w.slug, w.name, m.role FROM members m
             JOIN workspaces w ON w.id = m.workspace_id
             WHERE m.user_id = $1 ORDER BY lower(w.name), w.slug",
        )
        .bind(viewer.id),
        Kind::App(workspace) => sqlx::query_as(
            "SELECT id, slug, name, 'app'::text AS role FROM workspaces WHERE id = $1",
        )
        .bind(workspace),
    }
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({
        "user": viewer.user(),
        "admin": viewer.admin,
        "workspaces": workspaces,
        "selfHosted": app.cfg.self_hosted,
        "api": API,
        // On a server of one's own the app follows it: see `desktop/src/updates.js`.
        "version": app.updates.as_ref().map(|updates| &updates.version),
    })))
}

#[derive(Deserialize)]
pub struct NameInput {
    name: String,
}

pub async fn me_patch(
    viewer: Viewer,
    State(app): State<App>,
    J(input): J<NameInput>,
) -> R<Json<Value>> {
    viewer.human()?;
    let name = text(&input.name, 80, NAME_ERROR)?;
    let user: User =
        sqlx::query_as("UPDATE users SET name = $2 WHERE id = $1 RETURNING id, name, kind")
            .bind(viewer.id)
            .bind(&name)
            .fetch_one(&app.pool)
            .await?;
    Ok(Json(json!({"user": user})))
}

/// `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`
/// The start of issue numbers (`DOM-12`): `^[A-Z][A-Z0-9]{1,6}$`.
pub fn valid_key(key: &str) -> bool {
    let bytes = key.as_bytes();
    (2..=7).contains(&bytes.len())
        && bytes[0].is_ascii_uppercase()
        && bytes
            .iter()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

pub fn valid_slug(slug: &str) -> bool {
    let bytes = slug.as_bytes();
    (3..=40).contains(&bytes.len())
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        && bytes[0] != b'-'
        && bytes[bytes.len() - 1] != b'-'
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInput {
    name: String,
    slug: String,
    key: String,
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    J(input): J<WorkspaceInput>,
) -> R<Json<Value>> {
    viewer.human()?;
    let name = text(
        &input.name,
        80,
        "Enter a workspace name, up to 80 characters.",
    )?;
    if !valid_slug(&input.slug) {
        return Err(E::Bad(
            "The address takes 3 to 40 characters: lowercase Latin letters, digits and hyphens inside.",
        ));
    }
    if !valid_key(&input.key) {
        return Err(E::Bad(
            "The issue key takes 2 to 7 characters: uppercase Latin letters and digits, starting with a letter.",
        ));
    }
    let mut tx = app.pool.begin().await?;
    let (id,): (Uuid,) =
        sqlx::query_as("INSERT INTO workspaces (slug, name, key) VALUES ($1, $2, $3) RETURNING id")
            .bind(&input.slug)
            .bind(&name)
            .bind(&input.key)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| unique(e, "This address is already taken."))?;
    sqlx::query("INSERT INTO members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')")
        .bind(id)
        .bind(viewer.id)
        .execute(&mut *tx)
        .await?;
    statuses::insert_defaults(&mut tx, id).await?;
    labels::insert_defaults(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(
        json!({"workspace": {"id": id, "slug": input.slug, "name": name}}),
    ))
}

pub async fn bootstrap(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut workspace = ws.brief();
    let (key, archive): (String, Value) = sqlx::query_as(
        "SELECT key, jsonb_build_object('archiveAfter', archive_after, 'deleteAfter', delete_after)
         FROM workspaces WHERE id = $1",
    )
    .bind(ws.id)
    .fetch_one(&app.pool)
    .await?;
    workspace["key"] = key.into();
    workspace["archive"] = archive;
    let mut projects = projects::load(&app.pool, ws.id, None).await?;
    if let Some(reach) = &viewer.projects {
        projects.retain(|project| reach.contains(&project.id));
    }
    Ok(Json(json!({
        "workspace": workspace,
        "role": ws.role,
        "viewer": viewer.user(),
        "statuses": statuses::load(&app.pool, ws.id).await?,
        "members": members(&app.pool, ws.id).await?,
        "appearances": match viewer.kind {
            Kind::Human => crate::appearance::for_workspace(&app.pool, ws.id).await?,
            Kind::App(_) => json!({}),
        },
        "labels": labels::load(&app.pool, ws.id).await?,
        "projects": projects,
        "pinned": projects::pinned(&app.pool, ws.id, viewer.id).await?,
    })))
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<NameInput>,
) -> R<Json<Value>> {
    let mut ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    ws.name = text(
        &input.name,
        80,
        "Enter a workspace name, up to 80 characters.",
    )?;
    sqlx::query("UPDATE workspaces SET name = $2 WHERE id = $1")
        .bind(ws.id)
        .bind(&ws.name)
        .execute(&app.pool)
        .await?;
    Ok(Json(json!({"workspace": ws.brief()})))
}

/* ---------- Members ---------- */

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    pub id: Uuid,
    pub name: String,
    pub kind: String,
    pub role: String,
    pub joined_at: DateTime<Utc>,
}

/// People and enabled agents.
pub async fn members(pool: &PgPool, workspace: Uuid) -> sqlx::Result<Vec<Member>> {
    sqlx::query_as(
        "SELECT u.id, u.name, u.kind, m.role, m.joined_at AS joined_at
         FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = $1
         UNION ALL
         SELECT id, name, kind, 'app', created_at FROM users
         WHERE workspace_id = $1 AND kind = 'app' AND disabled_at IS NULL
         ORDER BY joined_at, id",
    )
    .bind(workspace)
    .fetch_all(pool)
    .await
}

/// A person in the workspace or one of its enabled agents: who may be an assignee or a lead.
pub async fn participant(conn: &mut PgConnection, workspace: Uuid, user: Uuid) -> R<bool> {
    let (found,): (bool,) = sqlx::query_as(
        "SELECT EXISTS (SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2)
             OR EXISTS (SELECT 1 FROM users WHERE id = $2 AND workspace_id = $1
                        AND kind = 'app' AND disabled_at IS NULL)",
    )
    .bind(workspace)
    .bind(user)
    .fetch_one(conn)
    .await?;
    Ok(found)
}

async fn member(pool: &PgPool, workspace: Uuid, user: Uuid) -> R<Member> {
    members(pool, workspace)
        .await?
        .into_iter()
        .find(|member| member.id == user)
        .ok_or(E::NotFound("Member not found."))
}

/// Locks the owners of the workspace and returns the role of `user` and the number of owners.
async fn roles(conn: &mut PgConnection, workspace: Uuid, user: Uuid) -> R<(String, usize)> {
    let owners: Vec<(Uuid,)> = sqlx::query_as(
        "SELECT user_id FROM members WHERE workspace_id = $1 AND role = 'owner' FOR UPDATE",
    )
    .bind(workspace)
    .fetch_all(&mut *conn)
    .await?;
    let role: Option<(String,)> =
        sqlx::query_as("SELECT role FROM members WHERE workspace_id = $1 AND user_id = $2")
            .bind(workspace)
            .bind(user)
            .fetch_optional(&mut *conn)
            .await?;
    let (role,) = role.ok_or(E::NotFound("Member not found."))?;
    Ok((role, owners.len()))
}

#[derive(Deserialize)]
pub struct RoleInput {
    role: String,
}

pub async fn member_patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, user)): P<(String, Uuid)>,
    J(input): J<RoleInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    if !["owner", "member"].contains(&input.role.as_str()) {
        return Err(E::Bad("The role must be owner or member."));
    }
    let mut tx = app.pool.begin().await?;
    let (role, owners) = roles(&mut tx, ws.id, user).await?;
    if role == "owner" && input.role == "member" && owners == 1 {
        return Err(E::Conflict("The last owner cannot become a member."));
    }
    sqlx::query("UPDATE members SET role = $3 WHERE workspace_id = $1 AND user_id = $2")
        .bind(ws.id)
        .bind(user)
        .bind(&input.role)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(
        json!({"member": member(&app.pool, ws.id, user).await?}),
    ))
}

pub async fn member_delete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, user)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    if user != viewer.id {
        ws.owner()?;
    }
    let mut tx = app.pool.begin().await?;
    let (role, owners) = roles(&mut tx, ws.id, user).await?;
    if role == "owner" && owners == 1 {
        return Err(E::Conflict("The last owner cannot be removed."));
    }
    sqlx::query("DELETE FROM members WHERE workspace_id = $1 AND user_id = $2")
        .bind(ws.id)
        .bind(user)
        .execute(&mut *tx)
        .await?;
    issues::unassign(&mut tx, ws.id, user, viewer.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- Invites ---------- */

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Invite {
    id: Uuid,
    created_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    #[sqlx(json)]
    created_by: User,
}

/// Links that still work; an expired link cannot be accepted and is not listed.
pub async fn invites(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let invites: Vec<Invite> = sqlx::query_as(
        "SELECT i.id, i.created_at, i.expires_at,
                json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS created_by
         FROM invites i JOIN users u ON u.id = i.created_by
         WHERE i.workspace_id = $1 AND i.expires_at > now()
         ORDER BY i.created_at DESC",
    )
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"invites": invites})))
}

pub async fn invite_create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let token = auth::invite_token();
    let (id, expires_at): (Uuid, DateTime<Utc>) = sqlx::query_as(
        "INSERT INTO invites (workspace_id, token_hash, created_by, expires_at)
         VALUES ($1, $2, $3, now() + interval '7 days') RETURNING id, expires_at",
    )
    .bind(ws.id)
    .bind(auth::sha256_hex(&token))
    .bind(viewer.id)
    .fetch_one(&app.pool)
    .await?;
    Ok(Json(
        json!({"invite": {"id": id, "token": token, "expiresAt": expires_at}}),
    ))
}

pub async fn invite_delete(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let done = sqlx::query("DELETE FROM invites WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(ws.id)
        .execute(&app.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound("Invite not found."));
    }
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn invited(app: &App, token: &str) -> R<(Uuid, String, String, DateTime<Utc>)> {
    sqlx::query_as(
        "SELECT w.id, w.slug, w.name, i.expires_at FROM invites i
         JOIN workspaces w ON w.id = i.workspace_id
         WHERE i.token_hash = $1 AND i.expires_at > now()",
    )
    .bind(auth::sha256_hex(token))
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::NotFound("The invite was not found or has expired."))
}

pub async fn invite_get(
    viewer: Viewer,
    State(app): State<App>,
    P(token): P<String>,
) -> R<Json<Value>> {
    viewer.human()?;
    let (_, slug, name, expires_at) = invited(&app, &token).await?;
    Ok(Json(
        json!({"workspace": {"slug": slug, "name": name}, "expiresAt": expires_at}),
    ))
}

pub async fn invite_accept(
    viewer: Viewer,
    State(app): State<App>,
    P(token): P<String>,
) -> R<Json<Value>> {
    viewer.human()?;
    let (id, slug, name, _) = invited(&app, &token).await?;
    // A member who opens the link again keeps their role.
    sqlx::query(
        "INSERT INTO members (workspace_id, user_id, role) VALUES ($1, $2, 'member')
         ON CONFLICT DO NOTHING",
    )
    .bind(id)
    .bind(viewer.id)
    .execute(&app.pool)
    .await?;
    Ok(Json(
        json!({"workspace": {"id": id, "slug": slug, "name": name}}),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_follow_the_contract() {
        for good in ["DOM", "A1", "ABCDEFG"] {
            assert!(valid_key(good), "{good}");
        }
        for bad in ["D", "dom", "1AB", "ABCDEFGH", "DO-M", "ДОМ"] {
            assert!(!valid_key(bad), "{bad}");
        }
    }

    #[test]
    fn slugs_follow_the_contract() {
        for good in ["abc", "my-team", "a1b", &"a".repeat(40)] {
            assert!(valid_slug(good), "{good}");
        }
        for bad in ["ab", "-abc", "abc-", "Abc", "a_b", "аbc", &"a".repeat(41)] {
            assert!(!valid_slug(bad), "{bad}");
        }
    }
}
