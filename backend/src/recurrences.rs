//! Recurring issues: what to create and on which days. The issue appears when a day of the schedule begins by the clock of
//! the person who set it up. While the issue before is still open, the day passes without a new one.

use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
    computers,
    issues::{self, Changes, Client, IssueBrief, STATUS_JSON},
    measurements, roles, unique,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{Datelike, NaiveDate, Utc, Weekday};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::collections::HashMap;
use uuid::Uuid;

const MISSING: &str = "Recurring issue not found.";

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum Unit {
    Day,
    Week,
    Month,
}

#[derive(Debug, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Schedule {
    unit: Unit,
    every: i16,
    /// Monday is 1; only weeks have them.
    #[serde(default)]
    weekdays: Vec<i16>,
    /// Intervals are counted from this day, and months take its number.
    starts_on: NaiveDate,
    time_zone: String,
}

impl Schedule {
    fn checked(mut self) -> R<Self> {
        if !(1..=99).contains(&self.every) {
            return Err(E::Bad("The interval must be between 1 and 99."));
        }
        if self.unit == Unit::Week {
            self.weekdays.sort();
            self.weekdays.dedup();
            if self.weekdays.is_empty() || self.weekdays.iter().any(|d| !(1..=7).contains(d)) {
                return Err(E::Bad("Choose the days of the week."));
            }
        } else {
            self.weekdays.clear();
        }
        self.today()?;
        Ok(self)
    }

    fn today(&self) -> R<NaiveDate> {
        let zone: Tz = self
            .time_zone
            .parse()
            .map_err(|_| E::Bad("Unknown time zone."))?;
        Ok(Utc::now().with_timezone(&zone).date_naive())
    }

    fn has(&self, day: NaiveDate) -> bool {
        let (start, every) = (self.starts_on, i64::from(self.every));
        match self.unit {
            Unit::Day => (day - start).num_days() % every == 0,
            Unit::Week => {
                let monday = |day: NaiveDate| day.week(Weekday::Mon).first_day();
                self.weekdays
                    .contains(&(day.weekday().number_from_monday() as i16))
                    && (monday(day) - monday(start)).num_weeks() % every == 0
            }
            Unit::Month => {
                let month = |day: NaiveDate| i64::from(day.year()) * 12 + i64::from(day.month());
                (month(day) - month(start)) % every == 0
                    && day.day() == start.day().min(u32::from(day.num_days_in_month()))
            }
        }
    }

    /// The first day of the schedule not before `day`.
    fn from(&self, day: NaiveDate) -> R<NaiveDate> {
        day.max(self.starts_on)
            .iter_days()
            .find(|day| self.has(*day))
            .ok_or(E::Bad("Invalid start date."))
    }
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Recurrence {
    id: Uuid,
    title: String,
    description: String,
    /// None for a measurement: its agent's work status is found when the day comes.
    status_id: Option<Uuid>,
    /// Each issue measures the project (`measurements.rs`); a project has one such schedule.
    measure: bool,
    priority: i16,
    assignee_id: Option<Uuid>,
    /// The role of the team each issue is for (`roles.rs`).
    role_id: Option<Uuid>,
    label_ids: Vec<Uuid>,
    /// What a computer has to have for each issue (`computers.rs`).
    requires: Vec<String>,
    project_id: Option<Uuid>,
    /// Whom each issue is for: a contact or a deal.
    contact_id: Option<Uuid>,
    deal_id: Option<Uuid>,
    #[sqlx(flatten)]
    schedule: Schedule,
    paused: bool,
    next_on: NaiveDate,
    /// The last issue it made that still exists.
    #[sqlx(json(nullable))]
    issue: Option<IssueBrief>,
}

/// Without those of archived projects: they rest until the project is back.
async fn select(conn: &mut PgConnection, workspace: Uuid, id: Option<Uuid>) -> R<Vec<Recurrence>> {
    Ok(sqlx::query_as(&format!(
        "SELECT r.*, ARRAY(SELECT label_id FROM recurrence_labels WHERE recurrence_id = r.id) AS label_ids,
                (SELECT json_build_object('id', i.id, 'identifier', w.key || '-' || i.number, 'title', i.title,
                                          'status', {STATUS_JSON})
                 FROM issues i JOIN workspaces w ON w.id = i.workspace_id JOIN statuses s ON s.id = i.status_id
                 WHERE i.recurrence_id = r.id ORDER BY i.number DESC LIMIT 1) AS issue
         FROM recurrences r LEFT JOIN projects p ON p.id = r.project_id
         WHERE r.workspace_id = $1 AND p.archived_at IS NULL AND ($2::uuid IS NULL OR r.id = $2)
         ORDER BY r.paused, r.next_on, lower(r.title), r.id"
    ))
    .bind(workspace)
    .bind(id)
    .fetch_all(conn)
    .await?)
}

/// The schedules of measurements by their projects.
pub(crate) async fn measuring(
    conn: &mut PgConnection,
    workspace: Uuid,
) -> R<HashMap<Uuid, Recurrence>> {
    let all = select(conn, workspace, None).await?;
    let measuring = all.into_iter().filter(|r| r.measure);
    Ok(measuring.filter_map(|r| Some((r.project_id?, r))).collect())
}

/// Makes the issues whose day has come. One that fails does not hold up the others and is tried again next time.
pub async fn create_due(app: &App) {
    // Nowhere does a day begin earlier than 14 hours before UTC; `fire` looks at the zone.
    let due: sqlx::Result<Vec<Uuid>> = sqlx::query_scalar(
        "SELECT id FROM recurrences
         WHERE NOT paused AND next_on <= (now() AT TIME ZONE 'UTC' + interval '14 hours')::date",
    )
    .fetch_all(&app.pool)
    .await;
    let due = match due {
        Ok(due) => due,
        Err(error) => return tracing::error!(%error, "reading recurring issues"),
    };
    for id in due {
        let made = async {
            let mut tx = app.pool.begin().await?;
            fire(&mut tx, id).await?;
            tx.commit().await?;
            R::Ok(())
        };
        match made.await {
            // Made once the plan has room for it.
            Ok(()) | Err(E::Limit(_)) => {}
            Err(error) => tracing::error!(?error, %id, "creating a recurring issue"),
        }
    }
}

/// Makes the issue of one recurrence if its day has come. Days missed while the server was down give one issue.
async fn fire(conn: &mut PgConnection, id: Uuid) -> R<()> {
    // The lock keeps two servers from making the same issue.
    let found: Option<(Uuid, Uuid)> = sqlx::query_as(
        "SELECT workspace_id, creator_id FROM recurrences WHERE id = $1 AND NOT paused FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((workspace, creator)) = found else {
        return Ok(());
    };
    let Some(template) = select(conn, workspace, Some(id)).await?.pop() else {
        return Ok(());
    };
    let today = template.schedule.today()?;
    if template.next_on > today {
        return Ok(());
    }
    let open: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM issues i JOIN statuses s ON s.id = i.status_id
                        WHERE i.recurrence_id = $1 AND s.type NOT IN ('completed', 'canceled'))",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    // Without an agent that can take it, or a type of the project, a measurement would fail the same way every minute.
    let possible = !template.measure
        || match measurements::ready(conn, workspace, template.project_id, template.assignee_id)
            .await
        {
            Ok(_) => true,
            Err(E::Bad(reason)) => {
                tracing::warn!(%id, reason, "a measurement is passed over");
                false
            }
            Err(error) => return Err(error),
        };
    let next = template.schedule.from(today + chrono::Days::new(1))?;
    if !open && possible {
        // A role that is switched off by now does not hold the issue up: the lead gets it.
        let role = match template.role_id.map(|id| id.to_string()) {
            Some(id)
                if roles::find(conn, workspace, template.project_id, &id)
                    .await
                    .is_ok() =>
            {
                Some(id)
            }
            _ => None,
        };
        let changes = Changes {
            title: Some(template.title),
            description: Some(template.description),
            status_id: template.status_id,
            measure: template.measure,
            priority: Some(template.priority),
            assignee_id: Some(template.assignee_id),
            role: Some(role),
            label_ids: Some(template.label_ids),
            requires: Some(template.requires),
            project_id: Some(template.project_id),
            client: Some(Client::of(template.contact_id, template.deal_id)),
            ..Changes::default()
        };
        let issue = issues::insert_issue(conn, workspace, creator, changes).await?;
        sqlx::query("UPDATE issues SET recurrence_id = $2 WHERE id = $1")
            .bind(issue)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    sqlx::query("UPDATE recurrences SET next_on = $2, last_on = $3 WHERE id = $1")
        .bind(id)
        .bind(next)
        .bind(today)
        .execute(conn)
        .await?;
    Ok(())
}

/* ---------- Handlers ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    title: String,
    #[serde(default)]
    description: String,
    status_id: Option<Uuid>,
    #[serde(default)]
    measure: bool,
    #[serde(default)]
    priority: i16,
    assignee_id: Option<Uuid>,
    role_id: Option<Uuid>,
    #[serde(default)]
    label_ids: Vec<Uuid>,
    #[serde(default)]
    requires: Vec<String>,
    project_id: Option<Uuid>,
    contact_id: Option<Uuid>,
    deal_id: Option<Uuid>,
    schedule: Schedule,
    #[serde(default)]
    paused: bool,
}

/// Writes a new recurrence, or all of the one with this id, and makes its issue at once if today is its day.
async fn save(
    app: &App,
    workspace: Uuid,
    actor: Uuid,
    id: Option<Uuid>,
    input: Input,
) -> R<Json<Value>> {
    let title = issues::clean_title(&input.title)?;
    let description = issues::clean_description(input.description)?;
    let priority = issues::check_priority(input.priority)?;
    let schedule = input.schedule.checked()?;
    let labels = issues::distinct(input.label_ids);
    let mut tx = app.pool.begin().await?;
    let (last, kept): (Option<NaiveDate>, Vec<String>) = match id {
        Some(id) => sqlx::query_as(
            "SELECT last_on, requires FROM recurrences WHERE id = $1 AND workspace_id = $2 FOR UPDATE",
        )
        .bind(id)
        .bind(workspace)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(E::NotFound(MISSING))?,
        None => (None, Vec::new()),
    };
    let requires = computers::requirements(&mut tx, workspace, input.requires, &kept).await?;
    let status = match input.measure {
        // Its agent may be gone by now, and the schedule is paused all the same.
        true if input.paused => {
            (input.project_id.is_some() && input.assignee_id.is_some())
                .then_some(())
                .ok_or(E::Bad("Choose a project and an agent for the measurement."))?;
            None
        }
        true => {
            measurements::ready(&mut tx, workspace, input.project_id, input.assignee_id).await?;
            None
        }
        false => {
            let status = input.status_id.ok_or(E::Bad("Choose a status."))?;
            issues::workspace_status(&mut tx, workspace, status).await?;
            Some(status)
        }
    };
    if let Some(user) = input.assignee_id {
        issues::assignee_name(&mut tx, workspace, user).await?;
    }
    if let Some(role) = input.role_id.filter(|_| !input.paused) {
        roles::find(&mut tx, workspace, input.project_id, &role.to_string()).await?;
    }
    issues::label_names(&mut tx, workspace, &labels).await?;
    issues::project_name(&mut tx, workspace, input.project_id).await?;
    let client = Client::of(input.contact_id, input.deal_id);
    issues::client_name(&mut tx, workspace, client).await?;
    let (contact, deal) = Client::columns(client);
    // A day that was handled does not come twice, whatever changes in the schedule.
    let today = schedule.today()?;
    let next = schedule.from(match last {
        Some(last) => today.max(last + chrono::Days::new(1)),
        None => today,
    })?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO recurrences (id, workspace_id, creator_id, title, description, status_id, priority,
                                  assignee_id, project_id, unit, every, weekdays, starts_on, time_zone, paused, next_on,
                                  measure, requires, role_id, contact_id, deal_id)
         VALUES (COALESCE($1, gen_random_uuid()), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
         ON CONFLICT (id) DO UPDATE SET title = $4, description = $5, status_id = $6, priority = $7,
             assignee_id = $8, project_id = $9, unit = $10, every = $11, weekdays = $12, starts_on = $13,
             time_zone = $14, paused = $15, next_on = $16, measure = $17, requires = $18, role_id = $19,
             contact_id = $20, deal_id = $21
         RETURNING id",
    )
    .bind(id)
    .bind(workspace)
    .bind(actor)
    .bind(&title)
    .bind(&description)
    .bind(status)
    .bind(priority)
    .bind(input.assignee_id)
    .bind(input.project_id)
    .bind(schedule.unit)
    .bind(schedule.every)
    .bind(&schedule.weekdays)
    .bind(schedule.starts_on)
    .bind(&schedule.time_zone)
    .bind(input.paused)
    .bind(next)
    .bind(input.measure)
    .bind(requires)
    .bind(input.role_id)
    .bind(contact)
    .bind(deal)
    .fetch_one(&mut *tx)
    .await
    .map_err(|error| unique(error, "The project already has a measurement schedule."))?;
    sqlx::query("DELETE FROM recurrence_labels WHERE recurrence_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO recurrence_labels (recurrence_id, label_id) SELECT $1, unnest($2::uuid[])",
    )
    .bind(id)
    .bind(&labels)
    .execute(&mut *tx)
    .await?;
    fire(&mut tx, id).await?;
    let saved = select(&mut tx, workspace, Some(id)).await?.pop();
    tx.commit().await?;
    Ok(Json(json!({"recurrence": saved})))
}

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let recurrences = select(&mut *app.pool.acquire().await?, ws.id, None).await?;
    Ok(Json(json!({"recurrences": recurrences})))
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    save(&app, ws.id, viewer.id, None, input).await
}

pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    save(&app, ws.id, viewer.id, Some(id), input).await
}

/// The issues it made stay.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let done = sqlx::query("DELETE FROM recurrences WHERE id = $1 AND workspace_id = $2")
        .bind(id)
        .bind(ws.id)
        .execute(&app.pool)
        .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    /// The first days of the schedule from `after` on.
    fn days(unit: Unit, every: i16, weekdays: &[i16], start: &str, after: &str) -> Vec<String> {
        let schedule = Schedule {
            unit,
            every,
            weekdays: weekdays.to_vec(),
            starts_on: day(start),
            time_zone: "Europe/Moscow".into(),
        };
        let mut from = day(after);
        (0..4)
            .map(|_| {
                let next = schedule.from(from).unwrap();
                from = next + chrono::Days::new(1);
                next.to_string()
            })
            .collect()
    }

    #[test]
    fn days_are_counted_from_the_start() {
        assert_eq!(
            days(Unit::Day, 3, &[], "2026-12-20", "2026-12-21"),
            ["2026-12-23", "2026-12-26", "2026-12-29", "2027-01-01"]
        );
        // The schedule has not begun yet.
        assert_eq!(
            days(Unit::Day, 1, &[], "2026-12-25", "2026-12-20")[0],
            "2026-12-25"
        );
    }

    #[test]
    fn weeks_begin_on_monday() {
        // 2026-12-20 is a Sunday: the Monday after it is in the next week.
        assert_eq!(
            days(Unit::Week, 1, &[1], "2026-12-20", "2026-12-20")[..2],
            ["2026-12-21", "2026-12-28"]
        );
        assert_eq!(
            days(Unit::Week, 2, &[1, 5], "2026-12-23", "2026-12-23"),
            ["2026-12-25", "2027-01-04", "2027-01-08", "2027-01-18"]
        );
    }

    #[test]
    fn a_short_month_takes_its_last_day() {
        assert_eq!(
            days(Unit::Month, 1, &[], "2027-01-31", "2027-01-31"),
            ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]
        );
        assert_eq!(
            days(Unit::Month, 3, &[], "2026-12-15", "2026-12-16")[..2],
            ["2027-03-15", "2027-06-15"]
        );
    }

    #[test]
    fn a_schedule_is_checked() {
        let schedule = |unit, every, weekdays: &[i16], zone: &str| {
            Schedule {
                unit,
                every,
                weekdays: weekdays.to_vec(),
                starts_on: day("2026-12-20"),
                time_zone: zone.into(),
            }
            .checked()
        };
        let week = schedule(Unit::Week, 1, &[5, 1, 5], "Asia/Calcutta").unwrap();
        assert_eq!(week.weekdays, [1, 5]);
        assert!(
            schedule(Unit::Day, 1, &[1], "UTC")
                .unwrap()
                .weekdays
                .is_empty()
        );
        assert!(schedule(Unit::Week, 1, &[], "UTC").is_err());
        assert!(schedule(Unit::Week, 1, &[8], "UTC").is_err());
        assert!(schedule(Unit::Day, 0, &[], "UTC").is_err());
        assert!(schedule(Unit::Day, 100, &[], "UTC").is_err());
        assert!(schedule(Unit::Day, 1, &[], "Mars/Olympus").is_err());
    }
}
