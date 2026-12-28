//! Quotes never come from the agent. The account row serializes all reservations.
use super::{DENIED, balance, jobs::Job, oauth, secrets};
use crate::{App, E, R, issues};
use axum::Json;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::time::Duration;
use uuid::Uuid;

pub(super) enum Cost<'a> {
    Read,
    Estimate(i32),
    Scenario(&'a Job),
}

#[derive(Deserialize)]
pub struct Request {
    issue: Option<String>,
    #[serde(default)]
    preview: bool,
    #[serde(flatten)]
    pub(super) args: Map<String, Value>,
}

pub(super) enum Permit {
    Key(String),
    Notice(Json<Value>),
}

#[derive(sqlx::FromRow)]
struct Account {
    secret: Vec<u8>,
    used: i32,
    max_calls: i32,
    budget: i32,
    per_project: i32,
    per_issue: i32,
    per_call: i32,
    unlimited: bool,
}

const LIMIT: E = E::Conflict(
    "The budget for the operation, issue or project is too small. The last 20% is reserved.",
);
const PRICE: E = E::Conflict("Could not check the price or the balance. The request was not sent.");

impl Request {
    pub(super) async fn authorize(
        &self,
        app: &App,
        ws: Uuid,
        agent: Uuid,
        service: &str,
        operation: &str,
        price: Cost<'_>,
    ) -> R<Permit> {
        let access = if oauth::remote(service) {
            Some(oauth::token(app, ws, service).await?)
        } else {
            None
        };
        let mut tx = app.pool.begin().await?;
        let account: Account = sqlx::query_as(
            "SELECT * FROM agent_services
             WHERE workspace_id=$1 AND service=$2 AND $3=ANY(agents) FOR UPDATE",
        )
        .bind(ws)
        .bind(service)
        .bind(agent)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(DENIED)?;
        let key = match access {
            Some(access) => access,
            None => secrets(app)?
                .open(ws, &account.secret)
                .ok_or(E::Conflict("Connect the service again."))?,
        };
        if matches!(price, Cost::Read) {
            tx.commit().await?;
            return Ok(Permit::Key(key));
        }
        if !account.unlimited && account.used >= account.max_calls && !self.preview {
            return Err(DENIED);
        }
        let issue = issues::find_id(&mut *tx, ws, self.issue.as_deref().unwrap_or(""))
            .await?
            .ok_or(E::Bad(
                "Name an issue of the workspace in the issue field, such as DOM-12.",
            ))?;
        let (project,identifier):(Option<Uuid>,String)=sqlx::query_as(
            "SELECT i.project_id, t.key || '-' || i.number FROM issues i JOIN workspaces t ON t.id = i.workspace_id
             WHERE i.id=$1 FOR SHARE OF i",
        )
            .bind(issue).fetch_one(&mut *tx).await?;
        let (total, group, task): (i64, i64, i64) = sqlx::query_as(
            "SELECT coalesce(sum(cost),0),
            coalesce(sum(cost) FILTER (WHERE project_id IS NOT DISTINCT FROM $3),0),
            coalesce(sum(cost) FILTER (WHERE issue_id=$4),0)
            FROM service_runs WHERE workspace_id=$1 AND service=$2",
        )
        .bind(ws)
        .bind(service)
        .bind(project)
        .bind(issue)
        .fetch_one(&mut *tx)
        .await?;
        let cost = match price {
            Cost::Read => unreachable!(),
            Cost::Estimate(n) => n,
            Cost::Scenario(job) => {
                let res = job
                    .request(&app.services, &key)
                    .query(&[("dryRun", "api")])
                    .timeout(Duration::from_secs(8))
                    .send()
                    .await
                    .map_err(|_| PRICE)?;
                if res.status().as_u16() != 269 {
                    return Err(PRICE);
                }
                let data: Value = res.json().await.map_err(|_| PRICE)?;
                data["creativeUnitsCost"]
                    .as_f64()
                    .filter(|n| *n > 0.0 && *n <= 1e9)
                    .ok_or(PRICE)?
                    .ceil() as i32
            }
        };
        let floor = (i64::from(account.budget) + 4) / 5;
        let remaining = (i64::from(account.budget) - floor - total)
            .min(i64::from(account.per_project) - group)
            .min(i64::from(account.per_issue) - task);
        let fits = account.unlimited
            || (account.used < account.max_calls
                && cost <= account.per_call
                && i64::from(cost) <= remaining);
        if !fits && !self.preview {
            return Err(LIMIT);
        }
        let balance = if account.unlimited || service == "meshy" {
            balance::read(&app.services, service, &key)
                .await
                .map_err(|_| PRICE)?
        } else {
            None
        };
        // A second job may see the balance before the first debit. The local allowance
        // (including the floor) must be fully backed, even when the provider is behind.
        // Without limits only this operation has to be.
        let backed = if account.unlimited {
            i64::from(cost)
        } else {
            i64::from(account.budget) - total
        };
        let funded = balance.is_none_or(|n| n >= backed);
        if !funded && !self.preview {
            return Err(E::Conflict(if account.unlimited {
                "The service has too few credits left for this operation. Do the work without it."
            } else {
                "The remaining budget is larger than the Meshy balance. Check the balance and lower the budget."
            }));
        }
        if self.preview {
            return Ok(Permit::Notice(Json(
                json!({"status":"estimate","service":service,"operation":operation,"cost":cost,
                "remaining":(!account.unlimited).then_some(remaining.max(0)),"balance":balance,"allowed":fits && funded}),
            )));
        }
        sqlx::query("INSERT INTO service_runs(workspace_id,service,agent_id,issue_id,identifier,project_id,operation,cost)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)")
            .bind(ws).bind(service).bind(agent).bind(issue).bind(identifier).bind(project).bind(operation)
            .bind(cost).execute(&mut *tx).await?;
        // A timeout or a lost response may still mean a charge. Never refund or retry here.
        sqlx::query("UPDATE agent_services SET used=used+1 WHERE workspace_id=$1 AND service=$2")
            .bind(ws)
            .bind(service)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(Permit::Key(key))
    }
}

pub(super) async fn history(app: &App, ws: Uuid) -> R<Vec<Value>> {
    Ok(sqlx::query_scalar("SELECT json_build_object('id',r.id,'service',service,'agentId',agent_id,'issue',identifier,
        'project',p.name,'operation',operation,'cost',cost,'createdAt',r.created_at)
        FROM service_runs r LEFT JOIN projects p ON p.id=r.project_id
        WHERE r.workspace_id=$1 ORDER BY r.created_at DESC LIMIT 100").bind(ws).fetch_all(&app.pool).await?)
}
