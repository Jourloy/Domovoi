//! Blogs of projects ("Blog" in `docs/api.md`). The blog has an address that takes signed messages and keeps the articles
//! in a database of its own; the API sends it a text in one language at a time, tries again what has failed and looks at
//! the pages that come out. What the messages are is in `blog.md`: it goes to the agent that connects the blog.

use crate::{
    App, E, J, P, R, articles,
    auth::{Viewer, Ws, access},
    automation::announce,
    issues::{self, Changes},
    outside, text,
    videos::touch,
};
use axum::{Json, extract::State, http::StatusCode};
use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::{DateTime, Utc};
use reqwest::Url;
use ring::hmac;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgPool};
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

const MESSAGES: &str = include_str!("blog.md");
const NEW_BLOG: &str = include_str!("blog-new.md");
const OWN_BLOG: &str = include_str!("blog-own.md");
const MISSING: &str = "The project has no blog yet. Connect it first.";
const PREFIX: &str = "whsec_";
/// In how many minutes a failed text is sent again; after the last one a person decides.
const RETRIES: [i32; 5] = [1, 5, 30, 120, 720];
/// The blog copies pictures before it answers.
const PATIENCE: Duration = Duration::from_secs(90);

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Blog {
    address: Option<String>,
    languages: Vec<String>,
    /// `None` — not checked since the address or the key has changed.
    works: Option<bool>,
    error: String,
    checked_at: Option<DateTime<Utc>>,
    /// The issue an agent connects it by.
    issue: Option<String>,
}

async fn blog(pool: &PgPool, project: Uuid) -> R<Option<Blog>> {
    Ok(sqlx::query_as(
        "SELECT b.address, b.languages, b.works, b.error, b.checked_at,
                (SELECT t.key || '-' || i.number FROM issues i JOIN workspaces t ON t.id = i.workspace_id
                 WHERE i.id = b.issue_id) AS issue
         FROM blogs b WHERE b.project_id = $1",
    )
    .bind(project)
    .fetch_optional(pool)
    .await?)
}

async fn owned(app: &App, viewer: &Viewer, slug: &str, project: Uuid) -> R<Ws> {
    let ws = access(app, viewer, slug).await?;
    ws.owner()?;
    crate::knowledge::project_of(app, viewer, slug, project).await
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    crate::knowledge::project_of(&app, &viewer, &slug, project).await?;
    Ok(Json(json!({"blog": blog(&app.pool, project).await?})))
}

#[derive(Deserialize)]
pub struct ConnectInput {
    /// `new` — the project has no blog and an agent makes one, `own` — an agent teaches the one there is. Without it only
    /// the key is new.
    kind: Option<String>,
}

/// Makes a key and, the first time, an issue for the developer of the team. The key is shown once and only to the owner:
/// they put it into the settings of the blog themselves.
pub async fn connect(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<ConnectInput>,
) -> R<Json<Value>> {
    let ws = owned(&app, &viewer, &slug, project).await?;
    let secrets = app.secrets.as_ref().ok_or(E::Conflict(
        "The server has no encryption key, so a blog cannot be connected.",
    ))?;
    let secret = format!("{PREFIX}{}", STANDARD.encode(rand::random::<[u8; 32]>()));
    let mut tx = app.pool.begin().await?;
    let issue = match input.kind.as_deref() {
        None => None,
        Some(kind) => {
            let (title, how) = match kind {
                "new" => ("Make a blog and connect it to Domovoi", NEW_BLOG),
                "own" => ("Connect the blog to Domovoi", OWN_BLOG),
                _ => return Err(E::Bad("Choose what kind of blog it is.")),
            };
            let developer: Option<Uuid> = sqlx::query_scalar(
                "SELECT COALESCE(base_id, id) FROM skilled_role($1, $2, 'developer')",
            )
            .bind(ws.id)
            .bind(project)
            .fetch_optional(&mut *tx)
            .await?;
            // Not from where the lead takes issues to write them up: this one is written, and a person hands it on.
            let todo: Option<Uuid> = sqlx::query_scalar(
                "SELECT id FROM statuses WHERE workspace_id = $1 AND type = 'unstarted' AND agent_id IS NULL
                 ORDER BY position LIMIT 1",
            )
            .bind(ws.id)
            .fetch_optional(&mut *tx)
            .await?;
            let changes = Changes {
                status_id: todo,
                title: Some(title.into()),
                description: Some(format!("{}\n\n{}", how.trim(), MESSAGES.trim())),
                project_id: Some(Some(project)),
                role: developer.map(|id| Some(id.to_string())),
                ..Changes::default()
            };
            Some(issues::insert_issue(&mut tx, ws.id, viewer.id, changes).await?)
        }
    };
    sqlx::query(
        "INSERT INTO blogs (project_id, secret, issue_id) VALUES ($1, $2, $3)
         ON CONFLICT (project_id) DO UPDATE SET secret = EXCLUDED.secret, works = NULL, error = '',
             issue_id = COALESCE(EXCLUDED.issue_id, blogs.issue_id)",
    )
    .bind(project)
    .bind(secrets.seal(project, &secret))
    .bind(issue)
    .execute(&mut *tx)
    .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(Json(
        json!({"blog": blog(&app.pool, project).await?, "secret": secret}),
    ))
}

#[derive(Deserialize)]
pub struct AddressInput {
    address: String,
}

/// Where the blog takes messages. It is asked at once whether it does.
pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<AddressInput>,
) -> R<Json<Value>> {
    let ws = owned(&app, &viewer, &slug, project).await?;
    let address = text(&input.address, 500, outside::NOT_PUBLIC)?;
    outside::client(&address, PATIENCE, &app.trusted)
        .await
        .map_err(E::Bad)?;
    let saved = sqlx::query("UPDATE blogs SET address = $2 WHERE project_id = $1")
        .bind(project)
        .bind(&address)
        .execute(&app.pool)
        .await?;
    if saved.rows_affected() == 0 {
        return Err(E::Conflict(MISSING));
    }
    let (works, error, languages) = match send(
        &app,
        project,
        &Uuid::new_v4().to_string(),
        &json!({"type": "check"}),
    )
    .await
    {
        Ok(answer) => {
            let languages: Vec<String> = answer["languages"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|l| l.as_str())
                .filter(|l| l.len() == 2)
                .map(str::to_ascii_lowercase)
                .collect();
            (true, "", languages)
        }
        Err(fail) => (false, fail.error, vec![]),
    };
    let mut tx = app.pool.begin().await?;
    sqlx::query(
        "UPDATE blogs SET works = $2, error = $3, languages = $4, checked_at = now() WHERE project_id = $1",
    )
    .bind(project)
    .bind(works)
    .bind(error)
    .bind(&languages)
    .execute(&mut *tx)
    .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    app.publishing.notify_one();
    Ok(Json(json!({"blog": blog(&app.pool, project).await?})))
}

/// The articles stay in the blog: Domovoi only stops writing to it.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = owned(&app, &viewer, &slug, project).await?;
    let mut tx = app.pool.begin().await?;
    sqlx::query("DELETE FROM blogs WHERE project_id = $1")
        .bind(project)
        .execute(&mut *tx)
        .await?;
    announce(&mut tx, ws.id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------- Messages ---------- */

struct Fail {
    /// Shown on the site as is.
    error: &'static str,
    /// What the blog has answered.
    details: String,
    /// Sending the same again would not help.
    lasting: bool,
}

impl Fail {
    fn lasting(error: &'static str) -> Self {
        Fail {
            error,
            details: String::new(),
            lasting: true,
        }
    }

    fn passing(error: &'static str) -> Self {
        Fail {
            lasting: false,
            ..Fail::lasting(error)
        }
    }
}

/// The signature of Standard Webhooks: of the id, the time and the body, so that nobody repeats or changes a message.
fn sign(secret: &str, id: &str, time: i64, body: &str) -> Option<String> {
    let key = STANDARD.decode(secret.strip_prefix(PREFIX)?).ok()?;
    let key = hmac::Key::new(hmac::HMAC_SHA256, &key);
    let tag = hmac::sign(&key, format!("{id}.{time}.{body}").as_bytes());
    Some(format!("v1,{}", STANDARD.encode(tag)))
}

async fn send(app: &App, project: Uuid, id: &str, message: &Value) -> Result<Value, Fail> {
    let row: Option<(Option<String>, Vec<u8>)> =
        sqlx::query_as("SELECT address, secret FROM blogs WHERE project_id = $1")
            .bind(project)
            .fetch_optional(&app.pool)
            .await
            .map_err(|_| Fail::passing(outside::SILENT))?;
    let (Some(address), sealed) = row.ok_or(Fail::lasting(MISSING))? else {
        return Err(Fail::lasting(MISSING));
    };
    let secret = app
        .secrets
        .as_ref()
        .and_then(|secrets| secrets.open(project, &sealed))
        .ok_or(Fail::lasting(
            "The key of the blog cannot be read. Make a new one.",
        ))?;
    let (client, url) = outside::client(&address, PATIENCE, &app.trusted)
        .await
        .map_err(|error| Fail {
            lasting: error != outside::SILENT,
            ..Fail::passing(error)
        })?;
    let body = message.to_string();
    let time = Utc::now().timestamp();
    let signature = sign(&secret, id, time, &body).ok_or(Fail::lasting(
        "The key of the blog cannot be read. Make a new one.",
    ))?;
    let response = client
        .post(url)
        .header("content-type", "application/json")
        .header("webhook-id", id)
        .header("webhook-timestamp", time)
        .header("webhook-signature", signature)
        .body(body)
        .send()
        .await
        .map_err(|_| Fail::passing(outside::SILENT))?;
    let status = response.status();
    let answer = outside::body(response, 1024 * 1024)
        .await
        .unwrap_or_default();
    let read: Value = serde_json::from_str(&answer).unwrap_or(Value::Null);
    if status.is_success() && read.is_object() {
        return Ok(read);
    }
    let said = read["message"].as_str().unwrap_or_default();
    let said: String = said.chars().filter(|c| !c.is_control()).take(300).collect();
    Err(Fail {
        error: match status {
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
                "The blog does not accept the key. Check the one in its settings."
            }
            StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED => {
                "There is nothing at this address that takes articles."
            }
            status if status.is_redirection() => {
                "The address leads to another one. Enter the one it leads to."
            }
            status if status.is_success() => "The answer of the blog makes no sense.",
            _ => "The blog has answered with an error.",
        },
        details: format!("{} {said}", status.as_u16()).trim().to_owned(),
        lasting: status.is_client_error()
            && ![StatusCode::REQUEST_TIMEOUT, StatusCode::TOO_MANY_REQUESTS].contains(&status),
    })
}

/* ---------- Publishing ---------- */

/// Sends what is due and looks at the pages, for as long as the server runs.
pub async fn watch(app: App) {
    let mut ticks = tokio::time::interval(Duration::from_secs(30));
    ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! { _ = ticks.tick() => {}, _ = app.publishing.notified() => {} }
        if let Err(error) = tend(&app).await {
            tracing::error!(?error, "publishing articles");
        }
    }
}

#[derive(FromRow)]
struct Due {
    issue_id: Uuid,
    workspace_id: Uuid,
    project_id: Uuid,
    language: String,
    version_id: Uuid,
    /// What the blog says it has; empty when it has not said.
    languages: Vec<String>,
}

/// One round of `watch`. A language that fails does not hold the others.
pub async fn tend(app: &App) -> R<()> {
    let due: Vec<Due> = sqlx::query_as(&format!(
        "SELECT a.issue_id, i.workspace_id, i.project_id, w.language, w.id AS version_id, b.languages
         FROM articles a JOIN issues i ON i.id = a.issue_id JOIN projects p ON p.id = i.project_id
         JOIN blogs b ON b.project_id = i.project_id AND b.address IS NOT NULL
         CROSS JOIN LATERAL ({}) w
         LEFT JOIN article_publications x ON x.issue_id = a.issue_id AND x.language = w.language
         WHERE a.stage IN ('localization', 'publication') AND a.publish_at <= now()
           AND i.archived_at IS NULL AND p.archived_at IS NULL
           AND (COALESCE(x.attempts, 0) = 0 OR x.retry_at <= now()) AND x.removing IS NOT TRUE
         ORDER BY a.publish_at, w.language <> a.language, w.language LIMIT 50",
        articles::wanted("a.issue_id")
    ))
    .fetch_all(&app.pool)
    .await?;
    for text in due {
        publish(app, &text).await?;
    }
    // A language nobody wants any more, or an article a person has taken away.
    let gone: Vec<(Uuid, Uuid, String, Uuid)> = sqlx::query_as(
        "SELECT x.issue_id, i.project_id, x.language, x.message FROM article_publications x JOIN issues i ON i.id = x.issue_id
         JOIN blogs b ON b.project_id = i.project_id AND b.address IS NOT NULL
         WHERE x.removing AND (x.attempts = 0 OR x.retry_at <= now()) LIMIT 50",
    )
    .fetch_all(&app.pool)
    .await?;
    for (issue, project, language, event) in gone {
        let message =
            json!({"type": "article.remove", "article": {"id": issue, "language": language}});
        match send(app, project, &event.to_string(), &message).await {
            Ok(_) => {
                sqlx::query(
                    "UPDATE article_publications SET removing = false, version_id = NULL, url = '', sent_at = NULL,
                            first_sent_at = NULL, attempts = 0, retry_at = NULL, error = '', details = '', live = NULL,
                            message = gen_random_uuid()
                     WHERE issue_id = $1 AND language = $2 AND removing",
                )
                .bind(issue)
                .bind(&language)
                .execute(&app.pool)
                .await?;
                touch(&mut *app.pool.acquire().await?, issue).await?;
            }
            Err(fail) => failed(app, issue, &language, fail).await?,
        }
    }
    let pages: Vec<(Uuid, String, String)> = sqlx::query_as(
        "SELECT issue_id, language, url FROM article_publications
         WHERE version_id IS NOT NULL AND live IS NULL AND NOT removing AND sent_at < now() - interval '20 seconds'
         ORDER BY sent_at LIMIT 20",
    )
    .fetch_all(&app.pool)
    .await?;
    for (issue, language, url) in pages {
        look(app, issue, &language, &url).await?;
    }
    Ok(())
}

async fn failed(app: &App, issue: Uuid, language: &str, fail: Fail) -> R<()> {
    let mut tx = app.pool.begin().await?;
    sqlx::query(
        "INSERT INTO article_publications AS x (issue_id, language, attempts, retry_at, error, details)
         VALUES ($1, $2, 1, CASE WHEN $3 THEN NULL ELSE now() + make_interval(mins => ($4::int[])[1]) END, $5, $6)
         ON CONFLICT (issue_id, language) DO UPDATE SET attempts = x.attempts + 1, error = $5, details = $6,
             retry_at = CASE WHEN $3 THEN NULL ELSE now() + make_interval(mins => ($4::int[])[x.attempts + 1]) END",
    )
    .bind(issue)
    .bind(language)
    .bind(fail.lasting)
    .bind(&RETRIES[..])
    .bind(fail.error)
    .bind(&fail.details)
    .execute(&mut *tx)
    .await?;
    touch(&mut tx, issue).await?;
    tx.commit().await?;
    Ok(())
}

async fn publish(app: &App, due: &Due) -> R<()> {
    let id = due.issue_id;
    if !due.languages.is_empty() && !due.languages.contains(&due.language) {
        return failed(
            app,
            id,
            &due.language,
            Fail::lasting("The blog does not have this language."),
        )
        .await;
    }
    let message = message(app, due).await?;
    let event: Uuid = sqlx::query_scalar(
        "INSERT INTO article_publications (issue_id, language) VALUES ($1, $2)
         ON CONFLICT (issue_id, language) DO UPDATE SET language = EXCLUDED.language RETURNING message",
    )
    .bind(id)
    .bind(&due.language)
    .fetch_one(&app.pool)
    .await?;
    // Until it gets through, the same text goes with the same id.
    let event = format!("{event}-{}", due.version_id);
    let answer = match send(app, due.project_id, &event, &message).await {
        Ok(answer) => answer,
        Err(fail) => return failed(app, id, &due.language, fail).await,
    };
    let url = answer["url"].as_str().and_then(|url| Url::parse(url).ok());
    let Some(url) = url.filter(|url| ["http", "https"].contains(&url.scheme())) else {
        let fail = Fail::lasting("The blog has not said the address of the article.");
        return failed(app, id, &due.language, fail).await;
    };
    let mut tx = app.pool.begin().await?;
    let wanted: Option<DateTime<Utc>> =
        sqlx::query_scalar("SELECT publish_at FROM articles WHERE issue_id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .flatten();
    sqlx::query(
        "INSERT INTO article_publications AS x (issue_id, language, version_id, url, first_sent_at, sent_at, removing)
         VALUES ($1, $2, $3, $4, now(), now(), $5)
         ON CONFLICT (issue_id, language) DO UPDATE SET version_id = $3, url = $4, sent_at = now(), removing = $5,
             first_sent_at = COALESCE(x.first_sent_at, now()), attempts = 0, retry_at = NULL, error = '', details = '',
             message = gen_random_uuid()",
    )
    .bind(id)
    .bind(&due.language)
    .bind(due.version_id)
    .bind(url.as_str())
    // A person has taken it away while it was on its way.
    .bind(wanted.is_none())
    .execute(&mut *tx)
    .await?;
    // Pages in other languages have a new neighbour now.
    sqlx::query("UPDATE article_publications SET live = NULL WHERE issue_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    touch(&mut tx, id).await?;
    articles::sent(&mut tx, id).await?;
    announce(&mut tx, due.workspace_id).await?;
    tx.commit().await?;
    Ok(())
}

async fn message(app: &App, due: &Due) -> R<Value> {
    let conn = &mut *app.pool.acquire().await?;
    let id = due.issue_id;
    let (minutes, language, shows, cover, cover_alt, first): (i32, String, bool, Option<Uuid>, String, Option<DateTime<Utc>>) =
        sqlx::query_as(
            "SELECT a.minutes, a.language, a.show_sources, a.cover_id, a.cover_alt,
                    (SELECT min(first_sent_at) FROM article_publications x WHERE x.issue_id = a.issue_id)
             FROM articles a WHERE a.issue_id = $1",
        )
        .bind(id)
        .fetch_one(&mut *conn)
        .await?;
    let text = articles::versions_of(conn, id)
        .await?
        .into_iter()
        .find(|version| version.id == due.version_id)
        .ok_or(E::NotFound("Article not found."))?;
    let facts = articles::facts_of(conn, id).await?;
    let sources = articles::sources_of(conn, id).await?;
    let credits = articles::credits_of(conn, id).await?;
    let (body, sources) = if shows {
        articles::cited(&text.body, &facts, &sources)
    } else {
        (articles::without_marks(&text.body), vec![])
    };
    let body = articles::credited(&body, &credits);
    let mut shown = articles::attachments_in(&body);
    shown.extend(cover.map(|id| id.to_string()));
    let files = articles::files(app, id, shown).await?;
    let file = |file: &crate::attachments::Attachment| json!({"id": file.id, "name": file.file_name, "contentType": file.content_type, "size": file.size, "url": file.download_url});
    let picture = files
        .iter()
        .find(|file| Some(file.id) == cover)
        .map(|picture| {
            let mut picture = file(picture);
            let alt = if text.cover_alt.is_empty() {
                &cover_alt
            } else {
                &text.cover_alt
            };
            picture["alt"] = json!(alt);
            picture["credit"] = json!(credits.iter().find(|c| Some(c.attachment_id) == cover));
            picture
        });
    let now = Utc::now();
    Ok(json!({"type": "article.publish", "article": {
        "id": id,
        "language": text.language,
        "originalLanguage": language,
        "slug": text.slug,
        "title": text.title,
        "description": text.description,
        "tags": text.tags,
        "minutes": minutes,
        "body": body,
        "cover": picture,
        "files": files.iter().filter(|f| Some(f.id) != cover || body.contains(&f.id.to_string())).map(file).collect::<Vec<_>>(),
        "sources": sources,
        "publishedAt": first.unwrap_or(now),
        "updatedAt": now,
    }}))
}

/* ---------- How the page has come out ---------- */

/// The attributes of the tags with a name, in the order they come. Enough for the head of a page.
fn tags(html: &str, name: &str) -> Vec<HashMap<String, String>> {
    // Only ASCII letters change, so the places stay the same.
    let lower = html.to_ascii_lowercase();
    let open = format!("<{name}");
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(next) = lower[at..].find(&open) {
        at += next + open.len();
        let rest = &html[at..];
        if !rest.starts_with(|c: char| c.is_whitespace() || c == '>' || c == '/') {
            continue;
        }
        let mut attributes = HashMap::new();
        let mut chars = rest.char_indices().peekable();
        while let Some(&(from, c)) = chars.peek() {
            if c == '>' {
                break;
            }
            if c.is_whitespace() || c == '/' {
                chars.next();
                continue;
            }
            while chars
                .peek()
                .is_some_and(|(_, c)| !c.is_whitespace() && !"=>/".contains(*c))
            {
                chars.next();
            }
            let end = chars.peek().map_or(rest.len(), |(at, _)| *at);
            let key = rest[from..end].to_ascii_lowercase();
            let mut value = String::new();
            if chars.next_if(|(_, c)| *c == '=').is_some() {
                let quote = chars
                    .next_if(|(_, c)| *c == '"' || *c == '\'')
                    .map(|(_, c)| c);
                while let Some((_, c)) = chars.next_if(|(_, c)| match quote {
                    Some(quote) => *c != quote,
                    None => !c.is_whitespace() && *c != '>',
                }) {
                    value.push(c);
                }
                if quote.is_some() {
                    chars.next();
                }
            } else if end == from {
                chars.next();
            }
            attributes
                .entry(key)
                .or_insert_with(|| value.replace("&amp;", "&"));
        }
        found.push(attributes);
    }
    found
}

/// What search engines look for on the page `url`; `others` are the pages in other languages.
fn seen(html: &str, url: &Url, others: &[(String, String)]) -> Vec<(&'static str, bool)> {
    let same = |href: Option<&String>, url: &str| {
        let clean = |url: &str| url.trim_end_matches('/').to_owned();
        href.is_some_and(|href| clean(href) == clean(url))
    };
    let links: Vec<_> = tags(html, "link")
        .into_iter()
        .map(|mut link| {
            let href = link.get("href").and_then(|href| url.join(href).ok());
            link.insert("href".into(), href.map_or(String::new(), Into::into));
            link
        })
        .collect();
    let rel = |link: &HashMap<String, String>, name: &str| {
        link.get("rel")
            .is_some_and(|rel| rel.split_whitespace().any(|r| r.eq_ignore_ascii_case(name)))
    };
    let metas = tags(html, "meta");
    let meta = |name: &str| {
        metas
            .iter()
            .filter(|meta| {
                meta.get("name")
                    .is_some_and(|n| n.eq_ignore_ascii_case(name))
            })
            .filter_map(|meta| meta.get("content"))
            .find(|content| !content.trim().is_empty())
    };
    let title = html
        .to_ascii_lowercase()
        .split_once("<title")
        .and_then(|(_, rest)| {
            Some(
                rest.split_once('>')?
                    .1
                    .split_once("</title")?
                    .0
                    .trim()
                    .len(),
            )
        })
        .is_some_and(|length| length > 0);
    let data = html.contains("application/ld+json")
        && [
            "\"Article\"",
            "\"BlogPosting\"",
            "\"NewsArticle\"",
            "\"TechArticle\"",
        ]
        .iter()
        .any(|kind| html.contains(kind));
    let mut list = vec![
        (
            "indexed",
            !meta("robots").is_some_and(|rule| rule.to_ascii_lowercase().contains("noindex")),
        ),
        ("title", title),
        ("description", meta("description").is_some()),
        (
            "canonical",
            links
                .iter()
                .any(|link| rel(link, "canonical") && same(link.get("href"), url.as_str())),
        ),
        ("data", data),
    ];
    if !others.is_empty() {
        let named = others.iter().all(|(language, other)| {
            links.iter().any(|link| {
                rel(link, "alternate")
                    && link
                        .get("hreflang")
                        .is_some_and(|l| l.to_ascii_lowercase().starts_with(language.as_str()))
                    && same(link.get("href"), other)
            })
        });
        list.push(("languages", named));
    }
    list
}

const PAGE: usize = 3 * 1024 * 1024;

/// The page at an address: `None` if it does not open; and whether its headers keep search engines away.
async fn read(app: &App, address: &str) -> Option<(String, bool)> {
    let (client, url) = outside::client(address, Duration::from_secs(20), &app.trusted)
        .await
        .ok()?;
    let response = client.get(url).send().await.ok()?;
    if response.status() != StatusCode::OK {
        return None;
    }
    let hidden = response
        .headers()
        .get("x-robots-tag")
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.contains("noindex"));
    Some((outside::body(response, PAGE).await?, hidden))
}

/// Whether the map of the site names the page; a map of maps is followed one step down.
async fn mapped(app: &App, url: &Url) -> bool {
    let Ok(root) = url.join("/sitemap.xml") else {
        return false;
    };
    let Some((map, _)) = read(app, root.as_str()).await else {
        return false;
    };
    let places = |map: &str| -> Vec<String> {
        map.split("<loc>")
            .skip(1)
            .filter_map(|rest| Some(rest.split_once("</loc>")?.0.trim().replace("&amp;", "&")))
            .collect()
    };
    let has = |list: &[String]| {
        list.iter()
            .any(|place| place.trim_end_matches('/') == url.as_str().trim_end_matches('/'))
    };
    let list = places(&map);
    if has(&list) {
        return true;
    }
    if map.contains("<sitemapindex") {
        for child in list.iter().take(20) {
            if let Some((map, _)) = read(app, child).await
                && has(&places(&map))
            {
                return true;
            }
        }
    }
    false
}

async fn look(app: &App, issue: Uuid, language: &str, address: &str) -> R<()> {
    let others: Vec<(String, String)> = sqlx::query_as(
        "SELECT language, url FROM article_publications
         WHERE issue_id = $1 AND language <> $2 AND version_id IS NOT NULL AND NOT removing",
    )
    .bind(issue)
    .bind(language)
    .fetch_all(&app.pool)
    .await?;
    let page = read(app, address).await;
    let mut list = vec![("opens", page.is_some())];
    if let (Some((html, hidden)), Ok(url)) = (&page, Url::parse(address)) {
        for (name, ok) in seen(html, &url, &others) {
            list.push((name, ok && !(name == "indexed" && *hidden)));
        }
        list.push(("sitemap", mapped(app, &url).await));
    }
    let list: Value = list
        .iter()
        .map(|(name, ok)| json!({"name": name, "ok": ok}))
        .collect();
    let mut tx = app.pool.begin().await?;
    sqlx::query(
        "UPDATE article_publications SET live = $4 WHERE issue_id = $1 AND language = $2 AND url = $3",
    )
    .bind(issue)
    .bind(language)
    .bind(address)
    .bind(list)
    .execute(&mut *tx)
    .await?;
    touch(&mut tx, issue).await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_is_signed_like_standard_webhooks() {
        // The example of the specification.
        let signature = sign(
            "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
            "msg_p5jXN8AQM9LWM0D4loKWxJek",
            1614265330,
            "{\"test\": 2432232314}",
        );
        assert_eq!(
            signature.as_deref(),
            Some("v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=")
        );
    }

    #[test]
    fn a_page_is_read_like_a_search_engine_does() {
        let url = Url::parse("https://a.b/en/x").unwrap();
        let others = [("ru".to_owned(), "https://a.b/ru/y".to_owned())];
        let html = r#"<html><head><TITLE>Т</TITLE><meta name=description content="D">
            <link href="/en/x/" rel="canonical"><link rel='alternate' hrefLang='ru' href='https://a.b/ru/y'/>
            <script type="application/ld+json">{"@type":"BlogPosting"}</script></head>"#;
        assert!(
            seen(html, &url, &others).iter().all(|(_, ok)| *ok),
            "{:?}",
            seen(html, &url, &others)
        );
        let bare = seen(
            "<title></title><meta name=\"robots\" content=\"NOINDEX\"><link",
            &url,
            &others,
        );
        assert!(bare.iter().all(|(_, ok)| !ok), "{bare:?}");
        assert_eq!(bare.len(), 6);
    }
}
