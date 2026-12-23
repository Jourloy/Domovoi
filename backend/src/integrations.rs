//! Orders of outside services. The service knows only the key of one project; only opaque job IDs and a title enter the
//! tracker. The assigned desktop redeems a per-run credential at the service, with a handler installed on that computer
//! (docs/integrations.md). Never put the content of an order or the credential in an issue.
use crate::{
    App, E, J, P, R,
    auth::{Viewer, access, bearer, invite_token, sha256_hex},
    computers,
    issues::{self, Changes},
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{
    PgPool,
    migrate::{MigrateError, Migrator},
};
use uuid::Uuid;

const MISSING: E = E::NotFound("The order is not available.");

/// Migrations 77 and 78 were rewritten when integrations became general. A database that had them before gets the new
/// tables: its orders stay, and the owner connects the service again.
pub async fn adopt(pool: &PgPool, migrator: &Migrator) -> Result<(), MigrateError> {
    let known: Option<String> = sqlx::query_scalar("SELECT to_regclass('_sqlx_migrations')::text")
        .fetch_one(pool)
        .await?;
    if known.is_none() {
        return Ok(());
    }
    let mut tx = pool.begin().await?;
    for (version, before) in REWRITTEN {
        let now = migrator
            .iter()
            .find(|m| m.version == version)
            .expect("a rewritten migration is there");
        // The row lock also makes another instance that starts now wait, and find nothing left to do.
        let changed = sqlx::query(
            "UPDATE _sqlx_migrations SET checksum=$2 WHERE version=$1 AND encode(checksum,'hex')=$3",
        )
        .bind(version)
        .bind(&*now.checksum)
        .bind(before)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if changed == 0 {
            return Ok(());
        }
    }
    sqlx::raw_sql(ADOPT).execute(&mut *tx).await?;
    sqlx::raw_sql(include_str!("../migrations/0077_integrations.sql"))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

pub const REWRITTEN: [(i64, &str); 2] = [
    (
        77,
        "f248c6e320a26ecf8eb99bc34cb52d11cab84fe256b42564104081d4f1846999ac42d0a9469f0cd7daf914d27ef5759a",
    ),
    (
        78,
        "9ae11b8f6e5db6afc09cb7da935b54b5f2dcd7584568a3d6305da179f3eebf35aacbaeb8cb5c2e698da4bc75b0209216",
    ),
];
const ADOPT: &str = r"
DO $$
DECLARE
    old text;
    c record;
BEGIN
    SELECT left(relname, -length('_provisioned')) INTO STRICT old FROM pg_class
        WHERE relkind = 'r' AND relnamespace = current_schema()::regnamespace AND relname LIKE '%\_provisioned';
    EXECUTE format('ALTER TABLE %I RENAME TO integration_orders', old || '_orders');
    FOR c IN SELECT conname FROM pg_constraint
        WHERE conrelid = 'integration_orders'::regclass AND starts_with(conname, old || '_orders')
    LOOP
        EXECUTE format('ALTER TABLE integration_orders RENAME CONSTRAINT %I TO %I',
            c.conname, 'integration_orders' || substr(c.conname, length(old || '_orders') + 1));
    END LOOP;
    EXECUTE format('DROP TABLE %I, %I', old || '_projects', old || '_provisioned');
END $$;
ALTER TABLE integration_orders ADD COLUMN minutes integer;
UPDATE integration_orders SET minutes = CASE WHEN concept THEN 40 ELSE 80 END;
ALTER TABLE integration_orders ALTER COLUMN minutes SET NOT NULL, DROP COLUMN concept;
";

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let integration: Option<Value> = sqlx::query_scalar(
        "SELECT CASE WHEN n.project_id IS NOT NULL THEN jsonb_build_object('name',n.name,'origin',n.origin,'agentId',n.agent_id) END
         FROM projects p LEFT JOIN integrations n ON n.project_id=p.id
         WHERE p.id=$1 AND p.workspace_id=$2 AND p.archived_at IS NULL",
    )
    .bind(project)
    .bind(ws.id)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::NotFound("Project not found."))?;
    Ok(Json(json!({"integration": integration})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Input {
    name: String,
    origin: String,
    agent_id: Uuid,
}

/// Lowercase words with hyphens: the desktop makes a path of it.
fn check_name(name: &str) -> R<()> {
    let ok = (1..=40).contains(&name.len())
        && name.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    ok.then_some(()).ok_or(E::Bad(
        "An integration name is up to 40 lowercase Latin letters, digits and hyphens.",
    ))
}

/// Only scheme, host and port: the handler adds the paths.
fn clean_origin(value: &str) -> R<String> {
    reqwest::Url::parse(value.trim())
        .ok()
        .filter(|url| {
            matches!(url.scheme(), "https" | "http")
                && url.has_host()
                && url.username().is_empty()
                && url.password().is_none()
                && url.path() == "/"
                && url.query().is_none()
                && url.fragment().is_none()
        })
        .map(|url| url.origin().ascii_serialization())
        .ok_or(E::Bad(
            "The service address looks like https://example.com, without a path.",
        ))
}

pub async fn connect(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<Input>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    check_name(&input.name)?;
    let origin = clean_origin(&input.origin)?;
    if app.secrets.is_none() {
        return Err(E::Conflict(
            "Integrations need SECRETS_KEY on the Domovoi server.",
        ));
    }
    let token = invite_token();
    let mut tx = app.pool.begin().await?;
    let connected = sqlx::query(
        "INSERT INTO integrations(project_id,name,origin,token_hash,agent_id)
         SELECT p.id,$3,$4,$5,u.id FROM projects p JOIN users u ON u.workspace_id=p.workspace_id
         JOIN agent_settings s ON s.agent_id=u.id AND s.enabled
         WHERE p.id=$1 AND p.workspace_id=$2 AND p.agents AND p.archived_at IS NULL
           AND u.id=$6 AND u.kind='app' AND u.disabled_at IS NULL
         ON CONFLICT(project_id) DO UPDATE SET name=excluded.name,origin=excluded.origin,
           token_hash=excluded.token_hash,agent_id=excluded.agent_id",
    )
    .bind(project)
    .bind(ws.id)
    .bind(&input.name)
    .bind(&origin)
    .bind(sha256_hex(&token))
    .bind(input.agent_id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if connected == 0 {
        return Err(E::Bad(
            "Turn on the project and this agent in the agent settings.",
        ));
    }
    // The orders that wait go to the new agent too.
    sqlx::query("UPDATE issues SET assignee_id=$2 WHERE project_id=$1 AND id IN (SELECT issue_id FROM integration_orders WHERE finished_at IS NULL)")
        .bind(project).bind(input.agent_id).execute(&mut *tx).await?;
    crate::evaluations::agent_status(&mut tx, ws.id, Some(project), Some(input.agent_id)).await?;
    crate::automation::announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(Json(json!({
        "integration": {"name": input.name, "origin": origin, "agentId": input.agent_id},
        "token": token,
    })))
}

pub async fn disconnect(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    sqlx::query("DELETE FROM integrations n USING projects p WHERE p.id=n.project_id AND p.id=$1 AND p.workspace_id=$2")
        .bind(project).bind(ws.id).execute(&app.pool).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct Order {
    job: Uuid,
    secret: Uuid,
    title: String,
    #[serde(default = "usual_minutes")]
    minutes: i32,
}
fn usual_minutes() -> i32 {
    60
}

pub async fn submit(State(app): State<App>, h: HeaderMap, J(order): J<Order>) -> R<Json<Value>> {
    let token = sha256_hex(bearer(&h)?);
    if !(1..=240).contains(&order.minutes) {
        return Err(E::Bad("minutes is a number from 1 to 240."));
    }
    let mut tx = app.pool.begin().await?;
    let (project,workspace,agent):(Uuid,Uuid,Uuid)=sqlx::query_as("SELECT p.id,p.workspace_id,n.agent_id FROM integrations n JOIN projects p ON n.project_id=p.id
        WHERE token_hash=$1 AND p.agents AND p.archived_at IS NULL FOR UPDATE OF n").bind(token).fetch_optional(&mut *tx).await?.ok_or(E::Unauth)?;
    let found:Option<Uuid>=sqlx::query_scalar("SELECT i.id FROM integration_orders o JOIN issues i ON i.id=o.issue_id WHERE job=$1 AND i.project_id=$2")
        .bind(order.job).bind(project).fetch_optional(&mut *tx).await?;
    let issue = if let Some(id) = found {
        id
    } else {
        let sealed = app
            .secrets
            .as_ref()
            .ok_or(E::Internal)?
            .seal(order.job, &order.secret.to_string());
        let status =
            crate::evaluations::agent_status(&mut tx, workspace, Some(project), Some(agent))
                .await?;
        let issue = issues::insert_issue(
            &mut tx,
            workspace,
            agent,
            Changes {
                title: Some(order.title),
                priority: Some(1),
                project_id: Some(Some(project)),
                assignee_id: Some(Some(agent)),
                status_id: Some(status),
                ..Default::default()
            },
        )
        .await?;
        sqlx::query(
            "INSERT INTO integration_orders(job,issue_id,secret,minutes) VALUES($1,$2,$3,$4)",
        )
        .bind(order.job)
        .bind(issue)
        .bind(sealed)
        .bind(order.minutes)
        .execute(&mut *tx)
        .await?;
        issue
    };
    let identifier:String=sqlx::query_scalar("SELECT w.key||'-'||i.number FROM workspaces w JOIN issues i ON i.workspace_id=w.id WHERE i.id=$1").bind(issue).fetch_one(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({"identifier":identifier})))
}

// A lease outlasts the desktop's hard timeout. A crash makes the same job available again.
const PENDING:&str="FROM integration_orders o JOIN issues i ON i.id=o.issue_id JOIN projects p ON p.id=i.project_id
    JOIN workspaces w ON w.id=i.workspace_id JOIN integrations n ON n.project_id=p.id
    JOIN agent_settings s ON s.agent_id=n.agent_id AND s.enabled
    WHERE w.id=$1 AND n.agent_id=$2 AND i.assignee_id=$2 AND coalesce(p.computer_id,main_computer(w.id)) IS NOT DISTINCT FROM $3
    AND p.agents AND p.archived_at IS NULL AND i.archived_at IS NULL AND o.finished_at IS NULL
    AND (o.claimed_at IS NULL OR o.claimed_at<now()-make_interval(mins=>o.minutes+10))";

pub async fn queue(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut conn = app.pool.acquire().await?;
    let computer = computers::of(&mut conn, ws.id, &viewer).await?;
    let jobs:Vec<Value>=sqlx::query_scalar(&format!("SELECT jsonb_build_object('job',o.job,'id',w.key||'-'||i.number,'project',p.name,'title',i.title,
        'integration',n.name,'minutes',o.minutes)
        {PENDING} ORDER BY i.created_at LIMIT 50")).bind(ws.id).bind(viewer.id).bind(computer).fetch_all(&mut *conn).await?;
    Ok(Json(json!({"jobs":jobs})))
}

pub async fn claim(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, job)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let computer = computers::of(&mut tx, ws.id, &viewer).await?;
    let (sealed, origin): (Vec<u8>, String) = sqlx::query_as(&format!(
        "SELECT o.secret,n.origin {PENDING} AND o.job=$4 FOR UPDATE OF o"
    ))
    .bind(ws.id)
    .bind(viewer.id)
    .bind(computer)
    .bind(job)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(MISSING)?;
    let secret = app
        .secrets
        .as_ref()
        .and_then(|s| s.open(job, &sealed))
        .ok_or(E::Internal)?;
    let lease = Uuid::new_v4();
    sqlx::query("UPDATE integration_orders SET claimed_at=now(),lease=$2 WHERE job=$1")
        .bind(job)
        .bind(lease)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(json!({"lease":lease,"secret":secret,"origin":origin})))
}

#[derive(Deserialize)]
pub struct ResultBody {
    lease: Uuid,
    ok: bool,
    tokens: i32,
}

pub async fn finish(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, job)): P<(String, Uuid)>,
    J(data): J<ResultBody>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    let mut tx = app.pool.begin().await?;
    let issue:Uuid=sqlx::query_scalar("UPDATE integration_orders o SET finished_at=now(),secret=NULL,tokens=$5 FROM issues i JOIN projects p ON p.id=i.project_id
        WHERE i.workspace_id=$1 AND i.assignee_id=$2 AND o.job=$3 AND o.lease=$4 AND o.issue_id=i.id AND o.finished_at IS NULL
        AND i.archived_at IS NULL AND p.archived_at IS NULL RETURNING i.id")
        .bind(ws.id).bind(viewer.id).bind(job).bind(data.lease).bind(data.tokens.max(0)).fetch_optional(&mut *tx).await?.ok_or(MISSING)?;
    sqlx::query("UPDATE issues SET status_id=(SELECT id FROM statuses WHERE workspace_id=$1 AND type=$3 ORDER BY position LIMIT 1),
        updated_at=now(),completed_at=CASE WHEN $4 THEN now() END,canceled_at=CASE WHEN NOT $4 THEN now() END WHERE id=$2")
        .bind(ws.id).bind(issue).bind(if data.ok{"completed"}else{"canceled"}).bind(data.ok).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_a_folder_and_an_address_has_no_path() {
        for name in ["shop", "my-shop-2"] {
            assert!(check_name(name).is_ok());
        }
        for name in ["", "-shop", "..", "a/b", "Shop", "магазин", &"a".repeat(41)] {
            assert!(check_name(name).is_err());
        }
        assert!(
            matches!(clean_origin(" https://Shop.example/ "), Ok(o) if o == "https://shop.example")
        );
        assert!(
            matches!(clean_origin("http://localhost:3000"), Ok(o) if o == "http://localhost:3000")
        );
        for origin in [
            "shop.example",
            "ftp://shop.example",
            "https://shop.example/orders",
            "https://shop.example?a=1",
            "https://user:pass@shop.example",
        ] {
            assert!(clean_origin(origin).is_err());
        }
    }
}
