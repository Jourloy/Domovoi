//! What a computer with the tray app is doing this very moment: its load, the heavy programs, the runs with the last lines of
//! their logs and the queue. The app sends it only while somebody has the site's page "Now" open, and takes the
//! owner's commands with the answer. All of it lives in memory: logs never get into the database, and a command that
//! nobody took in time is dropped, so a computer that comes back later does not act on it.

use crate::{
    App, E, J, P, Q, R,
    auth::{Role, Viewer, access},
    automation::AWAY,
    computers,
    events::Signal,
};
use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use uuid::Uuid;

/// The page asks every 3 seconds: silent for longer than this, nobody looks at it.
const WATCHED: Duration = Duration::from_secs(15);
/// The app sends every 2 seconds while it is watched: past this it is asked again, and past `GONE` its word is too old.
const LATE: Duration = Duration::from_secs(6);
const GONE: Duration = Duration::from_secs(15);
const COMMAND_LIFE: Duration = Duration::from_secs(30);

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Load {
    /// Percent of all cores.
    cpu: f64,
    cores: u32,
    /// Bytes.
    memory_used: u64,
    memory_total: u64,
    /// `None` where the system does not tell.
    swap: Option<u64>,
    gpu: Option<f64>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Program {
    /// The run it belongs to.
    job: String,
    program: String,
    /// It takes every slot.
    exclusive: bool,
    /// How many slots it takes, or waits for; apps before it do not tell.
    slots: Option<u32>,
    /// How long it runs, or waits for a slot.
    seconds: u64,
    /// Minutes it may run; `None` while it waits.
    limit: Option<f64>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Heavy {
    slots: u32,
    /// How many the computer would have free of other programs; `None` when the owner sets the number.
    most: Option<u32>,
    /// What other programs have taken so that there are fewer now: memory, cpu or gpu.
    short_of: Option<String>,
    /// The next program has its slots and waits for free memory; false from older apps.
    #[serde(default)]
    low_memory: bool,
    running: Vec<Program>,
    waiting: Vec<Program>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    /// DOM-12, DOM-12#2 for a part of a 3D model, the report's id for an analysis.
    id: String,
    title: String,
    agent_id: Uuid,
    /// As in the statistics of runs.
    kind: String,
    project_id: Option<Uuid>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Running {
    #[serde(flatten)]
    job: Job,
    seconds: u64,
    /// It only waits for a heavy slot.
    waits: bool,
    /// Told to stop, its program is still closing.
    stopping: bool,
    /// ready: it can be told to wrap up, asked: it has been; `None` for the runs that cannot and from older apps.
    wrap_up: Option<String>,
    /// The last lines of its log, for owners only: they tell of files and commands on the computer.
    lines: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Queued {
    #[serde(flatten)]
    job: Job,
    /// next, waits, elsewhere, home, unfit, paused, no_folder, blocked, agent_limit, daily_limit, project_limit or memory.
    state: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Live {
    load: Load,
    heavy: Heavy,
    running: Vec<Running>,
    /// The first of those that wait, in the order they will be taken.
    queue: Vec<Queued>,
    queue_total: u32,
    runs_today: u32,
}

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Action {
    Stop,
    /// Bring what is begun to an end and finish.
    WrapUp,
    Start,
}

#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Command {
    action: Action,
    job: String,
}

struct Entry {
    watched: Instant,
    live: Option<(Instant, Live)>,
    commands: Vec<(Instant, Command)>,
}

impl Entry {
    fn live(&self) -> Option<&Live> {
        let (at, live) = self.live.as_ref()?;
        (at.elapsed() < GONE).then_some(live)
    }
}

/// By computer, only those somebody watches.
#[derive(Default)]
pub struct Board(Mutex<HashMap<Uuid, Entry>>);

impl Board {
    fn with<T>(&self, act: impl FnOnce(&mut HashMap<Uuid, Entry>) -> T) -> T {
        let mut entries = self.0.lock().unwrap();
        entries.retain(|_, entry| entry.watched.elapsed() < WATCHED);
        act(&mut entries)
    }
}

/// Which computer a page asks about; without it the main one.
#[derive(Deserialize)]
pub struct Which {
    pub computer: Option<Uuid>,
}

#[derive(FromRow)]
struct Place {
    id: Uuid,
    /// Its app tells which computer it is.
    named: bool,
    /// It is on and its app knows this page: an older one would take the signal for a change of issues.
    reachable: bool,
}

impl Place {
    async fn find(app: &App, workspace: Uuid, which: &Which) -> R<Option<Self>> {
        Ok(sqlx::query_as(
            "SELECT id, installation IS NOT NULL AS named,
                    COALESCE(report->'live' = 'true' AND reported_at > now() - $3::interval, false) AS reachable
             FROM computers WHERE workspace_id = $1 AND id = COALESCE($2, main_computer($1))",
        )
        .bind(workspace)
        .bind(which.computer)
        .bind(AWAY)
        .fetch_optional(&app.pool)
        .await?)
    }

    fn signal(&self, app: &App, workspace: Uuid) {
        let computer = self.named.then_some(self.id);
        let signal = Signal::Computer {
            workspace,
            computer,
        };
        app.signals.send(signal).ok();
    }
}

/// The app's word. The answer says whether to go on, and what the owner asked for meanwhile.
pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<Live>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let computer = {
        let mut conn = app.pool.acquire().await?;
        computers::of(&mut conn, ws.id, &viewer).await?
    };
    Ok(Json(app.live.with(|entries| {
        let Some(entry) = computer.and_then(|id| entries.get_mut(&id)) else {
            return json!({"watched": false, "commands": []});
        };
        entry.live = Some((Instant::now(), input));
        let commands: Vec<Command> = entry
            .commands
            .drain(..)
            .filter(|(at, _)| at.elapsed() < COMMAND_LIFE)
            .map(|(_, command)| command)
            .collect();
        json!({"watched": true, "commands": commands})
    })))
}

/// What the page shows. Asking is also what makes the app send it.
pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(which): Q<Which>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let Some(computer) = Place::find(&app, ws.id, &which).await? else {
        return Ok(Json(json!({ "live": null })));
    };
    let (live, late) = app.live.with(|entries| {
        let now = Instant::now();
        let entry = entries.entry(computer.id).or_insert(Entry {
            watched: now,
            live: None,
            commands: vec![],
        });
        entry.watched = now;
        let late = entry
            .live
            .as_ref()
            .is_none_or(|(at, _)| at.elapsed() > LATE);
        (entry.live().cloned(), late)
    });
    if late && computer.reachable {
        computer.signal(&app, ws.id);
    }
    let live = live.map(|mut live| {
        if ws.role != Role::Owner {
            live.running.iter_mut().for_each(|run| run.lines.clear());
        }
        live
    });
    Ok(Json(json!({ "live": live })))
}

/// Stops a run, has it wrapped up or starts an issue of the queue at once, as the buttons of the app do.
pub async fn command(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(which): Q<Which>,
    J(input): J<Command>,
) -> R<StatusCode> {
    const AWAY: E = E::Conflict("The computer with the Domovoi app is offline.");
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let computer = Place::find(&app, ws.id, &which).await?.ok_or(AWAY)?;
    app.live.with(|entries| {
        let entry = entries.get_mut(&computer.id);
        let Some((entry, live)) = entry.and_then(|e| e.live().cloned().map(|live| (e, live)))
        else {
            return Err(AWAY);
        };
        let known = match input.action {
            Action::Stop => live.running.iter().any(|run| run.job.id == input.job),
            Action::WrapUp => live
                .running
                .iter()
                .any(|run| run.job.id == input.job && run.wrap_up.as_deref() == Some("ready")),
            Action::Start => live.queue.iter().any(|item| item.job.id == input.job),
        };
        if !known {
            return Err(E::Conflict(match input.action {
                Action::Stop => "This run has already finished.",
                Action::WrapUp => "This run is already wrapping up or finished.",
                Action::Start => "This issue is no longer in the queue.",
            }));
        }
        if !entry.commands.iter().any(|(_, command)| *command == input) {
            entry.commands.push((Instant::now(), input));
        }
        Ok(())
    })?;
    computer.signal(&app, ws.id);
    Ok(StatusCode::NO_CONTENT)
}
