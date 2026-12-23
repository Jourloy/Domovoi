//! Plans of people, what they limit, and their payment through LavaTop ("Plans and payment" in `docs/api.md`).
//! A plan covers all the workspaces its person pays for. Over a limit nothing is deleted or locked, only new issues
//! and files are refused.

use crate::{
    App, E, J, R,
    auth::{Viewer, sha256_hex},
    workspaces::valid_slug,
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use uuid::Uuid;

const GB: i64 = 1_000_000_000;

#[derive(Serialize)]
pub struct Plan {
    id: &'static str,
    name: &'static str,
    /// Rubles for 30 days. The offers in LavaTop must have the same prices.
    price: i64,
    /// Bytes of files.
    storage: i64,
    /// Issues outside the archive; `None` — any number.
    issues: Option<i64>,
}

/// From the smallest to the largest.
const PLANS: [Plan; 3] = [
    Plan {
        id: "free",
        name: "Free",
        price: 0,
        storage: GB,
        issues: Some(100),
    },
    Plan {
        id: "pro",
        name: "Pro",
        price: 2_000,
        storage: 20 * GB,
        issues: None,
    },
    Plan {
        id: "studio",
        name: "Studio",
        price: 10_000,
        storage: 200 * GB,
        issues: None,
    },
];

/// On a server of one's own (`accounts.rs`). It is not among the plans to choose from.
const OWN: Plan = Plan {
    id: "own",
    name: "Your own server",
    price: 0,
    storage: i64::MAX,
    issues: None,
};

/// A paid subscription that still gives its plan. LavaTop repeats a failed renewal after 8 and 24 hours, so one that
/// goes on has two more days.
const ACTIVE: &str = "paid_until > now() - CASE WHEN stopping OR canceled_at IS NOT NULL
    THEN interval '0' ELSE interval '2 days' END";

const ISSUES_ERROR: E = E::Limit(
    "The Free plan holds 100 issues, not counting the archive. Delete the issues you don't need or ask the workspace owner to change the plan in Settings → Plan.",
);
const STORAGE_ERROR: E = E::Limit(
    "The plan has no room for this file. Delete issues with files you don't need or ask the workspace owner to change the plan in Settings → Plan.",
);
const OFF: E = E::Conflict("Payments are not available yet.");

/* ---------- Limits ---------- */

/// The largest of the plans the person has.
async fn plan_of(conn: &mut PgConnection, person: Uuid) -> R<&'static Plan> {
    let ids: Vec<String> = sqlx::query_scalar(&format!(
        "SELECT gift_plan FROM users WHERE id = $1 AND gift_plan IS NOT NULL
         UNION ALL SELECT plan FROM subscriptions WHERE user_id = $1 AND {ACTIVE}"
    ))
    .bind(person)
    .fetch_all(conn)
    .await?;
    if ids.iter().any(|id| id == OWN.id) {
        return Ok(&OWN);
    }
    let largest = PLANS
        .iter()
        .rev()
        .find(|plan| ids.iter().any(|id| id == plan.id));
    Ok(largest.unwrap_or(&PLANS[0]))
}

/// The workspaces the person `$1` pays for.
const PAID: &str = "SELECT workspace_id FROM members
    WHERE user_id = $1 AND role = 'owner' AND workspace_payer(workspace_id) = $1";

/// Uploads taken from a YouTube channel are not shown among the issues and are not counted.
async fn issues_of(conn: &mut PgConnection, person: Uuid) -> R<i64> {
    Ok(sqlx::query_scalar(&format!(
        "SELECT count(*) FROM issues i LEFT JOIN projects p ON p.id = i.project_id
         WHERE i.workspace_id IN ({PAID}) AND i.archived_at IS NULL AND p.archived_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = i.id AND v.imported)"
    ))
    .bind(person)
    .fetch_one(conn)
    .await?)
}

/// Bytes of all the files, with the ones still being uploaded.
async fn storage_of(conn: &mut PgConnection, person: Uuid) -> R<i64> {
    Ok(sqlx::query_scalar(&format!(
        "WITH paid AS ({PAID})
         SELECT COALESCE(sum(size), 0)::bigint FROM (
             SELECT size FROM attachments WHERE workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT a.size FROM attachments a JOIN issues i ON i.id = a.issue_id
                 WHERE i.workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT a.size FROM attachments a JOIN idea_analyses n ON n.id = a.analysis_id
                 WHERE n.workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT v.size FROM video_versions v JOIN issues i ON i.id = v.issue_id
                 WHERE i.workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT f.size FROM video_stage_files f JOIN projects p ON p.id = f.project_id
                 WHERE p.workspace_id IN (SELECT * FROM paid)) files"
    ))
    .bind(person)
    .fetch_one(conn)
    .await?)
}

async fn payer(conn: &mut PgConnection, workspace: Uuid) -> R<Uuid> {
    Ok(sqlx::query_scalar("SELECT workspace_payer($1)")
        .bind(workspace)
        .fetch_one(conn)
        .await?)
}

/// Until the end of the transaction nobody else adds anything on the person's account.
async fn hold(conn: &mut PgConnection, person: Uuid) -> R<()> {
    sqlx::query("SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE")
        .bind(person)
        .execute(conn)
        .await?;
    Ok(())
}

/// Whether the workspace may have one more issue; call it in the transaction that adds it.
pub(crate) async fn allow_issue(conn: &mut PgConnection, workspace: Uuid) -> R<()> {
    let person = payer(conn, workspace).await?;
    let Some(limit) = plan_of(conn, person).await?.issues else {
        return Ok(());
    };
    hold(conn, person).await?;
    if issues_of(conn, person).await? >= limit {
        return Err(ISSUES_ERROR);
    }
    Ok(())
}

/// Whether the workspace may have a file of `size` bytes more; call it in the transaction that adds its row.
pub(crate) async fn allow_file(conn: &mut PgConnection, workspace: Uuid, size: i64) -> R<()> {
    let person = payer(conn, workspace).await?;
    hold(conn, person).await?;
    let limit = plan_of(conn, person).await?.storage;
    if storage_of(conn, person).await?.saturating_add(size) > limit {
        return Err(STORAGE_ERROR);
    }
    Ok(())
}

/* ---------- LavaTop ---------- */

/// https://developers.lava.top/ru, https://gate.lava.top/docs. There is no test environment.
pub struct Lava {
    /// Another address only in tests.
    pub api: String,
    pub key: String,
    /// What LavaTop sends in `X-Api-Key` with its events.
    pub webhook_key: String,
    pub pro_offer: Uuid,
    pub studio_offer: Uuid,
    /// The public address of the site, to come back to after the payment.
    pub site: String,
}

pub const LAVA_API: &str = "https://gate.lava.top";

/// Why there is no answer. The body is left out of the journal: it may have the address of the person.
enum Fail {
    Status(StatusCode),
    Other,
}

async fn call(
    app: &App,
    lava: &Lava,
    method: Method,
    path: &str,
    query: &[(&str, &str)],
    body: Option<Value>,
) -> Result<Value, Fail> {
    let mut request = app
        .http
        .request(method, format!("{}{path}", lava.api))
        .header("X-Api-Key", &lava.key)
        .query(query);
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.map_err(|error| {
        tracing::error!(error = %error.without_url(), "LavaTop");
        Fail::Other
    })?;
    let status = response.status();
    if !status.is_success() {
        tracing::error!(%status, path, "LavaTop refused");
        return Err(Fail::Status(status));
    }
    if status == StatusCode::NO_CONTENT {
        return Ok(Value::Null);
    }
    response.json().await.map_err(|_| Fail::Other)
}

fn time(value: &Value) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value.as_str()?)
        .ok()
        .map(|time| time.to_utc())
}

fn contract(value: &Value) -> Option<Uuid> {
    value.as_str()?.parse().ok()
}

/// A payment of the subscription: 30 days from it. The same payment, told again by an event or a check, changes nothing.
async fn paid(app: &App, contract: Uuid, at: DateTime<Utc>) -> R<()> {
    let mut tx = app.pool.begin().await?;
    let row: Option<(Uuid, Uuid, bool)> = sqlx::query_as(
        "SELECT id, user_id, paid_at IS NULL FROM subscriptions
         WHERE contract_id = $1 AND (paid_at IS NULL OR paid_at < $2 - interval '1 day') FOR UPDATE",
    )
    .bind(contract)
    .bind(at)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((id, person, first)) = row else {
        return Ok(());
    };
    sqlx::query(
        "UPDATE subscriptions SET paid_at = $2, paid_until = $2 + interval '30 days', failed_at = NULL WHERE id = $1",
    )
    .bind(id)
    .bind(at)
    .execute(&mut *tx)
    .await?;
    if first {
        // The new subscription takes the place of the ones before: nobody pays twice a month.
        sqlx::query(
            "UPDATE subscriptions SET stopping = true
             WHERE user_id = $1 AND id <> $2 AND paid_at IS NOT NULL AND canceled_at IS NULL",
        )
        .bind(person)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn failed(app: &App, contract: Uuid) -> R<()> {
    sqlx::query(
        "UPDATE subscriptions SET failed_at = now() WHERE contract_id = $1 AND paid_at IS NULL",
    )
    .bind(contract)
    .execute(&app.pool)
    .await?;
    Ok(())
}

async fn canceled(app: &App, contract: Uuid) -> R<()> {
    sqlx::query(
        "UPDATE subscriptions SET canceled_at = COALESCE(canceled_at, now()) WHERE contract_id = $1",
    )
    .bind(contract)
    .execute(&app.pool)
    .await?;
    Ok(())
}

/// Asks how the first payment went. `true` while the person can still pay by its link.
async fn check_first(app: &App, lava: &Lava, contract: Uuid) -> R<bool> {
    let path = format!("/api/v2/invoices/{contract}");
    let Ok(invoice) = call(app, lava, Method::GET, &path, &[], None).await else {
        return Err(E::Internal);
    };
    match invoice["status"].as_str() {
        Some("COMPLETED") => {
            paid(
                app,
                contract,
                time(&invoice["datetime"]).unwrap_or_else(Utc::now),
            )
            .await?;
            Ok(false)
        }
        Some("FAILED") => {
            failed(app, contract).await?;
            Ok(false)
        }
        _ => Ok(true),
    }
}

/// Asks about renewals whose event did not come.
async fn check_renewal(app: &App, lava: &Lava, contract: Uuid) -> R<()> {
    let path = format!("/api/v1/subscriptions/{contract}");
    let Ok(found) = call(app, lava, Method::GET, &path, &[], None).await else {
        return Err(E::Internal);
    };
    let last = found["recurrentPayments"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|payment| payment["status"] == "COMPLETED")
        .filter_map(|payment| time(&payment["datetime"]))
        .max();
    if let Some(at) = last {
        paid(app, contract, at).await?;
    }
    if matches!(
        found["subscriptionStatus"].as_str(),
        Some("CANCELLED" | "FAILED")
    ) {
        canceled(app, contract).await?;
    }
    Ok(())
}

async fn stop(app: &App, lava: &Lava, contract: Uuid, email: &str) -> R<()> {
    let id = contract.to_string();
    let query = [("contractId", id.as_str()), ("email", email)];
    match call(
        app,
        lava,
        Method::DELETE,
        "/api/v1/subscriptions",
        &query,
        None,
    )
    .await
    {
        Ok(_) => canceled(app, contract).await,
        // It may have ended by itself.
        Err(_) => check_renewal(app, lava, contract).await,
    }
}

/// Once a minute: what the events did not tell, and renewals still to be stopped.
pub async fn tend(app: &App) {
    let Some(lava) = &app.lava else { return };
    let rows: sqlx::Result<Vec<(Uuid, String, bool, bool)>> = sqlx::query_as(
        "SELECT contract_id, email, paid_at IS NULL, stopping FROM subscriptions
         WHERE CASE WHEN paid_at IS NULL THEN failed_at IS NULL AND created_at > now() - interval '25 hours'
                    ELSE canceled_at IS NULL AND (stopping
                         OR paid_until BETWEEN now() - interval '3 days' AND now()) END",
    )
    .fetch_all(&app.pool)
    .await;
    let rows = match rows {
        Ok(rows) => rows,
        Err(error) => return tracing::error!(%error, "reading subscriptions"),
    };
    for (contract, email, first, stopping) in rows {
        let done = if first {
            check_first(app, lava, contract).await.map(|_| ())
        } else if stopping {
            stop(app, lava, contract, &email).await
        } else {
            check_renewal(app, lava, contract).await
        };
        if done.is_err() {
            tracing::error!(%contract, "a subscription is not settled yet");
        }
    }
}

/// `POST /api/v1/lava`: events of LavaTop. It repeats one until the answer is 2xx, so an event of another product, an
/// unknown one and a repeated one are accepted too.
pub async fn event(
    State(app): State<App>,
    headers: HeaderMap,
    J(event): J<Value>,
) -> R<StatusCode> {
    let lava = app.lava.as_ref().ok_or(E::Unauth)?;
    let key = headers
        .get("x-api-key")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    // Digests take the same time to compare whatever the key.
    if sha256_hex(key) != sha256_hex(&lava.webhook_key) {
        return Err(E::Unauth);
    }
    // Refunds and disputes come in another form than payments.
    let kind = event["eventType"].as_str().or(event["event_type"].as_str());
    let own = contract(&event["contractId"]);
    let parent = contract(&event["parentContractId"]);
    let at = time(&event["timestamp"]).unwrap_or_else(Utc::now);
    match (kind, own, parent) {
        (Some("payment.success"), Some(id), _) => paid(&app, id, at).await?,
        (Some("payment.failed"), Some(id), _) => failed(&app, id).await?,
        (Some("subscription.recurring.payment.success"), _, Some(id)) => paid(&app, id, at).await?,
        // It comes after the last attempt, and LavaTop has ended the subscription.
        (Some("subscription.recurring.payment.failed"), _, Some(id)) => canceled(&app, id).await?,
        (Some("subscription.cancelled"), Some(id), _) => {
            canceled(&app, parent.unwrap_or(id)).await?
        }
        (Some("refund.success" | "chargeback.initiated"), ..) => returned(&app, &event).await?,
        _ => tracing::warn!(kind, "an event of LavaTop is passed over"),
    }
    Ok(StatusCode::NO_CONTENT)
}

/// The money went back: the plan ends now and is not renewed. A partial refund leaves it.
async fn returned(app: &App, event: &Value) -> R<()> {
    let data = &event["data"];
    if data["refund_type"] == "partial" {
        return Ok(());
    }
    let Some(contract) = contract(&data["parent_invoice_id"]) else {
        tracing::warn!("money of a payment without a contract was returned");
        return Ok(());
    };
    let at = time(&event["created_at"]).unwrap_or_else(Utc::now);
    sqlx::query(
        "UPDATE subscriptions SET stopping = true, paid_until = LEAST(paid_until, $2)
         WHERE contract_id = $1 AND paid_at < $2",
    )
    .bind(contract)
    .bind(at)
    .execute(&app.pool)
    .await?;
    Ok(())
}

/* ---------- Handlers ---------- */

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Subscription {
    plan: String,
    email: String,
    paid_until: DateTime<Utc>,
    /// The next payment will be taken at `paid_until`.
    renews: bool,
}

pub async fn get(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.human()?;
    let mut conn = app.pool.acquire().await?;
    let subscription: Option<Subscription> = sqlx::query_as(&format!(
        "SELECT plan, email, paid_until, NOT stopping AND canceled_at IS NULL AS renews FROM subscriptions
         WHERE user_id = $1 AND {ACTIVE} ORDER BY plan = 'studio' DESC, renews DESC, paid_until DESC LIMIT 1"
    ))
    .bind(viewer.id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(Json(json!({
        "plans": PLANS,
        "plan": plan_of(&mut conn, viewer.id).await?.id,
        "usage": {
            "storage": storage_of(&mut conn, viewer.id).await?,
            "issues": issues_of(&mut conn, viewer.id).await?,
        },
        "subscription": subscription,
        "available": app.lava.is_some(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkout {
    plan: String,
    email: String,
    /// The person agreed to a payment every 30 days.
    renewal_accepted: bool,
    /// Where to come back to.
    workspace: String,
}

/// `name@host` without spaces; LavaTop checks the rest.
fn email(value: &str) -> R<&str> {
    let value = value.trim();
    match value.split_once('@') {
        Some((name, host))
            if !name.is_empty()
                && host.contains('.')
                && value.len() <= 254
                && !value.contains(char::is_whitespace) =>
        {
            Ok(value)
        }
        _ => Err(E::Bad("Enter an email for the receipt.")),
    }
}

pub async fn checkout(
    viewer: Viewer,
    State(app): State<App>,
    J(input): J<Checkout>,
) -> R<Json<Value>> {
    viewer.human()?;
    let lava = app.lava.as_ref().ok_or(OFF)?;
    let (plan, offer) = match input.plan.as_str() {
        "pro" => (&PLANS[1], lava.pro_offer),
        "studio" => (&PLANS[2], lava.studio_offer),
        _ => return Err(E::Bad("There is no such plan.")),
    };
    let email = email(&input.email)?;
    if !input.renewal_accepted {
        return Err(E::Bad("Agree to automatic payments to continue."));
    }
    if !valid_slug(&input.workspace) {
        return Err(E::NotFound("Not found."));
    }
    // A second click waits for the first one and gets the same link.
    let mut tx = app.pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('billing' || $1, 0))")
        .bind(viewer.id.to_string())
        .execute(&mut *tx)
        .await?;
    let open: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT contract_id, payment_url FROM subscriptions
         WHERE user_id = $1 AND plan = $2 AND email = $3 AND paid_at IS NULL AND failed_at IS NULL
             AND created_at > now() - interval '23 hours' ORDER BY created_at DESC LIMIT 1",
    )
    .bind(viewer.id)
    .bind(plan.id)
    .bind(email)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some((contract, url)) = open
        && check_first(&app, lava, contract).await?
    {
        return Ok(Json(json!({"url": url})));
    }
    if plan.price <= plan_of(&mut tx, viewer.id).await?.price {
        return Err(E::Conflict(
            "This plan is already active or included in yours. You can choose it when the paid period ends.",
        ));
    }

    let mut body = json!({
        "email": email,
        "offerId": offer,
        "currency": "RUB",
        "periodicity": "MONTHLY",
        "buyerLanguage": "EN",
    });
    // LavaTop comes back only to https, so not to a local site.
    if lava.site.starts_with("https://") {
        let back = |state: &str| {
            let site = lava.site.trim_end_matches('/');
            format!(
                "{site}/w/{}/settings?tab=plan&payment={state}",
                input.workspace
            )
        };
        body["successful_return_url"] = back(plan.id).into();
        body["failure_return_url"] = back("failed").into();
        body["cancel_return_url"] = back("failed").into();
    }
    let invoice = call(&app, lava, Method::POST, "/api/v3/invoice", &[], Some(body))
        .await
        .map_err(|fail| match fail {
            Fail::Status(StatusCode::BAD_REQUEST) => {
                E::Bad("LavaTop did not accept the payment details. Check the email.")
            }
            _ => E::Internal,
        })?;
    // The person agreed to the price on the site.
    let total = &invoice["amountTotal"];
    if total["currency"] != "RUB" || total["amount"].as_f64() != Some(plan.price as f64) {
        tracing::error!(plan = plan.id, %total, "the price in LavaTop differs from the plan's");
        return Err(E::Conflict(
            "Payment is temporarily unavailable: the price in LavaTop differs from the price of the plan.",
        ));
    }
    let (Some(contract), Some(url)) = (contract(&invoice["id"]), invoice["paymentUrl"].as_str())
    else {
        tracing::error!("LavaTop gave no link to pay");
        return Err(E::Internal);
    };
    sqlx::query(
        "INSERT INTO subscriptions (user_id, plan, email, contract_id, payment_url) VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(viewer.id)
    .bind(plan.id)
    .bind(email)
    .bind(contract)
    .bind(url)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"url": url})))
}

/// Stops the renewal; the plan stays until the end of the paid term.
pub async fn cancel(viewer: Viewer, State(app): State<App>) -> R<StatusCode> {
    viewer.human()?;
    let lava = app.lava.as_ref().ok_or(OFF)?;
    let rows: Vec<(Uuid, String)> = sqlx::query_as(
        "UPDATE subscriptions SET stopping = true
         WHERE user_id = $1 AND paid_at IS NOT NULL AND canceled_at IS NULL RETURNING contract_id, email",
    )
    .bind(viewer.id)
    .fetch_all(&app.pool)
    .await?;
    for (contract, email) in rows {
        // What LavaTop did not stop now, `tend` tries again.
        if stop(&app, lava, contract, &email).await.is_err() {
            tracing::error!(%contract, "the renewal is not stopped yet");
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plans_grow_with_the_price() {
        for pair in PLANS.windows(2) {
            assert!(pair[0].price < pair[1].price && pair[0].storage < pair[1].storage);
        }
    }

    #[test]
    fn an_email_has_a_name_and_a_host() {
        assert_eq!(email(" a@b.co ").ok(), Some("a@b.co"));
        for bad in ["", "a", "@b.co", "a@b", "a b@c.co"] {
            assert!(email(bad).is_err(), "{bad}");
        }
    }
}
