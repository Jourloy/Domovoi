//! Sign-in on a server of one's own. Runs only when `DATABASE_DSN_TEST` is set, on an empty database.

use axum::{Router, routing::get};
use domovoi::{
    App, Cfg, accounts, build_router, migrate,
    telemetry::{self, Telemetry},
    updates::Updates,
};
use reqwest::{Client, Method, StatusCode};
use serde_json::{Value, json};

struct Server {
    http: Client,
    base: String,
}

impl Server {
    /// The status, the cookie that was set and the body.
    async fn call(
        &self,
        method: Method,
        path: &str,
        token: &str,
        cookie: &str,
        body: Value,
    ) -> (StatusCode, String, Value) {
        let mut request = self
            .http
            .request(method, format!("{}/api/v1{path}", self.base))
            .header("cookie", format!("other=1; auth_refresh={cookie}"));
        if !token.is_empty() {
            request = request.bearer_auth(token);
        }
        if !body.is_null() {
            request = request.json(&body);
        }
        let response = request.send().await.unwrap();
        let cookie = response
            .headers()
            .get("set-cookie")
            .and_then(|value| value.to_str().unwrap().split([';', '=']).nth(1))
            .unwrap_or("")
            .to_owned();
        let status = response.status();
        (status, cookie, response.json().await.unwrap_or(Value::Null))
    }

    async fn login(&self, email: &str, password: &str) -> (StatusCode, String, String) {
        let body = json!({"email": email, "password": password});
        let (status, cookie, body) = self.call(Method::POST, "/auth/login", "", "", body).await;
        let token = body["accessToken"].as_str().unwrap_or("").to_owned();
        (status, cookie, token)
    }
}

#[tokio::test]
async fn people_sign_in_with_an_email_and_a_password() {
    let Ok(dsn) = std::env::var("DATABASE_DSN_TEST") else {
        return;
    };
    let pool = sqlx::PgPool::connect(&dsn).await.unwrap();
    migrate(&pool).await.unwrap();
    let cfg = Cfg {
        self_hosted: true,
        auth_url: String::new(),
        auth_token: String::new(),
        project_code: String::new(),
    };
    let router = build_router(App::new(pool.clone(), cfg).unwrap());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let server = Server {
        http: Client::new(),
        base,
    };
    let none = Value::Null;

    // The first account comes from the installer and runs the server.
    let password = accounts::issue(&pool, "Owner@home.lan").await.unwrap();
    assert_eq!(
        server.login("owner@home.lan", "wrong").await.0,
        StatusCode::BAD_REQUEST
    );
    let (status, cookie, token) = server.login(" OWNER@home.lan", &password).await;
    assert_eq!(status, StatusCode::OK);
    let (_, _, me) = server
        .call(Method::GET, "/me", &token, "", none.clone())
        .await;
    assert_eq!(
        (&me["admin"], &me["selfHosted"], &me["api"]),
        (&json!(true), &json!(true), &json!(1))
    );
    // No limits and nothing to pay for.
    let (_, _, billing) = server
        .call(Method::GET, "/me/billing", &token, "", none.clone())
        .await;
    assert_eq!(billing["plan"], "own");
    assert_eq!(billing["available"], false);

    // Two tabs refresh at once and both go on.
    let mut tabs = Vec::new();
    for _ in 0..2 {
        let (status, _, body) = server
            .call(Method::POST, "/auth/refresh", "", &cookie, none.clone())
            .await;
        assert_eq!(status, StatusCode::OK);
        tabs.push(body["accessToken"].as_str().unwrap().to_owned());
    }
    for tab in &tabs {
        let (status, ..) = server.call(Method::GET, "/me", tab, "", none.clone()).await;
        assert_eq!(status, StatusCode::OK);
    }

    // Others come by an invite only.
    let workspace = json!({"name": "Home", "slug": "home", "key": "HOM"});
    let (status, ..) = server
        .call(Method::POST, "/workspaces", &token, "", workspace)
        .await;
    assert!(status.is_success());
    for number in 0..101 {
        let body = json!({"title": format!("Issue {number}")});
        let (status, _, answer) = server
            .call(Method::POST, "/workspaces/home/issues", &token, "", body)
            .await;
        assert!(status.is_success(), "{number}: {status} {answer}");
    }
    let (_, _, invite) = server
        .call(
            Method::POST,
            "/workspaces/home/invites",
            &token,
            "",
            none.clone(),
        )
        .await;
    let invite = invite["invite"]["token"].as_str().unwrap();
    let guest = |invite: &str, password: &str| json!({"email": "guest@home.lan", "password": password, "invite": invite});
    for (body, expected) in [
        (guest("stranger", "long enough"), StatusCode::NOT_FOUND),
        (guest(invite, "short"), StatusCode::BAD_REQUEST),
        (guest(invite, "long enough"), StatusCode::OK),
        (guest(invite, "long enough"), StatusCode::CONFLICT),
    ] {
        let (status, ..) = server
            .call(Method::POST, "/auth/register", "", "", body)
            .await;
        assert_eq!(status, expected);
    }
    let (_, _, guest) = server.login("guest@home.lan", "long enough").await;
    let (_, _, me) = server
        .call(Method::GET, "/me", &guest, "", none.clone())
        .await;
    assert_eq!(me["admin"], false);

    // A new password signs out the other browsers and leaves this one.
    let (_, other, _) = server.login("owner@home.lan", &password).await;
    let change = |current: &str| json!({"current": current, "password": "a new password"});
    let (status, ..) = server
        .call(Method::PUT, "/me/password", &token, "", change("wrong"))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, ..) = server
        .call(Method::PUT, "/me/password", &token, "", change(&password))
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    for (cookie, expected) in [(&other, 401), (&cookie, 200)] {
        let (status, ..) = server
            .call(Method::POST, "/auth/refresh", "", cookie, none.clone())
            .await;
        assert_eq!(status, expected);
    }

    // Signing out ends the access tokens as well.
    let (status, ..) = server
        .call(Method::POST, "/auth/logout", "", &cookie, none.clone())
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    for token in [&token, &tabs[0]] {
        let (status, ..) = server
            .call(Method::GET, "/me", token, "", none.clone())
            .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }

    // The command gives a forgotten password anew, and the account still runs the server.
    let password = accounts::issue(&pool, "owner@home.lan").await.unwrap();
    let (_, _, token) = server.login("owner@home.lan", &password).await;
    let (_, _, me) = server.call(Method::GET, "/me", &token, "", none).await;
    assert_eq!(me["admin"], true);

    for _ in 0..10 {
        server.login("nobody@home.lan", "wrong").await;
    }
    assert_eq!(
        server.login("nobody@home.lan", "wrong").await.0,
        StatusCode::TOO_MANY_REQUESTS
    );
}

/// The test's own Auth: any token is the admin of the site.
async fn admin() -> axum::Json<Value> {
    axum::Json(json!({
        "active": true, "claims": {"tokenType": "access"}, "account": {"id": "boss"},
        "profile": {"projectCode": "domovoi", "status": "active", "role": "admin"},
    }))
}

async fn serve(router: axum::Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    base
}

/// Needs two more empty databases, for the server and for the site that takes its reports.
#[tokio::test]
async fn a_server_reports_numbers_only_and_can_be_silent() {
    let (Ok(own), Ok(site)) = (
        std::env::var("DATABASE_DSN_TEST_OWN"),
        std::env::var("DATABASE_DSN_TEST_SITE"),
    ) else {
        return;
    };
    let auth = serve(axum::Router::new().fallback(admin)).await;
    let mut pools = Vec::new();
    let mut apps = Vec::new();
    for (dsn, self_hosted) in [(own, true), (site, false)] {
        let pool = sqlx::PgPool::connect(&dsn).await.unwrap();
        migrate(&pool).await.unwrap();
        let cfg = Cfg {
            self_hosted,
            auth_url: auth.clone(),
            auth_token: String::new(),
            project_code: "domovoi".into(),
        };
        apps.push(App::new(pool.clone(), cfg).unwrap());
        pools.push(pool);
    }
    let site = serve(build_router(apps.pop().unwrap())).await;
    let mut app = apps.pop().unwrap();
    app.telemetry = Some(std::sync::Arc::new(Telemetry {
        collector: format!("{site}/api/v1/telemetry"),
        on: true,
        version: "0.8.0".into(),
    }));
    let updates = std::env::temp_dir().join(format!("domovoi-updates-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&updates).unwrap();
    app.updates = Some(std::sync::Arc::new(Updates::new(
        "0.8.0".into(),
        serve(Router::new().route("/version", get(|| async { "0.8.1\n" }))).await,
        updates.clone(),
        "update.sh".into(),
    )));
    let own = serve(build_router(app.clone())).await;
    let (own_pool, site_pool) = (&pools[0], &pools[1]);

    let password = accounts::issue(own_pool, "secret-owner@home.lan")
        .await
        .unwrap();
    sqlx::raw_sql(
        "INSERT INTO workspaces (slug, name, key) VALUES ('secret-slug', 'Secret workspace', 'SECRET');
         INSERT INTO users (kind, name, workspace_id)
             SELECT 'app', a.name, w.id FROM workspaces w, (VALUES ('Codex'), ('Secret agent')) a (name);
         INSERT INTO agent_runs (workspace_id, agent_id, issue, kind, started_at, ended_at, ok, tokens, model)
             SELECT u.workspace_id, u.id, 'SECRET-' || n, 'work', t, t + interval '6 minutes', n > 1, 100,
                    CASE n WHEN 1 THEN 'gpt-5.2' WHEN 2 THEN 'gpt-5.2' ELSE 'secret-model' END
             FROM users u, generate_series(1, 3) n,
                  LATERAL (SELECT (current_date - 1)::timestamp AT TIME ZONE 'UTC' + n * interval '1 hour' AS t) t
             WHERE u.kind = 'app';",
    )
    .execute(own_pool)
    .await
    .unwrap();
    let own = Server {
        http: Client::new(),
        base: own,
    };
    let (_, _, token) = own.login("secret-owner@home.lan", &password).await;
    let reports = || async {
        sqlx::query_scalar::<_, Value>("SELECT report FROM telemetry_reports")
            .fetch_all(site_pool)
            .await
            .unwrap()
    };
    let switch = |enabled: bool| {
        own.call(
            Method::PUT,
            "/admin/telemetry",
            &token,
            "",
            json!({"enabled": enabled}),
        )
    };

    // Turned off, it says nothing.
    assert_eq!(switch(false).await.0, StatusCode::NO_CONTENT);
    telemetry::tend(&app).await;
    assert!(reports().await.is_empty());

    // A new version is offered, and only the admin's word starts the update.
    let update = |method| own.call(method, "/admin/update", &token, "", Value::Null);
    let (_, _, offer) = update(Method::GET).await;
    assert_eq!(offer["latest"], "0.8.1", "{offer}");
    assert_eq!(offer["button"], false, "{offer}");
    assert_eq!(update(Method::POST).await.0, StatusCode::CONFLICT);
    std::fs::write(updates.join("alive"), "").unwrap();
    assert!(!updates.join("request").exists());
    assert_eq!(update(Method::POST).await.0, StatusCode::NO_CONTENT);
    assert_eq!(update(Method::GET).await.2["state"], "running");
    std::fs::remove_dir_all(&updates).unwrap();

    // Turned on, it sends what the settings show, once a day.
    assert_eq!(switch(true).await.0, StatusCode::NO_CONTENT);
    let (_, _, shown) = own
        .call(Method::GET, "/admin/telemetry", &token, "", Value::Null)
        .await;
    assert_eq!(shown["enabled"], true, "{shown}");
    telemetry::tend(&app).await;
    telemetry::tend(&app).await;
    let sent = reports().await;
    assert_eq!(sent, [shown["report"].clone()]);
    assert!(!sent[0].to_string().to_lowercase().contains("secret"));
    let runs = sent[0]["runs"].as_array().unwrap();
    assert!(runs.contains(&json!({
        "agent": "codex", "model": "gpt-5.2", "kind": "work",
        "runs": 2, "failed": 1, "tokens": 200, "minutes": 12,
    })));
    assert!(
        runs.iter()
            .any(|row| row["agent"] == "other" && row["model"] == "other")
    );

    // The admin of the site sees them; a report nobody could have sent is refused.
    let http = Client::new();
    let seen: Value = http
        .get(format!("{site}/api/v1/admin/servers"))
        .bearer_auth("any")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(seen["servers"][0]["runs"], 6);
    assert_eq!(seen["models"][0]["servers"], 1);
    let mut wrong = sent[0].clone();
    wrong["runs"][0]["model"] = json!("<script>");
    let answer = http
        .post(format!("{site}/api/v1/telemetry"))
        .json(&wrong)
        .send()
        .await
        .unwrap();
    assert_eq!(answer.status(), StatusCode::BAD_REQUEST);
}
