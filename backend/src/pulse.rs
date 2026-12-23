//! The load of a computer over the last day, a point a minute. The tray app sends the points by several at a time, also
//! when nobody looks, unlike what `live.rs` keeps in memory.

use crate::{
    App, E, J, P, Q, R,
    auth::{Role, Viewer, access},
    computers,
    live::Which,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, types::Json as Stored};

/// A day of minutes: what the app gathers without a connection.
const POINTS: usize = 1440;

#[derive(Serialize, Deserialize)]
pub struct Program {
    /// The run it belongs to.
    job: String,
    program: String,
}

#[derive(Serialize, Deserialize, FromRow)]
pub struct Point {
    at: DateTime<Utc>,
    /// Percent.
    cpu: i16,
    memory: i16,
    /// `None` where the system does not tell.
    gpu: Option<i16>,
    programs: Stored<Vec<Program>>,
}

impl Point {
    fn valid(&self) -> bool {
        let percent = |value: i16| (0..=100).contains(&value);
        percent(self.cpu)
            && percent(self.memory)
            && self.gpu.is_none_or(percent)
            && self.programs.len() <= 20
            && self
                .programs
                .iter()
                .all(|p| p.job.chars().count() <= 60 && p.program.chars().count() <= 80)
    }
}

#[derive(Deserialize)]
pub struct Points {
    points: Vec<Point>,
}

/// A point sent again is skipped; those older than a day go.
pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(Points { points }): J<Points>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    if points.len() > POINTS || !points.iter().all(Point::valid) {
        return Err(E::Bad("The computer's load is recorded incorrectly."));
    }
    let mut tx = app.pool.begin().await?;
    if let Some(computer) = computers::of(&mut tx, ws.id, &viewer).await? {
        sqlx::query(
            "INSERT INTO computer_pulse (computer_id, at, cpu, memory, gpu, programs)
             SELECT $1, p.at, p.cpu, p.memory, p.gpu, p.programs
             FROM jsonb_to_recordset($2) AS p(at timestamptz, cpu smallint, memory smallint, gpu smallint, programs jsonb)
             WHERE p.at > now() - interval '1 day' AND p.at < now() + interval '5 minutes'
             ON CONFLICT DO NOTHING",
        )
        .bind(computer)
        .bind(json!(points))
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "DELETE FROM computer_pulse WHERE computer_id = $1 AND at < now() - interval '1 day'",
        )
        .bind(computer)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(which): Q<Which>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let points: Vec<Point> = sqlx::query_as(
        "SELECT p.at, p.cpu, p.memory, p.gpu, p.programs
         FROM computer_pulse p JOIN computers c ON c.id = p.computer_id
         WHERE c.workspace_id = $1 AND c.id = COALESCE($2, main_computer($1)) AND p.at > now() - interval '1 day'
         ORDER BY p.at",
    )
    .bind(ws.id)
    .bind(which.computer)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({ "points": points })))
}
