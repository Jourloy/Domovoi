//! What is left on the owner's account with the provider. Reading it is free. Only Meshy and ElevenLabs tell it.
use super::{App, E, P, R, Services, State, Viewer, access, check, oauth, secrets};
use axum::Json;
use serde_json::{Value, json};
use std::time::Duration;

/// `None` for a service that does not tell its balance.
pub(super) async fn read(cfg: &Services, service: &str, key: &str) -> R<Option<i64>> {
    match service {
        "meshy" => {
            let live = oauth::balance(cfg, key.to_owned());
            tokio::time::timeout(Duration::from_secs(8), live)
                .await
                .map_err(|_| check::RETRY)?
                .map(Some)
        }
        "elevenlabs" => {
            let data = check::subscription(cfg, key).await?;
            let count = |name: &str| data[name].as_i64().ok_or(check::RETRY);
            // Credits past the limit are billed on top of the subscription, so they are not on the balance.
            Ok(Some(
                (count("character_limit")? - count("character_count")?).max(0),
            ))
        }
        _ => Ok(None),
    }
}

pub async fn balance(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, service)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let secret: Vec<u8> = sqlx::query_scalar(
        "SELECT secret FROM agent_services WHERE workspace_id=$1 AND service=$2",
    )
    .bind(ws.id)
    .bind(&service)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::Conflict("Connect the service first."))?;
    let key = if oauth::remote(&service) {
        oauth::token(&app, ws.id, &service).await?
    } else {
        secrets(&app)?
            .open(ws.id, &secret)
            .ok_or(E::Conflict("Connect the service again."))?
    };
    let left = read(&app.services, &service, &key).await?;
    Ok(Json(json!({"balance": left})))
}
