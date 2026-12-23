//! Labels shared by the whole workspace.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    text, unique,
};
use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection, PgPool};
use uuid::Uuid;

/// The colours and the icons the site can draw (`lib/labels.ts` there), for labels and projects: a new one is added in
/// both places.
pub const COLORS: [&str; 10] = [
    "gray", "brown", "red", "orange", "yellow", "green", "teal", "blue", "violet", "pink",
];
pub const ICONS: [&str; 40] = [
    "tag",
    "bug",
    "sparkle",
    "arrow-up",
    "bolt",
    "flame",
    "star",
    "heart",
    "flag",
    "bookmark",
    "target",
    "rocket",
    "bulb",
    "flask",
    "brush",
    "wrench",
    "code",
    "database",
    "globe",
    "eye",
    "document",
    "security",
    "analytics",
    "devices",
    "cloud",
    "payment",
    "email",
    "profile",
    "clock",
    "notifications",
    "help",
    "ban",
    "project",
    "home",
    "gamepad",
    "music",
    "camera",
    "video-clip",
    "library",
    "commands",
];

/// What a new workspace starts with: names, colours and icons; English, as the default statuses.
const DEFAULT_LABELS: [[&str; 3]; 3] = [
    ["Bug", "red", "bug"],
    ["Feature", "violet", "sparkle"],
    ["Improvement", "blue", "arrow-up"],
];
const NAME_ERROR: &str = "A label name takes 1 to 40 characters.";
const COLOR_ERROR: &str = "There is no such label color.";
const ICON_ERROR: &str = "There is no such label icon.";
const TAKEN: &str = "A label with this name already exists.";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, FromRow)]
pub struct Label {
    pub id: Uuid,
    pub name: String,
    pub color: String,
    pub icon: String,
}

/// A new label or changes of one: what is absent takes the default or stays.
#[derive(Default, Deserialize)]
pub struct LabelInput {
    name: Option<String>,
    color: Option<String>,
    icon: Option<String>,
}

impl LabelInput {
    fn check(mut self) -> R<Self> {
        self.name = self.name.map(|n| text(&n, 40, NAME_ERROR)).transpose()?;
        if self.color.as_deref().is_some_and(|c| !COLORS.contains(&c)) {
            return Err(E::Bad(COLOR_ERROR));
        }
        if self.icon.as_deref().is_some_and(|i| !ICONS.contains(&i)) {
            return Err(E::Bad(ICON_ERROR));
        }
        Ok(self)
    }
}

pub async fn load(pool: &PgPool, workspace: Uuid) -> sqlx::Result<Vec<Label>> {
    sqlx::query_as(
        "SELECT id, name, color, icon FROM labels WHERE workspace_id = $1 ORDER BY lower(name), id",
    )
    .bind(workspace)
    .fetch_all(pool)
    .await
}

pub async fn insert_defaults(conn: &mut PgConnection, workspace: Uuid) -> R<()> {
    for [name, color, icon] in DEFAULT_LABELS {
        sqlx::query("INSERT INTO labels (workspace_id, name, color, icon) VALUES ($1, $2, $3, $4)")
            .bind(workspace)
            .bind(name)
            .bind(color)
            .bind(icon)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

pub async fn insert(pool: &PgPool, workspace: Uuid, input: LabelInput) -> R<Label> {
    let input = input.check()?;
    sqlx::query_as(
        "INSERT INTO labels (workspace_id, name, color, icon)
         VALUES ($1, $2, COALESCE($3, 'gray'), COALESCE($4, 'tag')) RETURNING id, name, color, icon",
    )
    .bind(workspace)
    .bind(input.name.ok_or(E::Bad(NAME_ERROR))?)
    .bind(input.color)
    .bind(input.icon)
    .fetch_one(pool)
    .await
    .map_err(|e| unique(e, TAKEN))
}

/// The label with this name, letter case aside; created when there is none.
pub async fn find_or_create(conn: &mut PgConnection, workspace: Uuid, name: &str) -> R<Label> {
    let name = text(name, 40, NAME_ERROR)?;
    sqlx::query("INSERT INTO labels (workspace_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING")
        .bind(workspace)
        .bind(&name)
        .execute(&mut *conn)
        .await?;
    Ok(sqlx::query_as(
        "SELECT id, name, color, icon FROM labels WHERE workspace_id = $1 AND lower(name) = lower($2)",
    )
    .bind(workspace)
    .bind(&name)
    .fetch_one(&mut *conn)
    .await?)
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<LabelInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let label = insert(&app.pool, ws.id, input).await?;
    Ok(Json(json!({"label": label})))
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<LabelInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let input = input.check()?;
    let label: Option<Label> = sqlx::query_as(
        "UPDATE labels SET name = COALESCE($3, name), color = COALESCE($4, color), icon = COALESCE($5, icon)
         WHERE id = $1 AND workspace_id = $2 RETURNING id, name, color, icon",
    )
    .bind(id)
    .bind(ws.id)
    .bind(input.name)
    .bind(input.color)
    .bind(input.icon)
    .fetch_optional(&app.pool)
    .await
    .map_err(|e| unique(e, TAKEN))?;
    let label = label.ok_or(E::NotFound("Label not found."))?;
    Ok(Json(json!({"label": label})))
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let done = sqlx::query("DELETE FROM labels WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(ws.id)
        .execute(&app.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound("Label not found."));
    }
    Ok(StatusCode::NO_CONTENT)
}
