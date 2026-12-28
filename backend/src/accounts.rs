//! Sign-in by email and password ("Your own server" in `docs/api.md`): a cookie that lives for a month and short access
//! tokens. The first account is made by the installer, the rest come by an invite to a workspace. Only the hosted site
//! signs people in another way (`AUTH_BACKEND_URL`, `auth.rs`).

use crate::{
    App, E, J, R,
    auth::{Kind, Viewer, invite_token, sha256_hex},
    unique,
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, HeaderName, StatusCode, header::SET_COOKIE},
    response::{AppendHeaders, IntoResponse},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use ring::pbkdf2;
use serde::Deserialize;
use serde_json::json;
use sqlx::PgPool;
use std::{
    collections::HashMap,
    num::NonZeroU32,
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;
use uuid::Uuid;

const COOKIE: &str = "auth_refresh";
const SESSION: &str = "30 days";
const SESSION_SECONDS: u32 = 30 * 24 * 60 * 60;
const TOKEN: &str = "15 minutes";

const ITERATIONS: u32 = 600_000;
const PASSWORD: std::ops::RangeInclusive<usize> = 10..=200;

/// Wrong passwords for one address within the window; after them the address waits for its end.
const TRIES: u32 = 10;
const WINDOW: Duration = Duration::from_secs(15 * 60);
/// Addresses remembered at once.
const WATCHED: usize = 10_000;

const WRONG: E = E::Bad("The email or password is wrong.");
const EMAIL_ERROR: &str = "Enter an email.";
const PASSWORD_ERROR: &str = "The password must be 10 to 200 characters long.";
const TAKEN: &str = "An account with this email already exists. Sign in to it.";

/* ---------- Passwords ---------- */

fn derive(password: &str, salt: &[u8], iterations: NonZeroU32) -> [u8; 32] {
    let mut hash = [0; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        iterations,
        salt,
        password.as_bytes(),
        &mut hash,
    );
    hash
}

fn seal(password: &str) -> String {
    let salt: [u8; 16] = rand::random();
    let iterations = NonZeroU32::new(ITERATIONS).expect("not zero");
    let hash = derive(password, &salt, iterations);
    format!(
        "{ITERATIONS}${}${}",
        STANDARD.encode(salt),
        STANDARD.encode(hash)
    )
}

fn fits(password: &str, sealed: &str) -> bool {
    let mut parts = sealed.split('$');
    let (Some(iterations), Some(salt), Some(hash)) = (
        parts.next().and_then(|value| value.parse().ok()),
        parts.next().and_then(|value| STANDARD.decode(value).ok()),
        parts.next().and_then(|value| STANDARD.decode(value).ok()),
    ) else {
        return false;
    };
    pbkdf2::verify(
        pbkdf2::PBKDF2_HMAC_SHA256,
        iterations,
        &salt,
        password.as_bytes(),
        &hash,
    )
    .is_ok()
}

/// A hash takes a good part of a second of a core: two at a time leave the rest of a small server working.
static HASHING: Semaphore = Semaphore::const_new(2);

async fn hashing<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> R<T> {
    let _turn = HASHING.acquire().await.map_err(|_| E::Internal)?;
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|_| E::Internal)
}

fn password(value: String) -> R<String> {
    if PASSWORD.contains(&value.chars().count()) {
        Ok(value)
    } else {
        Err(E::Bad(PASSWORD_ERROR))
    }
}

/// `name@host` in lower case. The host may be a name of a local network.
fn address(value: &str) -> R<String> {
    let value = value.trim().to_lowercase();
    match value.split_once('@') {
        Some((name, host))
            if !name.is_empty()
                && !host.is_empty()
                && value.len() <= 254
                && !value.contains(char::is_whitespace) =>
        {
            Ok(value)
        }
        _ => Err(E::Bad(EMAIL_ERROR)),
    }
}

/// Wrong passwords by address.
#[derive(Default)]
pub struct Tries(Mutex<HashMap<String, (u32, Instant)>>);

impl Tries {
    /// Counts a try before the password is checked, so that many at once do not slip through.
    fn take(&self, email: &str) -> R<()> {
        let mut tries = self.0.lock().map_err(|_| E::Internal)?;
        let now = Instant::now();
        if tries.len() >= WATCHED {
            tries.retain(|_, (_, until)| *until > now);
        }
        if tries.len() >= WATCHED && !tries.contains_key(email) {
            return Err(E::TooMany);
        }
        let entry = tries.entry(email.to_owned()).or_insert((0, now + WINDOW));
        if entry.1 <= now {
            *entry = (0, now + WINDOW);
        }
        if entry.0 >= TRIES {
            return Err(E::TooMany);
        }
        entry.0 += 1;
        Ok(())
    }

    fn forget(&self, email: &str) {
        if let Ok(mut tries) = self.0.lock() {
            tries.remove(email);
        }
    }
}

/* ---------- Accounts ---------- */

async fn insert(
    pool: &PgPool,
    email: &str,
    sealed: &str,
    admin: bool,
) -> Result<Uuid, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO users (kind, account_id, gift_plan) VALUES ('human', $1, 'own') RETURNING id",
    )
    .bind(email)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO own_accounts (user_id, password, admin) VALUES ($1, $2, $3)")
        .bind(id)
        .bind(sealed)
        .bind(admin)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(id)
}

/// `domovoi-api account <email>`: makes the account, the first one runs the server, or gives an existing one a new
/// password and signs it out everywhere. Returns the password.
pub async fn issue(pool: &PgPool, email: &str) -> anyhow::Result<String> {
    let email = address(email).map_err(|error| anyhow::anyhow!(error.message()))?;
    let password = invite_token()[..20].to_owned();
    let sealed = seal(&password);
    let changed: Option<Uuid> = sqlx::query_scalar(
        "UPDATE own_accounts SET password = $2
         WHERE user_id = (SELECT id FROM users WHERE account_id = $1) RETURNING user_id",
    )
    .bind(&email)
    .bind(&sealed)
    .fetch_optional(pool)
    .await?;
    if let Some(id) = changed {
        sqlx::query("DELETE FROM own_sessions WHERE user_id = $1")
            .bind(id)
            .execute(pool)
            .await?;
    } else {
        let first: bool = sqlx::query_scalar("SELECT NOT EXISTS (SELECT 1 FROM own_accounts)")
            .fetch_one(pool)
            .await?;
        insert(pool, &email, &sealed, first).await?;
    }
    Ok(password)
}

/// The person of an access token.
pub async fn viewer(app: &App, token: &str) -> R<Viewer> {
    let row: Option<(Uuid, String, bool)> = sqlx::query_as(
        "SELECT u.id, u.name, a.admin FROM own_tokens t
         JOIN own_sessions s ON s.id = t.session_id
         JOIN own_accounts a ON a.user_id = s.user_id
         JOIN users u ON u.id = a.user_id
         WHERE t.token_hash = $1 AND t.expires_at > now() AND s.expires_at > now()",
    )
    .bind(sha256_hex(token))
    .fetch_optional(&app.pool)
    .await?;
    let (id, name, admin) = row.ok_or(E::Unauth)?;
    Ok(Viewer {
        id,
        name,
        kind: Kind::Human,
        computer: None,
        projects: None,
        admin,
    })
}

/* ---------- Sessions ---------- */

fn cookie(value: &str, seconds: u32) -> AppendHeaders<[(HeaderName, String); 1]> {
    // The site sets the path and Secure for its own address.
    AppendHeaders([(
        SET_COOKIE,
        format!("{COOKIE}={value}; Path=/api/v1/auth; HttpOnly; SameSite=Lax; Max-Age={seconds}"),
    )])
}

fn cookie_hash(headers: &HeaderMap) -> R<String> {
    headers
        .get("cookie")
        .and_then(|value| value.to_str().ok())
        .into_iter()
        .flat_map(|value| value.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(COOKIE)?.strip_prefix('='))
        .map(sha256_hex)
        .ok_or(E::Unauth)
}

async fn token(app: &App, session: Uuid) -> R<String> {
    let token = invite_token();
    sqlx::query(&format!(
        "INSERT INTO own_tokens (token_hash, session_id, expires_at) VALUES ($1, $2, now() + interval '{TOKEN}')"
    ))
    .bind(sha256_hex(&token))
    .bind(session)
    .execute(&app.pool)
    .await?;
    Ok(token)
}

async fn open(app: &App, user: Uuid) -> R<impl IntoResponse + use<>> {
    sqlx::query("DELETE FROM own_sessions WHERE expires_at < now()")
        .execute(&app.pool)
        .await?;
    let secret = invite_token();
    let session: Uuid = sqlx::query_scalar(&format!(
        "INSERT INTO own_sessions (user_id, cookie_hash, expires_at)
         VALUES ($1, $2, now() + interval '{SESSION}') RETURNING id"
    ))
    .bind(user)
    .bind(sha256_hex(&secret))
    .fetch_one(&app.pool)
    .await?;
    let access = token(app, session).await?;
    Ok((
        cookie(&secret, SESSION_SECONDS),
        Json(json!({"accessToken": access})),
    ))
}

#[derive(Deserialize)]
pub struct Login {
    email: String,
    password: String,
}

/// The account, if the password fits it. An unknown address takes as long as a wrong password.
async fn check(app: &App, email: &str, password: String) -> R<Uuid> {
    app.tries.take(email)?;
    let row: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT a.user_id, a.password FROM own_accounts a JOIN users u ON u.id = a.user_id
         WHERE u.account_id = $1",
    )
    .bind(email)
    .fetch_optional(&app.pool)
    .await?;
    let (id, sealed) = row.map_or((None, None), |(id, sealed)| (Some(id), Some(sealed)));
    let right = hashing(move || match sealed {
        Some(sealed) => fits(&password, &sealed),
        None => {
            seal(&password);
            false
        }
    })
    .await?;
    let id = id.filter(|_| right).ok_or(WRONG)?;
    app.tries.forget(email);
    Ok(id)
}

pub async fn login(State(app): State<App>, J(input): J<Login>) -> R<impl IntoResponse> {
    let email = address(&input.email)?;
    let id = check(&app, &email, input.password).await?;
    open(&app, id).await
}

#[derive(Deserialize)]
pub struct Registration {
    email: String,
    password: String,
    /// The token of an invite to a workspace: a server is not open to strangers.
    invite: String,
}

pub async fn register(State(app): State<App>, J(input): J<Registration>) -> R<impl IntoResponse> {
    crate::workspaces::invited(&app, &input.invite).await?;
    let email = address(&input.email)?;
    let password = password(input.password)?;
    let sealed = hashing(move || seal(&password)).await?;
    let id = insert(&app.pool, &email, &sealed, false)
        .await
        .map_err(|error| unique(error, TAKEN))?;
    open(&app, id).await
}

/// The cookie stays the same, so tabs that ask at once do not sign each other out.
pub async fn refresh(State(app): State<App>, headers: HeaderMap) -> R<impl IntoResponse> {
    let session: Uuid = sqlx::query_scalar(
        "SELECT id FROM own_sessions WHERE cookie_hash = $1 AND expires_at > now()",
    )
    .bind(cookie_hash(&headers)?)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::Unauth)?;
    sqlx::query("DELETE FROM own_tokens WHERE session_id = $1 AND expires_at < now()")
        .bind(session)
        .execute(&app.pool)
        .await?;
    let access = token(&app, session).await?;
    Ok(Json(json!({"accessToken": access})))
}

pub async fn logout(State(app): State<App>, headers: HeaderMap) -> R<impl IntoResponse> {
    if let Ok(hash) = cookie_hash(&headers) {
        sqlx::query("DELETE FROM own_sessions WHERE cookie_hash = $1")
            .bind(hash)
            .execute(&app.pool)
            .await?;
    }
    Ok((StatusCode::NO_CONTENT, cookie("", 0)))
}

#[derive(Deserialize)]
pub struct NewPassword {
    current: String,
    password: String,
}

/// Signs the person out in the other browsers.
pub async fn password_put(
    viewer: Viewer,
    State(app): State<App>,
    headers: HeaderMap,
    J(input): J<NewPassword>,
) -> R<StatusCode> {
    viewer.human()?;
    let new = password(input.password)?;
    let email: String = sqlx::query_scalar("SELECT account_id FROM users WHERE id = $1")
        .bind(viewer.id)
        .fetch_one(&app.pool)
        .await?;
    check(&app, &email, input.current)
        .await
        .map_err(|error| match error {
            E::Bad(_) => E::Bad("The current password is wrong."),
            other => other,
        })?;
    let sealed = hashing(move || seal(&new)).await?;
    let mut tx = app.pool.begin().await?;
    sqlx::query("UPDATE own_accounts SET password = $2 WHERE user_id = $1")
        .bind(viewer.id)
        .bind(sealed)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "DELETE FROM own_sessions WHERE user_id = $1
         AND id <> (SELECT session_id FROM own_tokens WHERE token_hash = $2)",
    )
    .bind(viewer.id)
    .bind(sha256_hex(crate::auth::bearer(&headers)?))
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_same_password_fits() {
        let sealed = seal("correct horse");
        assert!(fits("correct horse", &sealed));
        assert!(!fits("correct horsf", &sealed));
        assert_ne!(sealed, seal("correct horse"));
        for broken in ["", "1$x", "0$AAAA$AAAA", "a$b$c"] {
            assert!(!fits("correct horse", broken), "{broken}");
        }
    }

    #[test]
    fn an_address_is_compared_in_lower_case() {
        assert_eq!(
            address(" Me@Home.LAN ").ok().as_deref(),
            Some("me@home.lan")
        );
        for bad in ["", "me", "@home", "me@", "m e@home"] {
            assert!(address(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn an_address_runs_out_of_tries_alone() {
        let tries = Tries::default();
        for _ in 0..TRIES {
            assert!(tries.take("a@b").is_ok());
        }
        assert!(matches!(tries.take("a@b"), Err(E::TooMany)));
        assert!(tries.take("c@d").is_ok());
        tries.forget("a@b");
        assert!(tries.take("a@b").is_ok());
    }
}
