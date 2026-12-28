//! A check can read provider metadata, never submit an operation or reserve an attempt.
use super::{App, E, P, R, Services, State, StatusCode, Viewer, access, balance, oauth, secrets};
use reqwest::RequestBuilder;
use serde_json::Value;
use std::time::Duration;

pub(super) const RETRY: E =
    E::Conflict("The service did not respond to the check. Try again later.");
const SPENT: E = E::Conflict(
    "The service is out of credits. Top up the balance: agents work without it for now.",
);
const ACCESS: E =
    E::Conflict("The service rejected the request. Check the API key and its permissions.");

async fn read(request: RequestBuilder, denied: E) -> R<Value> {
    let response = request
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .map_err(|_| RETRY)?;
    match response.status().as_u16() {
        200 => response.json().await.map_err(|_| RETRY),
        400 | 401 | 403 => Err(denied),
        _ => Err(RETRY),
    }
}

pub(super) async fn subscription(cfg: &Services, key: &str) -> R<Value> {
    read(
        cfg.http
            .get(format!("{}/v1/user/subscription", cfg.elevenlabs))
            .header("xi-api-key", key),
        E::Conflict("Check the ElevenLabs key and its permission to read the subscription."),
    )
    .await
}

pub async fn check(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, service)): P<(String, String)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let (secret, agents_ready, limit, budget, reserved, unlimited): (Vec<u8>, bool, i32, i32, i64, bool) = sqlx::query_as(
        "SELECT secret, cardinality(agents)>0 AND cardinality(agents)=(
            SELECT count(*) FROM users u WHERE u.workspace_id=$1 AND u.id=ANY(agents)
            AND u.kind='app' AND u.disabled_at IS NULL AND EXISTS (SELECT 1 FROM agent_keys k WHERE k.user_id=u.id)),
            least(max_calls-used,per_project,per_issue,per_call),budget,
            (SELECT coalesce(sum(cost),0) FROM service_runs WHERE workspace_id=$1 AND service=$2),unlimited
         FROM agent_services WHERE workspace_id=$1 AND service=$2 FOR UPDATE",
    )
    .bind(ws.id).bind(&service).fetch_optional(&mut *tx).await?
    .ok_or(E::Conflict("Connect the service first."))?;
    if !unlimited && (limit <= 0 || i64::from(budget) * 4 / 5 <= reserved) {
        return Err(E::Conflict(
            "Check the number of runs, the remaining budget and the spending limits.",
        ));
    }
    if !agents_ready {
        return Err(E::Conflict(
            "Choose active agents. Each of them needs a key in “API and MCP”.",
        ));
    }
    let key = secrets(&app)?
        .open(ws.id, &secret)
        .ok_or(E::Conflict("Connect the service again."))?;
    tx.commit().await?;
    let key = if oauth::remote(&service) {
        oauth::token(&app, ws.id, &service).await?
    } else {
        key
    };

    let cfg = &app.services;
    if unlimited && balance::read(cfg, &service, &key).await? == Some(0) {
        return Err(SPENT);
    }
    match service.as_str() {
        "tripo" => {
            let tools =
                tokio::time::timeout(Duration::from_secs(15), oauth::tools(cfg, "tripo", key))
                    .await
                    .map_err(|_| RETRY)?
                    .map_err(|_| {
                        E::Conflict(
                            "Could not get the Tripo tools. Check again or sign in to Tripo again.",
                        )
                    })?;
            if !tools.iter().any(|t| {
                matches!(
                    t["name"].as_str(),
                    Some(
                        "tripo_text_to_model" | "tripo_image_to_model" | "tripo_multiview_to_model"
                    )
                )
            }) {
                return Err(E::Conflict(
                    "Tripo showed no tools for creating models. Check the permissions and connect the account again.",
                ));
            }
        }
        "meshy" => {
            let tools = tokio::time::timeout(
                Duration::from_secs(15),
                oauth::tools(cfg, "meshy", key.clone()),
            )
            .await
            .map_err(|_| RETRY)?
            .map_err(|_| {
                E::Conflict("Could not get the Meshy tools. Check again or sign in to Meshy again.")
            })?;
            if !tools.iter().any(|t| {
                matches!(
                    t["name"].as_str(),
                    Some(
                        "meshy_text_to_3d_preview"
                            | "meshy_image_to_3d"
                            | "meshy_multi_image_to_3d"
                    )
                )
            }) {
                return Err(E::Conflict(
                    "Meshy showed no tools for creating models. Check the plan and connect the account again.",
                ));
            }
            let balance = tokio::time::timeout(Duration::from_secs(8), oauth::balance(cfg, key))
                .await
                .map_err(|_| RETRY)?
                .map_err(|_| RETRY)?;
            if !unlimited && balance < i64::from(budget) - reserved {
                return Err(E::Conflict(
                    "The remaining budget is larger than the Meshy balance. Top up the balance or lower the budget.",
                ));
            }
        }
        "elevenlabs" => {
            let data = subscription(cfg, &key).await?;
            if data["character_count"].as_i64().ok_or(RETRY)?
                >= data["character_limit"].as_i64().ok_or(RETRY)?
                && data["max_credit_limit_extension"] == 0
            {
                return Err(E::Conflict(
                    "The ElevenLabs subscription is out of credits. Check the balance.",
                ));
            }
        }
        "gemini" => {
            let model = read(
                cfg.http
                    .get(format!(
                        "{}/v1beta/models/{}",
                        cfg.gemini,
                        super::GEMINI_TEXT
                    ))
                    .header("x-goog-api-key", key),
                ACCESS,
            )
            .await?;
            if !model["supportedGenerationMethods"]
                .as_array()
                .is_some_and(|methods| methods.iter().any(|v| v == "generateContent"))
            {
                return Err(E::Conflict(
                    "The Gemini text model is not available for generation. Check the access to the model.",
                ));
            }
        }
        "scenario" => {
            let (user, secret) = key.split_once(':').ok_or(ACCESS)?;
            let data = read(
                cfg.http
                    .get(format!("{}/v1/user", cfg.scenario))
                    .basic_auth(user, Some(secret)),
                ACCESS,
            )
            .await?;
            if data.as_object().is_none_or(|v| v.is_empty()) {
                return Err(RETRY);
            }
        }
        _ => return Err(E::Bad("Check the service name.")),
    }
    Ok(StatusCode::NO_CONTENT)
}
