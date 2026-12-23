//! Updates of a server of one's own ("Updating your own server" in `docs/api.md`). Nothing updates by itself: the server
//! learns that a version is out, and its admin decides. The API has no access to Docker: it leaves a request in a folder it
//! shares with the `updater` of `selfhost/compose.yaml`, which runs `update.sh` and nothing else.

use crate::{App, E, R, auth::Viewer};
use axum::{Json, extract::State, http::StatusCode};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

/// Where `selfhost/release.sh` publishes.
pub const SOURCE: &str = "https://github.com/Jourloy/Domovoi/releases/latest/download";

/// How long the answer about the latest version is good for.
const FRESH: Duration = Duration::from_secs(10 * 60);
/// The updater touches its file every few seconds.
const ALIVE: Duration = Duration::from_secs(60);
/// An update that has said nothing for so long is over.
const LONGEST: Duration = Duration::from_secs(30 * 60);

/// The version of the latest release at `source`; nothing if it could not be learnt.
pub async fn published(http: &reqwest::Client, source: &str) -> Option<String> {
    let answer = async {
        http.get(format!("{source}/version"))
            .timeout(Duration::from_secs(5))
            .send()
            .await?
            .error_for_status()?
            .text()
            .await
    };
    answer
        .await
        .inspect_err(|error| tracing::debug!(%error, "asking for the latest version"))
        .ok()
        .map(|text| text.trim().to_owned())
        .filter(|text| numbers(text).is_some())
}

pub struct Updates {
    pub version: String,
    source: String,
    dir: PathBuf,
    /// What to run by hand.
    command: String,
    latest: Mutex<Option<(Instant, Option<String>)>>,
}

impl Updates {
    pub fn new(version: String, source: String, dir: PathBuf, command: String) -> Self {
        // This start may come from an update by hand, after one that failed.
        if said(&dir, "failed") {
            std::fs::remove_file(dir.join("state")).ok();
        }
        Updates {
            version,
            source,
            dir,
            command,
            latest: Mutex::default(),
        }
    }

    /// The published version; nothing if it could not be learnt.
    async fn latest(&self, http: &reqwest::Client) -> Option<String> {
        let mut known = self.latest.lock().await;
        if let Some((at, version)) = &*known
            && at.elapsed() < FRESH
        {
            return version.clone();
        }
        let version = published(http, &self.source).await;
        *known = Some((Instant::now(), version.clone()));
        version
    }

    fn state(&self) -> &'static str {
        let running = touched(&self.dir.join("request"), LONGEST)
            || said(&self.dir, "running") && touched(&self.dir.join("state"), LONGEST);
        if running {
            "running"
        } else if said(&self.dir, "failed") || said(&self.dir, "running") {
            "failed"
        } else {
            "idle"
        }
    }

    fn alive(&self) -> bool {
        touched(&self.dir.join("alive"), ALIVE)
    }
}

fn touched(file: &Path, lately: Duration) -> bool {
    std::fs::metadata(file)
        .and_then(|meta| meta.modified())
        .is_ok_and(|at| at.elapsed().unwrap_or_default() < lately)
}

fn said(dir: &Path, word: &str) -> bool {
    std::fs::read_to_string(dir.join("state")).is_ok_and(|text| text.trim() == word)
}

fn numbers(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = version
        .split('.')
        .map(|part| part.parse().ok())
        .collect::<Option<_>>()?;
    parts.try_into().ok()
}

/// A build of one's own ("dev") is never offered anything.
fn newer(latest: &str, version: &str) -> bool {
    matches!((numbers(latest), numbers(version)), (Some(a), Some(b)) if a > b)
}

/// `GET /admin/update`.
pub async fn get(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.admin()?;
    let updates = app.updates.as_ref().ok_or(E::NotFound("Not found."))?;
    let latest = updates.latest(&app.http).await;
    Ok(Json(json!({
        "version": updates.version,
        "known": latest.is_some(),
        "latest": latest.filter(|latest| newer(latest, &updates.version)),
        "state": updates.state(),
        "button": updates.alive(),
        "command": updates.command,
    })))
}

/// `POST /admin/update`: the admin has decided.
pub async fn post(viewer: Viewer, State(app): State<App>) -> R<StatusCode> {
    viewer.admin()?;
    let updates = app.updates.as_ref().ok_or(E::NotFound("Not found."))?;
    if !updates.alive() {
        return Err(E::Conflict(
            "This server cannot be updated with the button. Run update.sh.",
        ));
    }
    if updates.state() != "running" {
        std::fs::write(updates.dir.join("request"), "").map_err(|error| {
            tracing::error!(%error, "asking the updater");
            E::Internal
        })?;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_greater_published_version_is_offered() {
        assert!(newer("0.8.0", "0.7.14"));
        assert!(newer("0.7.14", "0.7.2"));
        assert!(!newer("0.7.14", "0.7.14"));
        assert!(!newer("0.7.2", "0.7.14"));
        assert!(!newer("0.8.0", "dev"));
        assert!(!newer("<html>", "0.7.14"));
    }

    #[test]
    fn the_folder_tells_how_the_update_goes() {
        let dir = std::env::temp_dir().join(format!("domovoi-updates-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let updates = Updates::new("1.0.0".into(), String::new(), dir.clone(), String::new());
        assert!(!updates.alive());
        std::fs::write(dir.join("alive"), "").unwrap();
        assert!(updates.alive());
        assert_eq!(updates.state(), "idle");
        std::fs::write(dir.join("request"), "").unwrap();
        assert_eq!(updates.state(), "running");
        std::fs::remove_file(dir.join("request")).unwrap();
        for (said, state) in [
            ("running\n", "running"),
            ("failed\n", "failed"),
            ("done\n", "idle"),
        ] {
            std::fs::write(dir.join("state"), said).unwrap();
            assert_eq!(updates.state(), state);
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}
