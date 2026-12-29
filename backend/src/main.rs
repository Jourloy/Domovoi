use domovoi::{
    App, Cfg, build_router,
    events::{Signal, relay, watch_releases},
    migrate,
    secrets::Secrets,
    stats::collect_due,
    storage::sweep,
};
use std::{env, sync::Arc, time::Duration};

fn optional(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();
    // People sign in with an email and a password; only the hosted site has a sign-in service of its own.
    let auth_url = optional("AUTH_BACKEND_URL");
    let self_hosted = auth_url.is_none();
    if env::args().nth(1).as_deref() == Some("account") {
        anyhow::ensure!(
            self_hosted,
            "accounts are here only without AUTH_BACKEND_URL"
        );
        let email = env::args()
            .nth(2)
            .ok_or_else(|| anyhow::anyhow!("usage: domovoi-api account <email>"))?;
        let pool = sqlx::PgPool::connect(&env::var("DATABASE_DSN")?).await?;
        migrate(&pool).await?;
        println!("{}", domovoi::accounts::issue(&pool, &email).await?);
        return Ok(());
    }
    let cfg = Cfg {
        self_hosted,
        auth_url: auth_url.unwrap_or_default(),
        auth_token: if self_hosted {
            String::new()
        } else {
            env::var("AUTH_SERVICE_TOKEN")?
        },
        project_code: optional("AUTH_PROJECT_CODE").unwrap_or_else(|| "domovoi".into()),
    };
    if !self_hosted
        && env::var("APP_ENV").as_deref() == Ok("production")
        && cfg.auth_token.len() < 16
    {
        anyhow::bail!("production requires a real AUTH_SERVICE_TOKEN (16 characters or more)");
    }
    let mut storage = None;
    if let Some(endpoint) = optional("MINIO_ENDPOINT") {
        let s3 = domovoi::storage::client(
            &endpoint,
            &env::var("MINIO_ACCESS_KEY")?,
            &env::var("MINIO_SECRET_KEY")?,
        );
        storage = Some(s3.clone());
        // Only files of issues and videos need the storage: the tracker works without it.
        if self_hosted {
            let site = env::var("SITE_URL")?;
            tokio::spawn(async move {
                // The storage starts at the same time, and its address opens once there is a certificate.
                for wait in [2, 5, 15, 60, 300] {
                    match domovoi::storage::prepare(&s3, site.trim_end_matches('/')).await {
                        Ok(()) => return,
                        Err(error) => {
                            tracing::warn!(error = ?error, "the S3 bucket is not ready yet")
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(wait)).await;
                }
                tracing::error!("could not set up the S3 bucket: uploads from a browser may fail");
            });
        } else {
            tokio::spawn(async move {
                if let Err(error) = domovoi::storage::ensure_bucket(&s3).await {
                    tracing::error!(error = ?error, "could not check or create the S3 bucket");
                }
            });
        }
    }
    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(10)
        // PostgreSQL would compile the long queries of lists anew at every request, which takes far longer than running them.
        .after_connect(|connection, _| {
            Box::pin(async move {
                sqlx::query("SET jit = off").execute(connection).await?;
                Ok(())
            })
        })
        .connect(&env::var("DATABASE_DSN")?)
        .await?;
    migrate(&pool).await?;
    let mut app = App::new(pool, cfg)?;
    app.s3 = storage;
    app.site = optional("SITE_URL").map(|site| site.trim_end_matches('/').into());
    app.trusted = optional("TRUSTED_HOSTS")
        .unwrap_or_default()
        .split(',')
        .map(|host| host.trim().to_lowercase())
        .filter(|host| !host.is_empty())
        .collect();
    app.services.tripo.redirect = optional("TRIPO_REDIRECT_URI");
    app.services.meshy.redirect = optional("MESHY_REDIRECT_URI");
    app.secrets = optional("SECRETS_KEY")
        .map(|key| Secrets::new(&key).map(Arc::new))
        .transpose()?;
    if let Some(client) = optional("YOUTUBE_CLIENT_ID") {
        app.youtube = Some(Arc::new(domovoi::youtube::Config::new(
            client,
            env::var("YOUTUBE_CLIENT_SECRET")?,
            env::var("YOUTUBE_REDIRECT_URI")?,
        )));
        let youtube = app.clone();
        tokio::spawn(async move {
            let mut ticks = tokio::time::interval(Duration::from_secs(60));
            loop {
                ticks.tick().await;
                domovoi::youtube::collect_due(&youtube).await;
            }
        });
    }
    if let Some(token) = optional("TELEGRAM_BOT_TOKEN") {
        let site = env::var("SITE_URL")?;
        app.telegram = Some(Arc::new(domovoi::telegram::Bot::new(token, &site)));
        tokio::spawn(domovoi::telegram::listen(app.clone()));
        tokio::spawn(domovoi::telegram::watch(app.clone()));
    }
    // Like the sign-in service, the payment service belongs to the hosted site only.
    if let Some(api) = optional("PAYMENTS_API_URL").filter(|_| !self_hosted) {
        app.payments = Some(Arc::new(domovoi::billing::Payments {
            api: api.trim_end_matches('/').into(),
            key: env::var("PAYMENTS_API_KEY")?,
            site: env::var("SITE_URL")?.trim_end_matches('/').into(),
        }));
        let billing = app.clone();
        tokio::spawn(async move {
            let mut ticks = tokio::time::interval(Duration::from_secs(60));
            loop {
                ticks.tick().await;
                domovoi::billing::tend(&billing).await;
            }
        });
    }
    if self_hosted {
        let version = optional("DOMOVOI_VERSION").unwrap_or_else(|| "dev".into());
        app.updates = Some(Arc::new(domovoi::updates::Updates::new(
            version.clone(),
            optional("DOMOVOI_SOURCE").unwrap_or_else(|| domovoi::updates::SOURCE.into()),
            "/updates".into(),
            format!(
                "{}/update.sh",
                optional("HOST_DIR").unwrap_or_else(|| "~/domovoi".into())
            ),
        )));
        app.telemetry = Some(Arc::new(domovoi::telemetry::Telemetry {
            collector: optional("TELEMETRY_URL")
                .unwrap_or_else(|| domovoi::telemetry::COLLECTOR.into()),
            on: optional("TELEMETRY").as_deref() != Some("off"),
            version,
        }));
        let reporter = app.clone();
        tokio::spawn(async move {
            let mut hours = tokio::time::interval(Duration::from_secs(60 * 60));
            loop {
                hours.tick().await;
                domovoi::telemetry::tend(&reporter).await;
            }
        });
    }
    tokio::spawn(relay(app.clone()));
    // The app of a server of one's own follows that server, not the latest release.
    if !self_hosted {
        tokio::spawn(watch_releases(app.clone()));
    }
    // What goes to the archive and what is deleted from it, then the files left without their rows.
    let sweeper = app.clone();
    tokio::spawn(async move {
        let mut hours = tokio::time::interval(Duration::from_secs(60 * 60));
        loop {
            hours.tick().await;
            if let Err(error) = domovoi::archive::run(&sweeper).await {
                tracing::error!(%error, "tending the archive");
            }
            sweep(sweeper.clone()).await;
        }
    });
    let collector = app.clone();
    tokio::spawn(async move {
        let mut ticks = tokio::time::interval(Duration::from_secs(5 * 60));
        loop {
            ticks.tick().await;
            collect_due(&collector).await;
        }
    });
    tokio::spawn(domovoi::blogs::watch(app.clone()));
    let recurring = app.clone();
    tokio::spawn(async move {
        let mut ticks = tokio::time::interval(Duration::from_secs(60));
        loop {
            ticks.tick().await;
            domovoi::recurrences::create_due(&recurring).await;
            domovoi::deals::remind(&recurring).await;
        }
    });
    let signals = app.signals.clone();
    let bind = optional("BIND").unwrap_or_else(|| "0.0.0.0:8099".into());
    let listener = tokio::net::TcpListener::bind(&bind).await?;
    tracing::info!(%bind, "listening");
    axum::serve(listener, build_router(app))
        .with_graceful_shutdown(async move {
            let ctrl_c = tokio::signal::ctrl_c();
            #[cfg(unix)]
            let terminate = async {
                let mut signal =
                    tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                        .expect("SIGTERM handler");
                signal.recv().await;
            };
            #[cfg(not(unix))]
            let terminate = std::future::pending::<()>();
            tokio::select! { _ = ctrl_c => {}, _ = terminate => {} }
            signals.send(Signal::Stop).ok();
        })
        .await?;
    Ok(())
}
