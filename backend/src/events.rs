//! The stream of changes: tells the site and the tray app that issues or comments of a workspace
//! changed, so they read them again. It carries no data; the signals come from triggers
//! (`migrations/0003_change_signals.sql`). It also tells the tray app that a new version of it was
//! published, which `watch_releases` learns from GitHub.

use crate::{
    App, P, R,
    auth::{Kind, Viewer, access},
};
use axum::{
    extract::State,
    response::{
        IntoResponse,
        sse::{Event, KeepAlive, Sse},
    },
};
use futures_util::stream;
use sqlx::postgres::PgListener;
use std::{convert::Infallible, time::Duration};
use tokio::{sync::broadcast::error::RecvError, time::Instant};
use uuid::Uuid;

const CHANNEL: &str = "changes";
const KEEP_ALIVE: Duration = Duration::from_secs(20);
/// A stream ends after this long and the client opens a new one: its access is checked again then.
const LIFETIME: Duration = Duration::from_secs(10 * 60);
const RELEASE_CHECK: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, Debug)]
pub enum Signal {
    Changed(Uuid),
    Appearance(Uuid),
    /// Somebody looks at a computer of the workspace or has a command for it (`live.rs`).
    Computer {
        workspace: Uuid,
        /// `None`: the one whose app does not tell which it is.
        computer: Option<Uuid>,
    },
    /// A new version of the tray app is published.
    Release,
    /// Signals may have been lost: every workspace may have changed.
    Missed,
    /// The server is stopping, which open streams would hold up.
    Stop,
}

/// Passes the database's signals on to the open streams, for as long as the server runs.
pub async fn relay(app: App) {
    loop {
        let Err(error) = listen(&app).await;
        tracing::error!(%error, "listening for changes");
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn listen(app: &App) -> sqlx::Result<Infallible> {
    let mut listener = PgListener::connect_with(&app.pool).await?;
    listener.listen(CHANNEL).await?;
    listener.listen("appearances").await?;
    // Whatever changed before the listener was there. No open streams is not an error.
    app.signals.send(Signal::Missed).ok();
    loop {
        let signal = match listener.try_recv().await? {
            Some(message) => match message.payload().parse() {
                Ok(workspace) if message.channel() == "appearances" => {
                    Signal::Appearance(workspace)
                }
                Ok(workspace) => Signal::Changed(workspace),
                Err(_) => continue,
            },
            None => Signal::Missed,
        };
        app.signals.send(signal).ok();
    }
}

/// Signals `Release` each time the latest release on GitHub changes, for as long as the server runs.
/// The one the server finds on starting is not news.
pub async fn watch_releases(app: App) {
    let mut seen: Option<String> = None;
    let mut ticks = tokio::time::interval(RELEASE_CHECK);
    loop {
        ticks.tick().await;
        // Out of reach: what was seen stays as it was.
        let Some(version) = crate::updates::published(&app.http, crate::updates::SOURCE).await
        else {
            continue;
        };
        if seen.as_ref().is_some_and(|old| *old != version) {
            app.signals.send(Signal::Release).ok();
        }
        seen = Some(version);
    }
}

/// `data: changed` at once, for whatever changed while the client had no stream, and after every change.
pub async fn stream(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
) -> R<impl IntoResponse> {
    let ws = access(&app, &viewer, &slug).await?;
    let signals = app.signals.subscribe();
    let end = Instant::now() + LIFETIME;
    let events = stream::unfold((signals, true), move |(mut signals, first)| async move {
        let data = loop {
            if first {
                break "changed"; // sent at once
            }
            match tokio::time::timeout_at(end, signals.recv()).await {
                Ok(Ok(Signal::Changed(id))) if id != ws.id => continue,
                Ok(Ok(Signal::Appearance(id))) => {
                    if id == ws.id && viewer.kind == Kind::Human {
                        break "appearance";
                    }
                }
                Ok(Ok(Signal::Computer {
                    workspace,
                    computer,
                })) => {
                    if workspace == ws.id
                        && computer == viewer.computer
                        && matches!(viewer.kind, Kind::App(_))
                    {
                        break "computer";
                    }
                }
                Ok(Ok(Signal::Release)) => {
                    if matches!(viewer.kind, Kind::App(_)) {
                        break "release";
                    }
                }
                Ok(Ok(Signal::Changed(_) | Signal::Missed) | Err(RecvError::Lagged(_))) => {
                    break "changed";
                }
                Ok(Ok(Signal::Stop) | Err(RecvError::Closed)) | Err(_) => return None,
            }
        };
        let event = Event::default().data(data);
        Some((Ok::<_, Infallible>(event), (signals, false)))
    });
    Ok(Sse::new(events).keep_alive(KeepAlive::new().interval(KEEP_ALIVE)))
}
