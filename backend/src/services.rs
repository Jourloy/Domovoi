//! Paid tools are opt-in. The owner sets a cumulative ceiling, shared across computers, sessions and keys.
//! Only the API holds credentials and decides which requests consume an attempt.
mod balance;
mod budget;
mod check;
mod jobs;
mod oauth;
pub use balance::balance;
use budget::{Cost, Permit, Request};
pub use check::check;

use crate::{
    App, E, J, P, R,
    auth::{Role, Viewer, access},
    secrets::Secrets,
    text,
};
use axum::{Json, extract::State, http::StatusCode};
use base64::{Engine, engine::general_purpose::STANDARD};
pub use oauth::{Remote, connect, guest_connect, guest_start, invite, preview, start};
use serde::Deserialize;
use serde_json::{Value, json};
use std::time::Duration;
use uuid::Uuid;

#[derive(Clone)]
pub struct Services {
    pub elevenlabs: String,
    pub gemini: String,
    pub scenario: String,
    pub tripo: Remote,
    pub meshy: Remote,
    http: reqwest::Client,
}

impl Services {
    pub fn new() -> anyhow::Result<Self> {
        Ok(Self {
            elevenlabs: "https://api.elevenlabs.io".into(),
            gemini: "https://generativelanguage.googleapis.com".into(),
            scenario: "https://api.cloud.scenario.com".into(),
            tripo: Remote::tripo("https://oauth.tripo3d.ai", "https://msapi.tripo3d.ai/mcp"),
            meshy: Remote::meshy(
                "https://api.meshy.ai",
                "https://www.meshy.ai",
                "https://mcp.meshy.ai/mcp",
            ),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(45))
                .redirect(reqwest::redirect::Policy::none())
                .retry(reqwest::retry::never())
                .build()?,
        })
    }
}

const GEMINI_TEXT: &str = "gemini-3.1-flash-lite";
const UNAVAILABLE: E = E::Conflict(
    "The service returned no result. Check the history in the service before you run it again.",
);
const DENIED: E = E::Conflict(
    "There is no access to the service, or its runs are used up. Ask the workspace owner.",
);

fn secrets(app: &App) -> R<&Secrets> {
    app.secrets
        .as_deref()
        .ok_or(E::Conflict("Key encryption is not set up on the server."))
}

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let agent = ws.role == Role::App;
    if !agent {
        ws.owner()?;
    }
    let services: Vec<Value> = sqlx::query_scalar(
        "SELECT json_build_object('service', service, 'limit', max_calls, 'used', used,
            'unlimited',unlimited,'purpose',purpose,'budget',budget,'perProject',per_project,'perIssue',per_issue,'perCall',per_call,
            'reserved',(SELECT coalesce(sum(cost),0) FROM service_runs r WHERE r.workspace_id=$1 AND r.service=agent_services.service),
            'agentIds', CASE WHEN $2 THEN '{}'::uuid[] ELSE agents END)
         FROM agent_services WHERE workspace_id = $1 AND (NOT $2 OR $3 = ANY(agents)) ORDER BY service"
    ).bind(ws.id).bind(agent).bind(viewer.id).fetch_all(&app.pool).await?;
    let history = if agent {
        Vec::new()
    } else {
        budget::history(&app, ws.id).await?
    };
    Ok(Json(
        json!({"services":services,"history":history, "configured":app.secrets.is_some(), "tripoConfigured":app.services.tripo.redirect.is_some(),
            "meshyConfigured":app.services.meshy.redirect.is_some()}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Settings {
    key: Option<String>,
    limit: i32,
    #[serde(default)]
    budget: i32,
    #[serde(default)]
    per_project: i32,
    #[serde(default)]
    per_issue: i32,
    #[serde(default)]
    per_call: i32,
    #[serde(default)]
    unlimited: bool,
    #[serde(default)]
    purpose: String,
    agent_ids: Vec<Uuid>,
}

pub async fn save(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, service)): P<(String, String)>,
    J(input): J<Settings>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let keys = secrets(&app)?;
    if !matches!(
        service.as_str(),
        "gemini" | "elevenlabs" | "tripo" | "meshy" | "scenario"
    ) || [
        input.budget,
        input.per_project,
        input.per_issue,
        input.per_call,
    ]
    .iter()
    .any(|n| !(0..=1_000_000_000).contains(n))
        || !(0..=1_000_000).contains(&input.limit)
    {
        return Err(E::Bad("Check the service, budget and limits."));
    }
    let purpose = input.purpose.trim();
    if purpose.chars().count() > 1000 {
        return Err(E::Bad(
            "What to make with the service takes up to 1,000 characters.",
        ));
    }
    let count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM users WHERE workspace_id=$1 AND kind='app' AND disabled_at IS NULL AND id=ANY($2)",
    )
    .bind(ws.id)
    .bind(&input.agent_ids)
    .fetch_one(&app.pool)
    .await?;
    if count != input.agent_ids.len() as i64 {
        return Err(E::Bad("Choose active agents of the workspace."));
    }
    let mut tx = app.pool.begin().await?;
    if let Some(raw) = input.key {
        let key = raw.trim();
        if oauth::remote(&service)
            || (service == "scenario"
                && !key
                    .split_once(':')
                    .is_some_and(|(id, secret)| !id.is_empty() && !secret.is_empty()))
            || key.is_empty()
            || key.len() > 512
            || !key.bytes().all(|c| c.is_ascii_graphic())
        {
            return Err(E::Bad("Check the API key."));
        }
        sqlx::query(
            "INSERT INTO agent_services(workspace_id,service,secret,agents,max_calls) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT(workspace_id,service) DO UPDATE SET secret=excluded.secret,
                agents=excluded.agents, max_calls=excluded.max_calls",
        )
        .bind(ws.id)
        .bind(&service)
        .bind(keys.seal(ws.id, key))
        .bind(input.agent_ids)
        .bind(input.limit)
        .execute(&mut *tx)
        .await?;
    } else {
        let changed = sqlx::query(
            "UPDATE agent_services SET agents=$3,max_calls=$4 WHERE workspace_id=$1 AND service=$2",
        )
        .bind(ws.id)
        .bind(&service)
        .bind(input.agent_ids)
        .bind(input.limit)
        .execute(&mut *tx)
        .await?;
        if changed.rows_affected() == 0 {
            return Err(E::Bad("Connect the service first."));
        }
    }
    sqlx::query(
        "UPDATE agent_services SET budget=$3,per_project=$4,per_issue=$5,per_call=$6,unlimited=$7,purpose=$8
        WHERE workspace_id=$1 AND service=$2",
    )
    .bind(ws.id)
    .bind(&service)
    .bind(input.budget)
    .bind(input.per_project)
    .bind(input.per_issue)
    .bind(input.per_call)
    .bind(input.unlimited)
    .bind(purpose)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, service)): P<(String, String)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    sqlx::query("DELETE FROM service_logins WHERE workspace_id=$1 AND service=$2")
        .bind(ws.id)
        .bind(&service)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM agent_services WHERE workspace_id=$1 AND service=$2")
        .bind(ws.id)
        .bind(&service)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(tag = "tool", rename_all = "snake_case", deny_unknown_fields)]
pub enum Input {
    ElevenlabsSpeech {
        text: String,
        voice: String,
    },
    ElevenlabsSound {
        text: String,
        seconds: u8,
    },
    GeminiImage {
        text: String,
    },
    GeminiText {
        text: String,
    },
    Tripo {
        name: String,
        arguments: serde_json::Map<String, Value>,
    },
    TripoTools {},
    Meshy {
        name: String,
        arguments: serde_json::Map<String, Value>,
    },
    MeshyTools {},
}

pub async fn run(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(request): J<Request>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if ws.role != Role::App {
        return Err(E::Forbidden);
    }
    let cfg = &app.services;
    let operation = request
        .args
        .get("tool")
        .and_then(Value::as_str)
        .ok_or(E::Bad("Name the tool."))?;
    let invalid = |_| E::Bad("Check the tool and its parameters.");
    let args = Value::Object(request.args.clone());
    if operation.starts_with("scenario_") {
        let job = serde_json::from_value::<jobs::Input>(args)
            .map_err(invalid)?
            .prepare()?;
        return match request
            .authorize(&app, ws.id, viewer.id, "scenario", operation, job.price())
            .await?
        {
            Permit::Notice(result) => Ok(result),
            Permit::Key(key) => Ok(Json(job.send(cfg, &key).await?)),
        };
    }
    let input = serde_json::from_value::<Input>(args).map_err(invalid)?;
    let prompt = |s: &str, max| text(s, max, "Check the length of the text to generate from.");
    let (service, path, body, image, price) = match input {
        Input::Tripo { name, arguments } => {
            let call = Some((name, arguments));
            return oauth::request(&app, ws.id, viewer.id, &request, "tripo", call).await;
        }
        Input::TripoTools {} => {
            return oauth::request(&app, ws.id, viewer.id, &request, "tripo", None).await;
        }
        Input::Meshy { name, arguments } => {
            let call = Some((name, arguments));
            return oauth::request(&app, ws.id, viewer.id, &request, "meshy", call).await;
        }
        Input::MeshyTools {} => {
            return oauth::request(&app, ws.id, viewer.id, &request, "meshy", None).await;
        }
        Input::ElevenlabsSpeech { text, voice } => {
            if voice.is_empty()
                || voice.len() > 64
                || !voice
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
            {
                return Err(E::Bad("Give an ElevenLabs voice ID."));
            }
            (
                "elevenlabs",
                format!("{}/v1/text-to-speech/{voice}", cfg.elevenlabs),
                json!({"text":prompt(&text,500)?,"model_id":"eleven_multilingual_v2"}),
                false,
                Cost::Estimate(text.chars().count() as i32),
            )
        }
        Input::ElevenlabsSound { text, seconds } => {
            if !(1..=10).contains(&seconds) {
                return Err(E::Bad("A sound can last 1 to 10 seconds."));
            }
            (
                "elevenlabs",
                format!("{}/v1/sound-generation", cfg.elevenlabs),
                json!({"text":prompt(&text,450)?,"duration_seconds":seconds}),
                false,
                Cost::Estimate(i32::from(seconds) * 40),
            )
        }
        Input::GeminiImage { ref text } | Input::GeminiText { ref text } => {
            let image = matches!(input, Input::GeminiImage { .. });
            let (model, config) = if image {
                (
                    "gemini-3.1-flash-image",
                    json!({"responseModalities":["IMAGE"],"imageConfig":{"imageSize":"1K"}}),
                )
            } else {
                (GEMINI_TEXT, json!({"maxOutputTokens":1024}))
            };
            (
                "gemini",
                format!("{}/v1beta/models/{model}:generateContent", cfg.gemini),
                json!({"contents":[{"parts":[{"text":prompt(text,2000)?}]}],"generationConfig":config}),
                image,
                Cost::Estimate(if image { 10 } else { 1 }),
            )
        }
    };
    let key = match request
        .authorize(&app, ws.id, viewer.id, service, operation, price)
        .await?
    {
        Permit::Notice(result) => return Ok(result),
        Permit::Key(key) => key,
    };
    let header = if service == "gemini" {
        "x-goog-api-key"
    } else {
        "xi-api-key"
    };
    let response = cfg
        .http
        .post(path)
        .header(header, key)
        .json(&body)
        .send()
        .await
        .map_err(|_| UNAVAILABLE)?;
    if !response.status().is_success() {
        return Err(UNAVAILABLE);
    }
    if service == "elevenlabs" {
        if !response
            .headers()
            .get("content-type")
            .is_some_and(|v| v.as_bytes().starts_with(b"audio/"))
        {
            return Err(UNAVAILABLE);
        }
        let audio = response.bytes().await.map_err(|_| UNAVAILABLE)?;
        if audio.is_empty() {
            return Err(UNAVAILABLE);
        }
        return Ok(Json(
            json!({"fileName":"audio.mp3","base64":STANDARD.encode(audio)}),
        ));
    }
    let data: Value = response.json().await.map_err(|_| UNAVAILABLE)?;
    let parts = data["candidates"][0]["content"]["parts"]
        .as_array()
        .ok_or(UNAVAILABLE)?;
    for part in parts.iter().filter(|p| p["thought"] != true) {
        if !image {
            if let Some(text) = part["text"].as_str() {
                return Ok(Json(json!({"text":text})));
            }
        } else {
            let file = &part["inlineData"];
            let name = match file["mimeType"].as_str() {
                Some("image/png") => "image.png",
                Some("image/jpeg") => "image.jpg",
                _ => continue,
            };
            if let Some(bytes) = file["data"].as_str().filter(|s| !s.is_empty()) {
                return Ok(Json(json!({"fileName":name,"base64":bytes})));
            }
        }
    }
    Err(UNAVAILABLE)
}
