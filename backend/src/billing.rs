//! Plans of people, what they limit, and their payment ("Plans and payment" in `docs/api.md`).
//! A plan covers all the workspaces its person pays for. Over a limit nothing is deleted or locked, only new issues
//! and files are refused.

use crate::{App, E, J, R, auth::Viewer, workspaces::valid_slug};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::time::Duration;
use uuid::Uuid;

const GB: i64 = 1_000_000_000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    id: &'static str,
    name: &'static str,
    /// US dollars for 30 days. The payment service must be able to take exactly this much.
    price: i64,
    six_month_price: i64,
    year_price: i64,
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
        six_month_price: 0,
        year_price: 0,
        storage: GB,
        issues: Some(100),
    },
    Plan {
        id: "pro",
        name: "Pro",
        price: 20,
        six_month_price: 100,
        year_price: 200,
        storage: 20 * GB,
        issues: None,
    },
    Plan {
        id: "studio",
        name: "Studio",
        price: 100,
        six_month_price: 500,
        year_price: 1000,
        storage: 200 * GB,
        issues: None,
    },
];

/// On a server of one's own (`accounts.rs`). It is not among the plans to choose from.
const OWN: Plan = Plan {
    id: "own",
    name: "Your own server",
    price: 0,
    six_month_price: 0,
    year_price: 0,
    storage: i64::MAX,
    issues: None,
};

/// A paid subscription that still gives its plan. A failed renewal is repeated within a day, so one that goes on has two
/// more days.
const ACTIVE: &str = "paid_until > now() - CASE WHEN stopping OR canceled_at IS NOT NULL
    THEN interval '0' ELSE interval '2 days' END";

const ISSUES_ERROR: E = E::Limit(
    "The Free plan holds 100 issues, not counting the archive. Delete the issues you don't need or ask the workspace owner to change the plan in Settings → Plan.",
);
const STORAGE_ERROR: E = E::Limit(
    "The plan has no room for this file. Delete issues with files you don't need or ask the workspace owner to change the plan in Settings → Plan.",
);
const OFF: E = E::Conflict("Payments are not available yet.");
const NOT_READY: E = E::Conflict("The payment page is not ready yet. Try again in a minute.");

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
             UNION ALL SELECT a.size FROM attachments a JOIN messages m ON m.id = a.message_id
                 JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT a.size FROM attachments a JOIN idea_analyses n ON n.id = a.analysis_id
                 WHERE n.workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT v.size FROM video_versions v JOIN issues i ON i.id = v.issue_id
                 WHERE i.workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT k.size FROM knowledge k JOIN projects p ON p.id = k.project_id
                 WHERE p.workspace_id IN (SELECT * FROM paid)
             UNION ALL SELECT size FROM video_stage_files WHERE workspace_id IN (SELECT * FROM paid)) files"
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

/* ---------- The payment service ---------- */

/// The payment service of the hosted site. It takes the money and renews subscriptions, the API only asks how they are.
pub struct Payments {
    pub api: String,
    pub key: String,
    /// The public address of the site, to come back to after the payment.
    pub site: String,
}

enum Fail {
    Refused,
    Unavailable,
}

/// `key` makes a repeated request the same one.
async fn call(
    app: &App,
    payments: &Payments,
    method: Method,
    path: &str,
    key: &str,
    body: Option<&Value>,
) -> Result<Value, Fail> {
    // A person waits for the answers of GET with the page open.
    let seconds = if method == Method::GET { 5 } else { 15 };
    let mut request = app
        .http
        .request(method, format!("{}/api/v1{path}", payments.api))
        .timeout(Duration::from_secs(seconds))
        .bearer_auth(&payments.key)
        .header("idempotency-key", key);
    if let Some(body) = body {
        request = request.json(body);
    }
    let response = request.send().await.map_err(|error| {
        tracing::error!(%error, "the payment service");
        Fail::Unavailable
    })?;
    let status = response.status();
    if !status.is_success() {
        tracing::error!(%status, path, "the payment service refused");
        return Err(if status.is_client_error() {
            Fail::Refused
        } else {
            Fail::Unavailable
        });
    }
    response.json().await.map_err(|_| Fail::Unavailable)
}

async fn ask(app: &App, payments: &Payments, path: &str) -> R<Value> {
    call(app, payments, Method::GET, path, "", None)
        .await
        .map_err(|_| E::Internal)
}

fn time(value: &Value) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value.as_str()?)
        .ok()
        .map(|time| time.to_utc())
}

fn id(value: &Value) -> Option<Uuid> {
    value.as_str()?.parse().ok()
}

#[derive(FromRow)]
struct Order {
    id: Uuid,
    payment_id: Uuid,
    price: i64,
    currency: String,
    subscription_id: Option<Uuid>,
    /// Its renewal has to be stopped.
    stopping: bool,
}

enum Stage {
    /// The person can still pay, by this link if it is ready.
    Open(Option<String>),
    Settled,
}

/// Asks how the order is.
async fn check(app: &App, payments: &Payments, order: &Order) -> R<Stage> {
    let subscription = match order.subscription_id {
        Some(id) => id,
        None => {
            let payment = ask(app, payments, &format!("/payments/{}", order.payment_id)).await?;
            if id(&payment["id"]) != Some(order.payment_id)
                || id(&payment["externalId"]) != Some(order.id)
                || payment["amountMinor"] != order.price * 100
                || payment["currency"] != order.currency
            {
                return Err(E::Internal);
            }
            match payment["status"].as_str() {
                Some("succeeded" | "partially_refunded" | "refunded") => {
                    id(&payment["subscriptionId"]).ok_or(E::Internal)?
                }
                Some("failed" | "cancelled") => {
                    sqlx::query(
                        "UPDATE subscriptions SET failed_at = COALESCE(failed_at, now()) WHERE id = $1 AND paid_at IS NULL",
                    )
                    .bind(order.id)
                    .execute(&app.pool)
                    .await?;
                    return Ok(Stage::Settled);
                }
                _ => return Ok(Stage::Open(payment["checkoutUrl"].as_str().map(Into::into))),
            }
        }
    };
    let found = ask(app, payments, &format!("/subscriptions/{subscription}")).await?;
    take(app, order.id, &found).await?;
    Ok(Stage::Settled)
}

/// Writes down how the subscription of the order is.
async fn take(app: &App, order: Uuid, found: &Value) -> R<()> {
    let (Some(subscription), Some(until)) = (id(&found["id"]), time(&found["paidUntil"])) else {
        tracing::error!(%order, "a subscription without a term");
        return Err(E::Internal);
    };
    // The money went back: the plan has ended, and it must not be renewed.
    let returned = time(&found["nextChargeAt"]).is_some_and(|next| until < next);
    let ended = matches!(found["status"].as_str(), Some("cancelled" | "completed"));
    let mut tx = app.pool.begin().await?;
    let (person, first): (Uuid, bool) = sqlx::query_as(
        "SELECT user_id, paid_at IS NULL FROM subscriptions WHERE id = $1 FOR UPDATE",
    )
    .bind(order)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE subscriptions SET subscription_id = $2, paid_at = COALESCE(paid_at, now()), paid_until = $3,
             failed_at = NULL, stopping = stopping OR $4, checked_at = now(),
             canceled_at = CASE WHEN $5 THEN COALESCE(canceled_at, now()) ELSE canceled_at END WHERE id = $1",
    )
    .bind(order)
    .bind(subscription)
    .bind(until)
    .bind(returned)
    .bind(ended)
    .execute(&mut *tx)
    .await?;
    if first {
        // The new subscription takes the place of the ones before so only one renews.
        sqlx::query(
            "UPDATE subscriptions SET stopping = true
             WHERE user_id = $1 AND id <> $2 AND paid_at IS NOT NULL AND canceled_at IS NULL",
        )
        .bind(person)
        .bind(order)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Stops the renewal of a paid order.
async fn stop(app: &App, payments: &Payments, order: &Order) -> R<()> {
    let subscription = order.subscription_id.ok_or(E::Internal)?;
    let path = format!("/subscriptions/{subscription}/cancel");
    let key = format!("cancel-{subscription}");
    match call(app, payments, Method::POST, &path, &key, None).await {
        Ok(found) => take(app, order.id, &found).await,
        // It may have ended by itself.
        Err(Fail::Refused) => check(app, payments, order).await.map(|_| ()),
        Err(Fail::Unavailable) => Err(E::Internal),
    }
}

/// Once a minute: orders that may still be paid, renewals due now or still to be stopped; the rest once an hour, that is
/// how a refund is noticed.
pub async fn tend(app: &App) {
    let Some(payments) = &app.payments else {
        return;
    };
    let orders: sqlx::Result<Vec<Order>> = sqlx::query_as(
        "SELECT id, payment_id, price, currency, subscription_id, stopping AND canceled_at IS NULL AS stopping FROM subscriptions
         WHERE CASE WHEN paid_at IS NULL THEN created_at > now() - interval '25 hours'
                    ELSE canceled_at IS NULL AND (stopping OR paid_until BETWEEN now() - interval '3 days' AND now())
                         OR checked_at < now() - interval '1 hour'
                             AND paid_until > now() - CASE WHEN canceled_at IS NULL THEN interval '30 days'
                                 ELSE interval '0' END END",
    )
    .fetch_all(&app.pool)
    .await;
    let orders = match orders {
        Ok(orders) => orders,
        Err(error) => return tracing::error!(%error, "reading subscriptions"),
    };
    for order in orders {
        let done = if order.stopping {
            stop(app, payments, &order).await
        } else {
            check(app, payments, &order).await.map(|_| ())
        };
        if done.is_err() {
            tracing::error!(order = %order.id, "a subscription is not settled yet");
        }
    }
}

/* ---------- Handlers ---------- */

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Subscription {
    plan: String,
    email: String,
    price: i64,
    currency: String,
    interval_months: i32,
    paid_until: DateTime<Utc>,
    /// The next payment will be taken at `paid_until`.
    renews: bool,
}

pub async fn get(viewer: Viewer, State(app): State<App>) -> R<Json<Value>> {
    viewer.human()?;
    // A person who has just paid waits for the plan here.
    if let Some(payments) = &app.payments {
        let orders: Vec<Order> = sqlx::query_as(
            "SELECT id, payment_id, price, currency, subscription_id, stopping FROM subscriptions
             WHERE user_id = $1 AND paid_at IS NULL AND created_at > now() - interval '1 hour'",
        )
        .bind(viewer.id)
        .fetch_all(&app.pool)
        .await?;
        for order in orders {
            // What did not work out now, `tend` tries again.
            let _ = check(&app, payments, &order).await;
        }
    }
    let mut conn = app.pool.acquire().await?;
    let subscription: Option<Subscription> = sqlx::query_as(&format!(
        "SELECT plan, email, price, currency, interval_months, paid_until, NOT stopping AND canceled_at IS NULL AS renews FROM subscriptions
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
        "available": app.payments.is_some(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Checkout {
    plan: String,
    price: i64,
    currency: String,
    /// Clients from before the choice of periods only offered 30 days.
    #[serde(default = "monthly")]
    interval_months: i32,
    email: String,
    /// The person agreed to renewal at the selected price and interval.
    renewal_accepted: bool,
    /// Where to come back to.
    workspace: String,
}

fn monthly() -> i32 {
    1
}

/// `name@host` without spaces; the payment service checks the rest.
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
    let payments = app.payments.as_ref().ok_or(OFF)?;
    let plan = match input.plan.as_str() {
        "pro" => &PLANS[1],
        "studio" => &PLANS[2],
        _ => return Err(E::Bad("There is no such plan.")),
    };
    let email = email(&input.email)?;
    let price = match input.interval_months {
        1 => plan.price,
        6 => plan.six_month_price,
        12 => plan.year_price,
        _ => return Err(E::Bad("Choose a billing period of 1, 6 or 12 months.")),
    };
    if input.price != price || input.currency != "USD" {
        return Err(E::Bad(
            "The price has changed. Reload the page and check the new price.",
        ));
    }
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
    let open: Option<Order> = sqlx::query_as(
        "SELECT id, payment_id, price, currency, subscription_id, stopping FROM subscriptions
         WHERE user_id = $1 AND plan = $2 AND email = $3 AND paid_at IS NULL AND failed_at IS NULL
             AND price = $4 AND currency = 'USD' AND interval_months = $5
             AND created_at > now() - interval '23 hours' ORDER BY created_at DESC LIMIT 1",
    )
    .bind(viewer.id)
    .bind(plan.id)
    .bind(email)
    .bind(price)
    .bind(input.interval_months)
    .fetch_optional(&mut *tx)
    .await?;
    let stage = match open {
        Some(order) => check(&app, payments, &order).await?,
        None => Stage::Settled,
    };
    // A different period of this plan may already have been paid for.
    if plan.price <= plan_of(&mut tx, viewer.id).await?.price {
        return Err(E::Conflict(
            "This plan is already active or included in yours. You can choose it when the paid period ends.",
        ));
    }
    if let Stage::Open(url) = stage {
        return Ok(Json(json!({"url": url.ok_or(NOT_READY)?})));
    }

    let order = Uuid::new_v4();
    let back = |state: &str| {
        format!(
            "{}/w/{}/settings?tab=plan&payment={state}",
            payments.site, input.workspace
        )
    };
    let body = json!({
        "externalId": order,
        "accountId": viewer.id,
        "amountMinor": price * 100,
        "currency": "USD",
        "intervalMonths": input.interval_months,
        "email": email,
        "description": format!("Domovoi, the {} plan", plan.name),
        "successUrl": back(plan.id),
        "failUrl": back("failed"),
    });
    let key = order.to_string();
    let payment = call(&app, payments, Method::POST, "/payments", &key, Some(&body))
        .await
        .map_err(|_| E::Internal)?;
    if payment["status"] == "failed"
        || payment["currency"] != body["currency"]
        || payment["amountMinor"] != body["amountMinor"]
        || payment["externalId"] != body["externalId"]
    {
        return Err(E::Conflict(
            "The payment could not be started. Check the email or try again later.",
        ));
    }
    sqlx::query(
        "INSERT INTO subscriptions (id, user_id, plan, email, payment_id, price, currency, interval_months)
         VALUES ($1, $2, $3, $4, $5, $6, 'USD', $7)",
    )
    .bind(order)
    .bind(viewer.id)
    .bind(plan.id)
    .bind(email)
    .bind(id(&payment["id"]).ok_or(E::Internal)?)
    .bind(price)
    .bind(input.interval_months)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    let url = payment["checkoutUrl"].as_str().ok_or(NOT_READY)?;
    Ok(Json(json!({"url": url})))
}

/// Stops the renewal; the plan stays until the end of the paid term.
pub async fn cancel(viewer: Viewer, State(app): State<App>) -> R<StatusCode> {
    viewer.human()?;
    let payments = app.payments.as_ref().ok_or(OFF)?;
    let orders: Vec<Order> = sqlx::query_as(
        "UPDATE subscriptions SET stopping = true
         WHERE user_id = $1 AND paid_at IS NOT NULL AND canceled_at IS NULL
         RETURNING id, payment_id, price, currency, subscription_id, stopping",
    )
    .bind(viewer.id)
    .fetch_all(&app.pool)
    .await?;
    for order in orders {
        // What was not stopped now, `tend` tries again.
        if stop(&app, payments, &order).await.is_err() {
            tracing::error!(order = %order.id, "the renewal is not stopped yet");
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
