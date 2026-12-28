//! Articles for the blog of a project: issues that go through fixed stages instead of statuses ("Articles" in
//! `docs/api.md`). The researcher finds sources, the lead plans, the writer writes by the facts found, the checker compares
//! the text with the sources, pictures are drawn or found, a person accepts, the writer translates, and `blogs.rs` hands the
//! texts over to the blog. Who does a stage says the team, through `article_hand` in the database.

use crate::{
    App, E, J, P, Q, R, User,
    archive::ISSUE_DELETES,
    assistants, attachments,
    auth::{Role, Viewer, Ws, access},
    comments::{self, Ask},
    issues::{self, BLOCKED_JSON, Changes, IssueBrief, ProjectRef, choice, record},
    knowledge::{self, Item},
    present, text,
    videos::{follow, touch},
};
use axum::{Json, extract::State};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{FromRow, PgConnection};
use std::collections::BTreeSet;
use uuid::Uuid;

const MISSING: &str = "Article not found.";
const PICTURES_ONLY: &str =
    "Only pictures are added at this stage: the words have to stay as they are.";
/// How many times in a row agents may send an article back to each other before a person sees it.
const CHECK_RETURNS: i32 = 2;
const LIST_LIMIT: i64 = 500;
const MAX_LANGUAGES: usize = 20;
const MAX_SOURCES: usize = 200;
const MAX_FACTS: usize = 1000;
/// How many words a minute people read; Chinese and Japanese signs go two to a word.
const PACE: f64 = 200.0;
/// How far a text may be from the length asked for.
const SPREAD: f64 = 0.15;

/// Whether an article (`ar` of the issue `i`) that is ready to be published needs a person: to say when, to connect the
/// blog or to look at what went wrong.
pub(crate) const HELD: &str = "(ar.publish_at IS NULL
    OR NOT EXISTS (SELECT 1 FROM blogs b WHERE b.project_id = i.project_id AND b.address IS NOT NULL)
    OR EXISTS (SELECT 1 FROM article_publications x
               WHERE x.issue_id = ar.issue_id AND x.attempts > 0 AND x.retry_at IS NULL))";

/// Where an article is, as the issue `i` of a query shows it. Reviews wait for whoever asked for the article.
pub(crate) fn article_json() -> String {
    format!(
        "(SELECT json_build_object('stage', ar.stage, 'stageAt', ar.stage_at, 'assignee',
            (SELECT json_build_object('id', au.id, 'name', au.name, 'kind', au.kind) FROM users au WHERE au.id =
                CASE WHEN ar.stage IN ('idea', 'plan_review', 'review') OR ar.stage = 'publication' AND {HELD}
                     THEN i.creator_id ELSE ar.agent_id END))
          FROM articles ar WHERE ar.issue_id = i.id)"
    )
}

/// The stage a person can take the article back to. What has gone to the blog is not undone but published anew or removed.
const UNDO: &str = "CASE WHEN ar.stage IN ('idea', 'plan_review', 'review', 'published') OR ar.stage = ar.sent_from
    OR EXISTS (SELECT 1 FROM article_publications x WHERE x.issue_id = ar.issue_id AND x.sent_at > ar.stage_at)
    THEN NULL ELSE ar.sent_from END";

/// The newest text in every language, for a query with the article `$1`.
const LATEST_TEXTS: &str = "SELECT DISTINCT ON (language) * FROM article_versions
    WHERE issue_id = $1 AND kind = 'text' ORDER BY language, number DESC";

/* ---------- Reading ---------- */

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    pub id: Uuid,
    /// `research` — what was found, `plan` or `text`.
    kind: String,
    pub language: String,
    number: i32,
    #[sqlx(json)]
    author: User,
    pub title: String,
    pub slug: String,
    pub description: String,
    pub tags: Vec<String>,
    /// Markdown. A text names facts as `[^number]` and files of the issue as `attachment:<id>`.
    pub body: String,
    /// Of a translation: the text it was made from.
    source_id: Option<Uuid>,
    pub cover_alt: String,
    created_at: DateTime<Utc>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Fact {
    pub number: i32,
    pub source: i32,
    claim: String,
    quote: String,
    /// `found` — the app has read the quote at the source, `unread` — the page would not open, `wrong` — turned down.
    state: String,
    note: String,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub number: i32,
    pub url: Option<String>,
    knowledge_id: Option<Uuid>,
    pub title: String,
    published: String,
}

/// Whose a found picture is: shown under it, whatever the article does with its sources.
#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Credit {
    pub attachment_id: Uuid,
    title: String,
    author: String,
    license: String,
    license_url: String,
    url: String,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct Publication {
    language: String,
    version_id: Option<Uuid>,
    removing: bool,
    url: String,
    first_sent_at: Option<DateTime<Utc>>,
    sent_at: Option<DateTime<Utc>>,
    attempts: i32,
    retry_at: Option<DateTime<Utc>>,
    error: String,
    /// What the blog itself has answered.
    details: String,
    live: Option<Value>,
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Article {
    id: Uuid,
    identifier: String,
    title: String,
    /// The subject and the wishes, in the person's words.
    description: String,
    #[sqlx(json)]
    project: ProjectRef,
    stage: String,
    stage_at: DateTime<Utc>,
    minutes: i32,
    language: String,
    languages: Vec<String>,
    review_plan: bool,
    show_sources: bool,
    /// `drawn`, `found`, both or none.
    pictures: Vec<String>,
    publish_at: Option<DateTime<Utc>>,
    cover_id: Option<Uuid>,
    cover_alt: String,
    accepted_version_id: Option<Uuid>,
    #[sqlx(json(nullable))]
    assignee: Option<User>,
    agent_model: String,
    #[sqlx(json(nullable))]
    role: Option<Value>,
    /// What the owner has told the role.
    instructions: String,
    undo_to: Option<String>,
    undone_at: Option<DateTime<Utc>>,
    #[sqlx(json)]
    creator: User,
    question_id: Option<Uuid>,
    #[sqlx(json)]
    blocked_by: Vec<IssueBrief>,
    comment_count: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
    deletes_at: Option<DateTime<Utc>>,
    /// Of the texts the blog has; empty before the first one.
    #[sqlx(json)]
    urls: Vec<String>,
}

/// What only one article read by itself has.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Full {
    #[serde(flatten)]
    article: Article,
    /// The length asked for, in words.
    words: [i64; 2],
    /// How many sources it needs.
    min_sources: usize,
    /// Newest first.
    versions: Vec<Version>,
    sources: Vec<Source>,
    facts: Vec<Fact>,
    credits: Vec<Credit>,
    publications: Vec<Publication>,
    knowledge: Vec<Item>,
    /// `None` — the project has no blog; otherwise whether it takes messages.
    blog: Option<bool>,
}

fn select(full: bool) -> String {
    let long = |column: &'static str| if full { column } else { "''::text" };
    format!(
        "SELECT i.id, t.key || '-' || i.number AS identifier, i.title, {} AS description,
                json_build_object('id', p.id, 'name', p.name) AS project, ar.stage, ar.stage_at, ar.minutes, ar.language,
                ar.languages, ar.review_plan, ar.show_sources, ar.pictures, ar.publish_at, ar.cover_id, ar.cover_alt, ar.accepted_version_id,
                ({} ->> 'assignee')::json AS assignee, COALESCE(ar.agent_model, '') AS agent_model,
                CASE WHEN s.id IS NOT NULL THEN json_build_object('id', COALESCE(s.base_id, s.id), 'name', s.name, 'skill', s.skill) END AS role,
                {} AS instructions, {UNDO} AS undo_to, ar.undone_at,
                json_build_object('id', c.id, 'name', c.name, 'kind', c.kind) AS creator, i.question_id,
                {BLOCKED_JSON} AS blocked_by,
                (SELECT count(*) FROM comments x WHERE x.issue_id = i.id) AS comment_count,
                i.created_at, i.updated_at, {ISSUE_DELETES} AS deletes_at,
                COALESCE((SELECT json_agg(x.url ORDER BY x.language <> ar.language, x.language) FROM article_publications x
                          WHERE x.issue_id = i.id AND x.version_id IS NOT NULL AND x.url <> ''), '[]') AS urls
         FROM articles ar
         JOIN issues i ON i.id = ar.issue_id
         JOIN workspaces t ON t.id = i.workspace_id
         JOIN projects p ON p.id = i.project_id
         JOIN users c ON c.id = i.creator_id
         LEFT JOIN roles s ON s.id = ar.role_id
         WHERE i.workspace_id = $1",
        long("i.description"),
        article_json(),
        long("COALESCE(s.instructions, '')"),
    )
}

pub(crate) async fn versions_of(conn: &mut PgConnection, id: Uuid) -> R<Vec<Version>> {
    Ok(sqlx::query_as(
        "SELECT x.*, json_build_object('id', u.id, 'name', u.name, 'kind', u.kind) AS author
         FROM article_versions x JOIN users u ON u.id = x.author_id
         WHERE x.issue_id = $1 ORDER BY x.created_at DESC, x.number DESC",
    )
    .bind(id)
    .fetch_all(conn)
    .await?)
}

pub(crate) async fn sources_of(conn: &mut PgConnection, id: Uuid) -> R<Vec<Source>> {
    Ok(sqlx::query_as(
        "SELECT number, url, knowledge_id, title, published FROM article_sources WHERE issue_id = $1 ORDER BY number",
    )
    .bind(id)
    .fetch_all(conn)
    .await?)
}

pub(crate) async fn facts_of(conn: &mut PgConnection, id: Uuid) -> R<Vec<Fact>> {
    Ok(sqlx::query_as(
        "SELECT number, source, claim, quote, state, note FROM article_facts WHERE issue_id = $1 ORDER BY number",
    )
    .bind(id)
    .fetch_all(conn)
    .await?)
}

pub(crate) async fn credits_of(conn: &mut PgConnection, id: Uuid) -> R<Vec<Credit>> {
    Ok(
        sqlx::query_as("SELECT * FROM article_credits WHERE issue_id = $1")
            .bind(id)
            .fetch_all(conn)
            .await?,
    )
}

pub(crate) async fn answer(app: &App, ws: &Ws, id: Uuid) -> R<Json<Value>> {
    let conn = &mut *app.pool.acquire().await?;
    let article: Article = sqlx::query_as(&format!("{} AND i.id = $2", select(true)))
        .bind(ws.id)
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?
        .ok_or(E::NotFound(MISSING))?;
    let publications =
        sqlx::query_as("SELECT * FROM article_publications WHERE issue_id = $1 ORDER BY language")
            .bind(id)
            .fetch_all(&mut *conn)
            .await?;
    let blog = sqlx::query_scalar("SELECT address IS NOT NULL FROM blogs WHERE project_id = $1")
        .bind(article.project.id)
        .fetch_optional(&mut *conn)
        .await?;
    let versions = versions_of(conn, id).await?;
    let sources = sources_of(conn, id).await?;
    let facts = facts_of(conn, id).await?;
    let credits = credits_of(conn, id).await?;
    let mut knowledge = knowledge::of_project(app, article.project.id).await?;
    if ws.role == Role::App {
        // What must stay inside does not go to the stages that work with the web.
        let web =
            ["research", "check", "pictures", "localization"].contains(&article.stage.as_str());
        knowledge.retain(|item| !(web && item.is_inner()));
    }
    let aim = f64::from(article.minutes) * PACE;
    let full = Full {
        words: [(aim * (1.0 - SPREAD)) as i64, (aim * (1.0 + SPREAD)) as i64],
        min_sources: min_sources(article.minutes),
        versions,
        sources,
        facts,
        credits,
        publications,
        knowledge,
        blog,
        article,
    };
    Ok(Json(json!({"article": full})))
}

#[derive(Deserialize)]
pub struct Filter {
    #[serde(default)]
    project: Vec<String>,
    #[serde(default)]
    stage: Vec<String>,
}

/// Without topics, instructions, versions and sources. The oldest first; the published ones are the first to be cut off.
pub async fn list(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(filter): Q<Filter>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let project = choice(&filter.project, false);
    let articles: Vec<Article> = sqlx::query_as(&format!(
        "SELECT * FROM ({} AND i.archived_at IS NULL AND p.archived_at IS NULL
           AND (NOT $2 OR p.id = ANY($3) OR lower(p.name) IN (SELECT lower(x) FROM unnest($4::text[]) x))
           AND (cardinality($5::text[]) = 0 OR ar.stage = ANY($5))
         ORDER BY ar.stage = 'published', ar.stage_at DESC LIMIT {LIST_LIMIT}) found
         ORDER BY created_at, id",
        select(false)
    ))
    .bind(ws.id)
    .bind(project.on)
    .bind(&project.ids)
    .bind(&project.names)
    .bind(&filter.stage)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"articles": articles})))
}

pub async fn get(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    answer(&app, &ws, id).await
}

async fn article_id(app: &App, ws: &Ws, identifier: &str) -> R<Uuid> {
    issues::find_id(&app.pool, ws.id, identifier)
        .await?
        .ok_or(E::NotFound(MISSING))
}

/* ---------- Setting up ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInput {
    project_id: Uuid,
    /// What it is about, what to consider, how to write: the only text a person has to give.
    topic: String,
    minutes: i32,
    language: String,
    #[serde(default)]
    languages: Vec<String>,
    /// Whether a person looks at the plan before the text is written.
    review_plan: bool,
    /// Whether readers see the sources; they do unless a person says otherwise.
    show_sources: Option<bool>,
    #[serde(default)]
    pictures: Vec<String>,
    #[serde(default)]
    publish_at: Option<DateTime<Utc>>,
    /// Agents begin at once; otherwise it stays an idea.
    #[serde(default)]
    start: bool,
}

fn languages(language: &str, mut others: Vec<String>) -> R<Vec<String>> {
    others.sort();
    others.dedup();
    others.retain(|code| code != language);
    let known = |code: &str| code.len() == 2 && code.bytes().all(|b| b.is_ascii_lowercase());
    if !known(language) || !others.iter().all(|code| known(code)) {
        return Err(E::Bad("Unknown language."));
    }
    if others.len() > MAX_LANGUAGES {
        return Err(E::Bad("Choose up to 20 languages."));
    }
    Ok(others)
}

fn pictures(mut ways: Vec<String>) -> R<Vec<String>> {
    ways.sort();
    ways.dedup();
    if !ways
        .iter()
        .all(|way| ["drawn", "found"].contains(&way.as_str()))
    {
        return Err(E::Bad("Pictures are drawn or found."));
    }
    Ok(ways)
}

fn length(minutes: i32) -> R<i32> {
    if !(3..=60).contains(&minutes) {
        return Err(E::Bad("An article takes 3 to 60 minutes to read."));
    }
    Ok(minutes)
}

/// The first line of the topic names the article until it has a title of its own.
fn named(topic: &str) -> String {
    let line = topic.trim().lines().next().unwrap_or_default().trim();
    let line = line.trim_start_matches(['#', '-', '*', ' ']);
    if line.chars().count() <= 90 {
        return line.to_owned();
    }
    let cut: String = line.chars().take(89).collect();
    let end = cut
        .rfind(' ')
        .filter(|at| *at > cut.len() / 2)
        .unwrap_or(cut.len());
    format!("{}…", &cut[..end])
}

pub async fn create(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(input): J<CreateInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    if !viewer.assistant() {
        ws.human()?;
    }
    let topic = text(
        &input.topic,
        50_000,
        "Say what the article is about, in up to 50,000 characters.",
    )?;
    let others = languages(&input.language, input.languages)?;
    let title = Some(named(&topic)).filter(|line| !line.is_empty());
    let mut tx = app.pool.begin().await?;
    let changes = Changes {
        title: Some(title.unwrap_or_else(|| "Article".into())),
        description: Some(topic),
        project_id: Some(Some(input.project_id)),
        ..Changes::default()
    };
    let author = assistants::author(&mut tx, &viewer).await?;
    let id = issues::insert_issue(&mut tx, ws.id, author, changes).await?;
    sqlx::query(
        "INSERT INTO articles (issue_id, minutes, language, languages, review_plan, publish_at, show_sources, pictures)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(id)
    .bind(length(input.minutes)?)
    .bind(&input.language)
    .bind(&others)
    .bind(input.review_plan)
    .bind(input.publish_at)
    .bind(input.show_sources.unwrap_or(true))
    .bind(pictures(input.pictures)?)
    .execute(&mut *tx)
    .await?;
    if input.start {
        begin(&mut tx, id, viewer.id).await?;
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchInput {
    topic: Option<String>,
    minutes: Option<i32>,
    /// Only before the text is written.
    language: Option<String>,
    languages: Option<Vec<String>>,
    review_plan: Option<bool>,
    show_sources: Option<bool>,
    pictures: Option<Vec<String>>,
    #[serde(default, deserialize_with = "present")]
    publish_at: Option<Option<DateTime<Utc>>>,
}

pub async fn patch(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<PatchInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    let language = input.language.unwrap_or_else(|| article.language.clone());
    let written = !["idea", "research", "plan", "plan_review"].contains(&article.stage.as_str());
    if language != article.language && written {
        return Err(E::Conflict(
            "The article is already written in another language.",
        ));
    }
    let others = languages(
        &language,
        input.languages.unwrap_or_else(|| article.languages.clone()),
    )?;
    if let Some(topic) = &input.topic {
        let topic = text(
            topic,
            50_000,
            "Say what the article is about, in up to 50,000 characters.",
        )?;
        sqlx::query(
            "UPDATE issues SET description = $2, title = CASE WHEN $3 = '' THEN title ELSE $3 END WHERE id = $1",
        )
        .bind(id)
        .bind(&topic)
        .bind(if article.stage == "idea" { named(&topic) } else { String::new() })
        .execute(&mut *tx)
        .await?;
    }
    let shows = input.show_sources.unwrap_or(article.show_sources);
    sqlx::query(
        "UPDATE articles SET minutes = $2, language = $3, languages = $4, review_plan = $5, publish_at = $6, show_sources = $7,
                pictures = COALESCE($8, pictures) WHERE issue_id = $1",
    )
    .bind(id)
    .bind(length(input.minutes.unwrap_or(article.minutes))?)
    .bind(&language)
    .bind(&others)
    .bind(input.review_plan.unwrap_or(article.review_plan))
    .bind(input.publish_at.unwrap_or(article.publish_at))
    .bind(shows)
    .bind(input.pictures.map(pictures).transpose()?)
    .execute(&mut *tx)
    .await?;
    let stage = article.stage.as_str();
    // The same text looks different now, so the blog gets it again.
    if shows != article.show_sources
        && ["localization", "publication", "published"].contains(&stage)
    {
        sqlx::query(
            "UPDATE article_publications SET version_id = NULL, attempts = 0, retry_at = NULL, error = '', details = '',
                    message = gen_random_uuid() WHERE issue_id = $1 AND NOT removing",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    // A language nobody wants any more leaves the blog, one that is wanted again comes back.
    sqlx::query(
        "DELETE FROM article_publications WHERE issue_id = $1 AND language <> $2 AND language <> ALL($3) AND url = ''",
    )
    .bind(id)
    .bind(&language)
    .bind(&others)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE article_publications p SET removing = NOT p.removing, attempts = 0, retry_at = NULL, error = '', details = '',
                message = gen_random_uuid(), version_id = CASE WHEN p.removing THEN NULL ELSE p.version_id END
         FROM articles a WHERE a.issue_id = p.issue_id AND p.issue_id = $1 AND a.publish_at IS NOT NULL
           AND p.removing = (p.language = $2 OR p.language = ANY($3))",
    )
    .bind(id)
    .bind(&language)
    .bind(&others)
    .execute(&mut *tx)
    .await?;
    touch(&mut tx, id).await?;
    let returns: bool = sqlx::query_scalar(&format!(
        "SELECT EXISTS (SELECT 1 FROM article_publications WHERE issue_id = $1) AND EXISTS (SELECT 1 FROM ({}) d)",
        wanted("$1")
    ))
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    // A language added to an accepted article has to be translated first.
    if ["publication", "published"].contains(&stage) && !untranslated(&mut tx, id).await?.is_empty()
    {
        move_to(&mut tx, id, viewer.id, &article, "localization").await?;
    } else if stage == "published" && returns {
        move_to(&mut tx, id, viewer.id, &article, "publication").await?;
    } else if stage == "publication" {
        // What has been left out may have been the last thing to send.
        sent(&mut tx, id).await?;
    } else if stage == "pictures" && !lock(&mut tx, id).await?.pictured {
        move_to(&mut tx, id, viewer.id, &article, "review").await?;
    }
    tx.commit().await?;
    app.publishing.notify_one();
    answer(&app, &ws, id).await
}

/* ---------- Stages ---------- */

/// An article locked for a change, with what its rules need.
#[derive(FromRow)]
struct Locked {
    project_id: Uuid,
    stage: String,
    stage_at: DateTime<Utc>,
    minutes: i32,
    language: String,
    languages: Vec<String>,
    review_plan: bool,
    show_sources: bool,
    pictures: Vec<String>,
    publish_at: Option<DateTime<Utc>>,
    accepted_version_id: Option<Uuid>,
    agent_id: Option<Uuid>,
    check_returns: i32,
    undo_to: Option<String>,
    /// Whether the team has somebody to check the text, and somebody to give it pictures if it is to have them.
    checks: bool,
    pictured: bool,
    /// Whether it has a cover, and pictures in the text.
    covered: bool,
    shown: bool,
}

async fn lock(conn: &mut PgConnection, id: Uuid) -> R<Locked> {
    sqlx::query_as(&format!(
        "SELECT i.project_id, ar.stage, ar.stage_at, ar.minutes, ar.language, ar.languages, ar.review_plan, ar.show_sources, ar.pictures,
                ar.publish_at, ar.accepted_version_id, ar.agent_id, ar.check_returns, {UNDO} AS undo_to,
                EXISTS (SELECT 1 FROM article_hand(i.id, 'check')) AS checks,
                EXISTS (SELECT 1 FROM article_hand(i.id, 'pictures')) AS pictured, ar.cover_id IS NOT NULL AS covered,
                COALESCE((SELECT v.body LIKE '%](attachment:%' FROM article_versions v WHERE v.issue_id = i.id
                    AND v.kind = 'text' AND v.source_id IS NULL ORDER BY v.number DESC LIMIT 1), false) AS shown
         FROM articles ar JOIN issues i ON i.id = ar.issue_id WHERE ar.issue_id = $1 FOR UPDATE OF ar"
    ))
    .bind(id)
    .fetch_optional(conn)
    .await?
    .ok_or(E::NotFound(MISSING))
}

impl Locked {
    /// An agent works on an article only while the stage is its own; people are not held to that.
    fn worker(&self, ws: &Ws, viewer: &Viewer) -> R<()> {
        // An assistant writes an idea up by itself and corrects what waits for a person: that person accepts it anyway.
        // Other stages are open to it while no agent has them. What has been accepted it does not touch.
        let open = match self.stage.as_str() {
            "idea" | "review" => true,
            "plan" | "writing" | "localization" => self.agent_id.is_none(),
            _ => false,
        };
        if viewer.assistant() && open {
            return Ok(());
        }
        if ws.role == Role::App && self.agent_id != Some(viewer.id) {
            return Err(E::Conflict(
                "Another assignee does this stage of the article.",
            ));
        }
        Ok(())
    }

    /// After the text has been checked.
    fn checked(&self) -> &'static str {
        if self.pictured && !(self.covered && self.shown) {
            "pictures"
        } else {
            "review"
        }
    }
}

async fn move_to(
    conn: &mut PgConnection,
    id: Uuid,
    actor: Uuid,
    article: &Locked,
    stage: &str,
) -> R<()> {
    sqlx::query(
        "UPDATE articles SET stage = $2, stage_at = now(), (agent_id, agent_model, role_id) =
             (SELECT h.agent, h.model, h.role FROM article_hand($1, $2) h) WHERE issue_id = $1",
    )
    .bind(id)
    .bind(stage)
    .execute(&mut *conn)
    .await?;
    follow(
        conn,
        id,
        actor,
        (&article.stage, stage),
        stage == "published",
    )
    .await
}

/// A person has decided what is next: from here they can come back, and a new round of work begins.
async fn decide(conn: &mut PgConnection, id: Uuid, stage: &str) -> R<()> {
    sqlx::query("UPDATE articles SET sent_from = $2, check_returns = 0 WHERE issue_id = $1")
        .bind(id)
        .bind(stage)
        .execute(conn)
        .await?;
    Ok(())
}

async fn begin(conn: &mut PgConnection, id: Uuid, actor: Uuid) -> R<()> {
    let able: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM article_hand($1, 'research')) AND EXISTS (SELECT 1 FROM article_hand($1, 'writing'))",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    if !able {
        return Err(E::Conflict(
            "The team has nobody to write articles. Give the lead or the editor an agent in Settings → Team.",
        ));
    }
    let article = lock(conn, id).await?;
    decide(conn, id, "idea").await?;
    move_to(conn, id, actor, &article, "research").await
}

/// The team has changed: stages go to whoever does them now, and a new agent starts anew what waits there.
pub(crate) async fn rehand(conn: &mut PgConnection, workspace: Uuid, actor: Uuid) -> R<()> {
    let changed: Vec<(Uuid, Option<Uuid>, Option<Uuid>)> = sqlx::query_as(
        "WITH now AS (
             SELECT ar.issue_id, ar.agent_id AS old, h.agent, h.model, h.role
             FROM articles ar JOIN issues i ON i.id = ar.issue_id LEFT JOIN LATERAL article_hand(i.id, ar.stage) h ON true
             WHERE i.workspace_id = $1
               AND ar.stage IN ('research', 'plan', 'writing', 'check', 'pictures', 'localization')
               AND (ar.agent_id, ar.agent_model, ar.role_id) IS DISTINCT FROM (h.agent, h.model, h.role)
             ORDER BY i.number FOR UPDATE OF ar)
         UPDATE articles ar SET agent_id = now.agent, agent_model = now.model, role_id = now.role,
                stage_at = CASE WHEN now.agent IS DISTINCT FROM now.old THEN now() ELSE ar.stage_at END
         FROM now WHERE ar.issue_id = now.issue_id RETURNING ar.issue_id, now.old, now.agent",
    )
    .bind(workspace)
    .fetch_all(&mut *conn)
    .await?;
    for (id, old, agent) in changed {
        if let Some(agent) = agent.filter(|agent| old != Some(*agent)) {
            issues::reassigned(conn, id, actor, old, agent).await?;
        }
    }
    Ok(())
}

/// The languages without a translation of the accepted text.
async fn untranslated(conn: &mut PgConnection, id: Uuid) -> R<Vec<String>> {
    Ok(sqlx::query_scalar(
        "SELECT l FROM articles ar, unnest(ar.languages) l WHERE ar.issue_id = $1 AND NOT EXISTS (
             SELECT 1 FROM article_versions v WHERE v.issue_id = $1 AND v.kind = 'text' AND v.language = l
               AND v.source_id = ar.accepted_version_id) ORDER BY l",
    )
    .bind(id)
    .fetch_all(conn)
    .await?)
}

/// The newest version of a kind in a language, and when it came.
async fn latest(
    conn: &mut PgConnection,
    id: Uuid,
    kind: &str,
    language: &str,
) -> R<Option<(Uuid, DateTime<Utc>, String)>> {
    Ok(sqlx::query_as(
        "SELECT id, created_at, body FROM article_versions WHERE issue_id = $1 AND kind = $2 AND language = $3
         ORDER BY number DESC LIMIT 1",
    )
    .bind(id)
    .bind(kind)
    .bind(language)
    .fetch_optional(conn)
    .await?)
}

/* ---------- Research ---------- */

/// From a page, or from what the project has in its knowledge.
fn min_sources(minutes: i32) -> usize {
    match minutes {
        ..=5 => 5,
        6..=10 => 10,
        11..=15 => 14,
        16..=30 => 20,
        _ => 35,
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FactInput {
    claim: String,
    quote: String,
    /// The app has read the quote at the source.
    #[serde(default)]
    found: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceInput {
    url: Option<String>,
    knowledge_id: Option<Uuid>,
    title: String,
    #[serde(default)]
    published: String,
    facts: Vec<FactInput>,
}

#[derive(Deserialize)]
pub struct ResearchInput {
    /// What was found, in a few paragraphs of Markdown.
    summary: String,
    sources: Vec<SourceInput>,
}

/// Adds sources and facts to those the article has: a text names facts by their numbers, so these never change.
pub async fn research(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<ResearchInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    let summary = text(
        &input.summary,
        20_000,
        "Say what was found, in up to 20,000 characters.",
    )?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    if article.stage != "research" {
        return Err(E::Conflict("Sources are collected at the research stage."));
    }
    article.worker(&ws, &viewer)?;
    for source in &input.sources {
        let title = text(
            &source.title,
            300,
            "A source needs a title of up to 300 characters.",
        )?;
        let published: String = source.published.trim().chars().take(40).collect();
        let (url, knowledge) = match (&source.url, source.knowledge_id) {
            (Some(url), None) => (Some(page(url)?), None),
            (None, Some(item)) => {
                let link: Option<Option<String>> = sqlx::query_scalar(
                    "SELECT CASE WHEN kind = 'link' THEN body END FROM knowledge
                     WHERE id = $1 AND project_id = $2 AND use = 'cite' AND upload_id IS NULL",
                )
                .bind(item)
                .bind(article.project_id)
                .fetch_optional(&mut *tx)
                .await?;
                let link = link.ok_or(E::Bad(
                    "A source from the knowledge has to be one that may be cited.",
                ))?;
                (link, Some(item))
            }
            _ => return Err(E::Bad("A source needs either a url or a knowledgeId.")),
        };
        let known: Option<i32> = sqlx::query_scalar(
            "SELECT number FROM article_sources WHERE issue_id = $1 AND (url = $2 OR knowledge_id = $3)",
        )
        .bind(id)
        .bind(&url)
        .bind(knowledge)
        .fetch_optional(&mut *tx)
        .await?;
        let number = match known {
            Some(number) => number,
            None => {
                sqlx::query_scalar(
                    "INSERT INTO article_sources (issue_id, number, url, knowledge_id, title, published)
                     SELECT $1, COALESCE(max(number), 0) + 1, $2, $3, $4, $5 FROM article_sources WHERE issue_id = $1
                     RETURNING number",
                )
                .bind(id)
                .bind(&url)
                .bind(knowledge)
                .bind(&title)
                .bind(&published)
                .fetch_one(&mut *tx)
                .await?
            }
        };
        for fact in &source.facts {
            let claim = text(&fact.claim, 1000, "A fact takes 1 to 1,000 characters.")?;
            let quote = text(&fact.quote, 2000, "A quote takes 1 to 2,000 characters.")?;
            sqlx::query(
                "INSERT INTO article_facts (issue_id, number, source, claim, quote, state)
                 SELECT $1, COALESCE((SELECT max(number) FROM article_facts WHERE issue_id = $1), 0) + 1, $2, $3, $4, $5
                 WHERE NOT EXISTS (SELECT 1 FROM article_facts
                                   WHERE issue_id = $1 AND source = $2 AND claim = $3 AND quote = $4)",
            )
            .bind(id)
            .bind(number)
            .bind(&claim)
            .bind(&quote)
            .bind(if fact.found { "found" } else { "unread" })
            .execute(&mut *tx)
            .await?;
        }
    }
    let (sources, facts): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT count(*) FROM article_sources WHERE issue_id = $1),
                (SELECT count(*) FROM article_facts WHERE issue_id = $1)",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if sources > MAX_SOURCES as i64 || facts > MAX_FACTS as i64 {
        return Err(E::Bad(
            "An article can have up to 200 sources and 1,000 facts.",
        ));
    }
    add_version(
        &mut tx,
        id,
        viewer.id,
        ("research", &article.language, None),
        &Text {
            body: summary,
            ..Text::default()
        },
    )
    .await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

fn page(url: &str) -> R<String> {
    let url = url.trim();
    let good = reqwest::Url::parse(url).is_ok_and(|u| {
        ["http", "https"].contains(&u.scheme())
            && u.has_host()
            && u.username().is_empty()
            && u.password().is_none()
    });
    if !good || url.len() > 2000 {
        return Err(E::Bad(
            "The address of a source must begin with https:// or http://.",
        ));
    }
    Ok(url.to_owned())
}

#[derive(Deserialize)]
pub struct Verdict {
    fact: i32,
    wrong: bool,
    #[serde(default)]
    note: String,
}

#[derive(Deserialize)]
pub struct VerdictsInput {
    facts: Vec<Verdict>,
}

/// The checker, or a person at any time, turns facts down or takes that back; the researcher only turns down. A text cannot go on with a fact turned down.
pub async fn verdicts(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<VerdictsInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    if ws.role == Role::App {
        // Whoever finds facts takes back their own mistakes, but not what the check has decided.
        let own = article.stage == "research" && input.facts.iter().all(|v| v.wrong);
        if article.stage != "check" && !own {
            return Err(E::Conflict("Facts are judged at the check."));
        }
        article.worker(&ws, &viewer)?;
    }
    for verdict in &input.facts {
        let note: String = verdict.note.trim().chars().take(1000).collect();
        let found = sqlx::query(
            "UPDATE article_facts SET note = $3, state = CASE WHEN $4 THEN 'wrong' WHEN state = 'wrong' THEN 'unread' ELSE state END
             WHERE issue_id = $1 AND number = $2",
        )
        .bind(id)
        .bind(verdict.fact)
        .bind(&note)
        .bind(verdict.wrong)
        .execute(&mut *tx)
        .await?;
        if found.rows_affected() == 0 {
            return Err(E::Unfit(
                "The article has no such fact.",
                verdict.fact.to_string(),
            ));
        }
    }
    touch(&mut tx, id).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Texts ---------- */

#[derive(Default)]
struct Text {
    title: String,
    slug: String,
    description: String,
    tags: Vec<String>,
    body: String,
    cover_alt: String,
    pictured: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionInput {
    /// Of a translation; without it the text is in the language of the article.
    language: Option<String>,
    #[serde(default)]
    title: String,
    #[serde(default)]
    slug: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    tags: Vec<String>,
    body: String,
    #[serde(default)]
    cover_alt: String,
}

async fn add_version(
    conn: &mut PgConnection,
    id: Uuid,
    author: Uuid,
    (kind, language, source): (&str, &str, Option<Uuid>),
    text: &Text,
) -> R<()> {
    let number: i32 = sqlx::query_scalar(
        "INSERT INTO article_versions
             (issue_id, kind, language, number, author_id, body, title, slug, description, tags, source_id, cover_alt, pictured)
         SELECT $1, $2, $3, COALESCE(max(number), 0) + 1, $4, $5, $6, $7, $8, $9, $10, $11, $12 FROM article_versions
         WHERE issue_id = $1 AND kind = $2 AND language = $3 RETURNING number",
    )
    .bind(id)
    .bind(kind)
    .bind(language)
    .bind(author)
    .bind(&text.body)
    .bind(&text.title)
    .bind(&text.slug)
    .bind(&text.description)
    .bind(&text.tags)
    .bind(source)
    .bind(&text.cover_alt)
    .bind(text.pictured)
    .fetch_one(&mut *conn)
    .await?;
    touch(conn, id).await?;
    record(conn, id, author, "version", None, Some(number.to_string())).await
}

/// The numbers of the facts a text names, in the order they come.
pub(crate) fn marks(body: &str) -> Vec<i32> {
    body.split("[^")
        .skip(1)
        .filter_map(|rest| rest.split_once(']')?.0.parse().ok())
        .collect()
}

/// How long a text is, in words of a language that has them.
fn words(body: &str) -> f64 {
    let text = without_marks(&without_pictures(body));
    let sign = |c: char| matches!(c, '\u{3040}'..='\u{30ff}' | '\u{3400}'..='\u{9fff}');
    let signs = text.chars().filter(|c| sign(*c)).count();
    let words = text
        .split(|c: char| c.is_whitespace() || sign(c))
        .filter(|word| word.chars().any(char::is_alphanumeric))
        // The address of a link is not read.
        .filter(|word| !word.starts_with("http"))
        .count();
    words as f64 + signs as f64 / 2.0
}

fn without_pictures(body: &str) -> String {
    let mut parts = body.split("![");
    let mut text = parts.next().unwrap_or_default().to_owned();
    for part in parts {
        let rest = part
            .split_once("](")
            .and_then(|(_, rest)| rest.split_once(')'));
        match rest {
            Some((_, rest)) => text.push_str(rest),
            None => text.push_str(&format!("![{part}")),
        }
    }
    text
}

pub(crate) fn without_marks(body: &str) -> String {
    let mut parts = body.split("[^");
    let mut text = parts.next().unwrap_or_default().to_owned();
    for part in parts {
        text.push_str(part.split_once(']').map_or(part, |(_, rest)| rest));
    }
    text
}

/// What two texts have to share, whatever their languages: headings by level, facts, links, files, numbers.
struct Shape {
    headings: Vec<usize>,
    facts: BTreeSet<i32>,
    links: BTreeSet<String>,
    numbers: BTreeSet<String>,
}

impl Shape {
    fn of(body: &str) -> Self {
        let mut code = false;
        let headings = body
            .lines()
            .filter_map(|line| {
                if line.trim_start().starts_with("```") {
                    code = !code;
                }
                let level = line.bytes().take_while(|b| *b == b'#').count();
                (!code && (1..=6).contains(&level) && line[level..].starts_with(' '))
                    .then_some(level)
            })
            .collect();
        let links: BTreeSet<String> = body
            .split("](")
            .skip(1)
            .filter_map(|rest| {
                let end = rest.find([')', ' ', '\n'])?;
                Some(rest[..end].to_owned())
            })
            .collect();
        let mut plain = without_marks(body);
        for link in &links {
            plain = plain.replace(link.as_str(), "");
        }
        // 1,000, 1.000 and 1 000 are the same number.
        let signs: Vec<char> = plain.chars().collect();
        let mut numbers = BTreeSet::new();
        let (mut number, mut grouped) = (String::new(), false);
        for (at, sign) in signs.iter().enumerate() {
            let digit = |at: usize| signs.get(at).is_some_and(char::is_ascii_digit);
            let thousands = matches!(sign, ' ' | '\u{a0}' | '\u{202f}' | '\'')
                && (grouped || (1..=3).contains(&number.len()))
                && (1..=3).all(|n| digit(at + n))
                && !digit(at + 4);
            if sign.is_ascii_digit() {
                number.push(*sign);
            } else if thousands {
                grouped = true;
            } else if number.is_empty() || !matches!(sign, ',' | '.') || !digit(at + 1) {
                numbers.insert(std::mem::take(&mut number));
                grouped = false;
            }
        }
        numbers.insert(number);
        numbers.remove("");
        Shape {
            headings,
            facts: marks(body).into_iter().collect(),
            links,
            numbers,
        }
    }
}

/// What a translation has lost, if anything.
fn lost(original: &str, translation: &str, language: &str) -> Option<E> {
    let (from, to) = (Shape::of(original), Shape::of(translation));
    if from.headings != to.headings {
        let show = |list: &[usize]| {
            let levels: Vec<String> = list.iter().map(|level| "#".repeat(*level)).collect();
            levels.join(" ")
        };
        return Some(E::Unfit(
            "The headings of the translation differ from those of the original.",
            format!("{} / {}", show(&from.headings), show(&to.headings)),
        ));
    }
    let list = |items: Vec<String>| items.join(", ");
    let facts: Vec<_> = from.facts.symmetric_difference(&to.facts).collect();
    if !facts.is_empty() {
        return Some(E::Unfit(
            "The translation has to name the same facts as the original.",
            list(facts.iter().map(|n| format!("[^{n}]")).collect()),
        ));
    }
    let links: Vec<_> = from.links.difference(&to.links).cloned().collect();
    if !links.is_empty() {
        return Some(E::Unfit(
            "The translation has lost links or pictures of the original.",
            list(links),
        ));
    }
    // Chinese and Japanese write large numbers by ten thousands, in words.
    let numbers: Vec<_> = from.numbers.difference(&to.numbers).cloned().collect();
    if !numbers.is_empty() && !["zh", "ja"].contains(&language) {
        return Some(E::Unfit(
            "The translation has lost numbers of the original. Keep them in digits.",
            list(numbers),
        ));
    }
    None
}

/// A text names only facts there are, and none a check has turned down.
async fn grounded(conn: &mut PgConnection, id: Uuid, body: &str) -> R<()> {
    let bad: Vec<i32> = sqlx::query_scalar(
        "SELECT n FROM (SELECT DISTINCT unnest($2::int[]) AS n) x WHERE NOT EXISTS (
             SELECT 1 FROM article_facts f WHERE f.issue_id = $1 AND f.number = n AND f.state <> 'wrong') ORDER BY n",
    )
    .bind(id)
    .bind(marks(body))
    .fetch_all(conn)
    .await?;
    if !bad.is_empty() {
        let list: Vec<String> = bad.iter().map(|n| format!("[^{n}]")).collect();
        return Err(E::Unfit(
            "The text relies on facts the article does not have or a check has turned down.",
            list.join(", "),
        ));
    }
    Ok(())
}

/// The files of the issue a text shows have to be there.
async fn files_exist(conn: &mut PgConnection, id: Uuid, body: &str) -> R<()> {
    let named: BTreeSet<String> = attachments_in(body).into_iter().collect();
    let found: Vec<String> = sqlx::query_scalar(
        "SELECT id::text FROM attachments WHERE issue_id = $1 AND upload_id IS NULL AND id::text = ANY($2)",
    )
    .bind(id)
    .bind(named.iter().cloned().collect::<Vec<_>>())
    .fetch_all(conn)
    .await?;
    match named.iter().find(|file| !found.contains(file)) {
        Some(file) => Err(E::Unfit(
            "The text shows a file the article does not have.",
            file.clone(),
        )),
        None => Ok(()),
    }
}

pub(crate) fn attachments_in(body: &str) -> Vec<String> {
    body.split("attachment:")
        .skip(1)
        .map(|rest| rest.chars().take(36).collect())
        .collect()
}

fn clean(input: VersionInput) -> R<Text> {
    let slug = input.slug.trim().to_owned();
    let good = !slug.is_empty()
        && slug.len() <= 80
        && slug.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        });
    if !good {
        return Err(E::Bad(
            "The address takes Latin letters, digits and hyphens, up to 80 characters: how-to-choose-a-chair.",
        ));
    }
    let mut tags: Vec<String> = Vec::new();
    for tag in &input.tags {
        let tag = text(tag, 40, "A tag takes 1 to 40 characters.")?;
        if !tags.contains(&tag) {
            tags.push(tag);
        }
    }
    if tags.len() > 10 {
        return Err(E::Bad("An article can have up to 10 tags."));
    }
    let text = Text {
        title: text(&input.title, 120, "The title takes 1 to 120 characters.")?,
        slug,
        description: text(
            &input.description,
            200,
            "The description for search engines takes 1 to 200 characters.",
        )?,
        tags,
        body: text(
            &input.body,
            200_000,
            "The text takes 1 to 200,000 characters.",
        )?,
        cover_alt: input.cover_alt.trim().chars().take(300).collect(),
        pictured: false,
    };
    if Shape::of(&text.body).headings.contains(&1) {
        return Err(E::Bad(
            "The title stands apart from the text: start the headings in it from the second level.",
        ));
    }
    Ok(text)
}

/// A plan, a text or a translation, by the stage the article is at. A person may correct a text at its review and a
/// translation until it is published.
pub async fn version_create(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<VersionInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    article.worker(&ws, &viewer)?;
    // It writes for the owner, who knows how long they want it.
    let person = ws.role != Role::App || viewer.assistant();
    let language = input
        .language
        .clone()
        .unwrap_or_else(|| article.language.clone());
    let own = language == article.language;
    match article.stage.as_str() {
        "plan" => {
            let title = input.title.trim();
            let plan = Text {
                body: text(
                    &input.body,
                    50_000,
                    "The plan takes 1 to 50,000 characters.",
                )?,
                title: title.chars().take(120).collect(),
                ..Text::default()
            };
            grounded(&mut tx, id, &plan.body).await?;
            rename(&mut tx, id, &plan.title).await?;
            add_version(
                &mut tx,
                id,
                viewer.id,
                ("plan", &article.language, None),
                &plan,
            )
            .await?;
        }
        "idea" | "writing" | "review"
            if own
                && (person || article.stage == "writing")
                && (article.stage != "idea" || viewer.assistant()) =>
        {
            let written = clean(input)?;
            grounded(&mut tx, id, &written.body).await?;
            files_exist(&mut tx, id, &written.body).await?;
            let (is, aim) = (words(&written.body), f64::from(article.minutes) * PACE);
            // A person knows how long they want it.
            if !person && (is < aim * (1.0 - SPREAD) || is > aim * (1.0 + SPREAD)) {
                return Err(E::Unfit(
                    "The length of the text does not match the reading time asked for.",
                    format!("{is:.0} / {aim:.0} words"),
                ));
            }
            rename(&mut tx, id, &written.title).await?;
            add_version(&mut tx, id, viewer.id, ("text", &language, None), &written).await?;
        }
        "pictures" if own && !person => {
            let before = versions_of(&mut tx, id)
                .await?
                .into_iter()
                .find(|v| v.kind == "text" && v.source_id.is_none())
                .ok_or(E::Conflict("Upload a new version first."))?;
            let body = text(
                &input.body,
                200_000,
                "The text takes 1 to 200,000 characters.",
            )?;
            let (was, is) = (without_pictures(&before.body), without_pictures(&body));
            let mut pairs = was.split_whitespace().zip(is.split_whitespace());
            let changed = pairs.find(|(a, b)| a != b).map(|(_, changed)| changed);
            let cut = was.split_whitespace().count() != is.split_whitespace().count();
            if changed.is_some() || cut {
                return Err(E::Unfit(PICTURES_ONLY, changed.unwrap_or("…").into()));
            }
            files_exist(&mut tx, id, &body).await?;
            let old = attachments_in(&before.body);
            let mut new = attachments_in(&body);
            new.retain(|file| !old.contains(file));
            allowed(&mut tx, id, &article, new).await?;
            let shown = Text {
                title: before.title,
                slug: before.slug,
                description: before.description,
                tags: before.tags,
                body,
                cover_alt: before.cover_alt,
                pictured: true,
            };
            add_version(&mut tx, id, viewer.id, ("text", &language, None), &shown).await?;
        }
        "localization" | "publication" if !own && (person || article.stage == "localization") => {
            if !article.languages.contains(&language) {
                return Err(E::Bad("The article is not translated into this language."));
            }
            let source = article
                .accepted_version_id
                .ok_or(E::Conflict("Accept the article first."))?;
            let written = clean(input)?;
            let original: String =
                sqlx::query_scalar("SELECT body FROM article_versions WHERE id = $1")
                    .bind(source)
                    .fetch_one(&mut *tx)
                    .await?;
            if let Some(error) = lost(&original, &written.body, &language) {
                return Err(error);
            }
            files_exist(&mut tx, id, &written.body).await?;
            add_version(
                &mut tx,
                id,
                viewer.id,
                ("text", &language, Some(source)),
                &written,
            )
            .await?;
        }
        _ => return Err(E::Conflict("This stage does not take versions.")),
    }
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// Without drawn pictures an agent gives only found ones, whose author and terms are known.
async fn allowed(conn: &mut PgConnection, id: Uuid, article: &Locked, files: Vec<String>) -> R<()> {
    if article.pictures.iter().any(|way| way == "drawn") {
        return Ok(());
    }
    let known: Vec<String> = credits_of(conn, id)
        .await?
        .iter()
        .map(|credit| credit.attachment_id.to_string())
        .collect();
    match files.into_iter().find(|file| !known.contains(file)) {
        Some(file) => Err(E::Unfit(
            "The article takes only found pictures, and nobody knows whose this one is.",
            file,
        )),
        None => Ok(()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreditInput {
    attachment_id: Uuid,
    title: String,
    author: String,
    license: String,
    #[serde(default)]
    license_url: String,
    url: String,
}

/// The tray app has taken a picture from a site with free ones and says what the site has told about it.
pub async fn credit(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<CreditInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    article.worker(&ws, &viewer)?;
    let found = article.pictures.iter().any(|way| way == "found");
    if !viewer.assistant() && (article.stage != "pictures" || !found) {
        return Err(E::Conflict("The article does not take found pictures now."));
    }
    let bad = "Say whose the picture is, where it is from and on what terms.";
    let link = |url: &str| url.starts_with("https://") && !url.contains(['<', '>', ' ', '\n']);
    if !link(&input.url) || !(input.license_url.is_empty() || link(&input.license_url)) {
        return Err(E::Bad(bad));
    }
    files_exist(&mut tx, id, &format!("attachment:{}", input.attachment_id)).await?;
    sqlx::query(
        "INSERT INTO article_credits (attachment_id, issue_id, title, author, license, license_url, url)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING",
    )
    .bind(input.attachment_id)
    .bind(id)
    .bind(text(&input.title, 300, bad)?)
    .bind(text(&input.author, 300, bad)?)
    .bind(text(&input.license, 100, bad)?)
    .bind(&input.license_url)
    .bind(&input.url)
    .execute(&mut *tx)
    .await?;
    touch(&mut tx, id).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// The issue goes by the title of its article.
async fn rename(conn: &mut PgConnection, id: Uuid, title: &str) -> R<()> {
    if !title.is_empty() {
        sqlx::query("UPDATE issues SET title = $2 WHERE id = $1")
            .bind(id)
            .bind(title)
            .execute(conn)
            .await?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverInput {
    /// A picture among the files of the issue; `null` takes the cover away.
    attachment_id: Option<Uuid>,
    #[serde(default)]
    alt: String,
}

pub async fn cover(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<CoverInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    if viewer.assistant() {
        article.worker(&ws, &viewer)?;
    } else if ws.role == Role::App {
        if article.stage != "pictures" {
            return Err(E::Conflict("Pictures have a stage of their own."));
        }
        article.worker(&ws, &viewer)?;
        let file = input.attachment_id.map(|file| file.to_string());
        allowed(&mut tx, id, &article, file.into_iter().collect()).await?;
    }
    let alt = match input.attachment_id {
        None => String::new(),
        Some(_) => text(
            &input.alt,
            300,
            "Say what the cover shows, in up to 300 characters.",
        )?,
    };
    if let Some(file) = input.attachment_id {
        let picture: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM attachments WHERE id = $1 AND issue_id = $2 AND upload_id IS NULL
               AND content_type IN ('image/png', 'image/jpeg', 'image/webp'))",
        )
        .bind(file)
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
        if !picture {
            return Err(E::Bad("The cover has to be a PNG, JPEG or WebP picture."));
        }
    }
    sqlx::query("UPDATE articles SET cover_id = $2, cover_alt = $3 WHERE issue_id = $1")
        .bind(id)
        .bind(input.attachment_id)
        .bind(alt)
        .execute(&mut *tx)
        .await?;
    touch(&mut tx, id).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Moving on ---------- */

/// Whoever does the stage has finished; for an idea a person hands it to the agents.
pub async fn submit(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    // What an assistant has written itself goes straight to the owner.
    let written = viewer.assistant()
        && latest(&mut tx, id, "text", &article.language)
            .await?
            .is_some();
    if article.stage == "idea" && !written {
        if !viewer.assistant() {
            ws.human()?;
        }
        begin(&mut tx, id, viewer.id).await?;
        tx.commit().await?;
        return answer(&app, &ws, id).await;
    }
    article.worker(&ws, &viewer)?;
    let fresh = |made: Option<(Uuid, DateTime<Utc>, String)>| {
        // What was sent back has to be done anew.
        made.filter(|(_, at, _)| *at >= article.stage_at)
            .ok_or(E::Conflict("Upload a new version first."))
    };
    let next = match article.stage.as_str() {
        "idea" => {
            decide(&mut tx, id, "idea").await?;
            "review"
        }
        "research" => {
            fresh(latest(&mut tx, id, "research", &article.language).await?)?;
            let sources: i64 = sqlx::query_scalar(
                "SELECT count(DISTINCT source) FROM article_facts WHERE issue_id = $1 AND state <> 'wrong'",
            )
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
            let need = min_sources(article.minutes);
            if ws.role == Role::App && sources < need as i64 {
                return Err(E::Unfit(
                    "There are too few sources for an article of this length. Find more, or ask the owner to make it shorter.",
                    format!("{sources} / {need}"),
                ));
            }
            "plan"
        }
        "plan" => {
            fresh(latest(&mut tx, id, "plan", &article.language).await?)?;
            if article.review_plan {
                "plan_review"
            } else {
                "writing"
            }
        }
        "writing" => {
            fresh(latest(&mut tx, id, "text", &article.language).await?)?;
            if article.checks {
                "check"
            } else {
                article.checked()
            }
        }
        "check" => {
            if let Some((_, _, body)) = latest(&mut tx, id, "text", &article.language).await? {
                grounded(&mut tx, id, &body).await?;
            }
            article.checked()
        }
        "pictures" => {
            if !article.covered && ws.role == Role::App {
                return Err(E::Conflict("Put the cover first."));
            }
            "review"
        }
        "localization" => {
            let missing = untranslated(&mut tx, id).await?;
            if !missing.is_empty() {
                return Err(E::Unfit(
                    "The article is not translated into every language yet.",
                    missing.join(", "),
                ));
            }
            let redone: bool = sqlx::query_scalar(&format!(
                "SELECT EXISTS (SELECT 1 FROM ({LATEST_TEXTS}) x WHERE x.source_id IS NOT NULL AND x.created_at >= $2)"
            ))
            .bind(id)
            .bind(article.stage_at)
            .fetch_one(&mut *tx)
            .await?;
            if ws.role == Role::App && !redone {
                return Err(E::Conflict("Upload a new version first."));
            }
            "publication"
        }
        _ => return Err(E::Conflict("There is nothing to submit at this stage.")),
    };
    move_to(&mut tx, id, viewer.id, &article, next).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptInput {
    /// The version the person has read: a newer one may have come meanwhile.
    version_id: Uuid,
}

/// Only a person accepts a plan and an article.
pub async fn accept(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<AcceptInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    let kind = match article.stage.as_str() {
        "plan_review" => "plan",
        "review" => "text",
        _ => return Err(E::Conflict("There is nothing to accept at this stage.")),
    };
    let (version, _, body) = latest(&mut tx, id, kind, &article.language)
        .await?
        .ok_or(E::Conflict("Upload a new version first."))?;
    if version != input.version_id {
        return Err(E::Conflict("There is a newer version. Refresh the page."));
    }
    decide(&mut tx, id, &article.stage).await?;
    let next = if kind == "plan" {
        "writing"
    } else {
        grounded(&mut tx, id, &body).await?;
        sqlx::query("UPDATE articles SET accepted_version_id = $2 WHERE issue_id = $1")
            .bind(id)
            .bind(version)
            .execute(&mut *tx)
            .await?;
        if untranslated(&mut tx, id).await?.is_empty() {
            "publication"
        } else {
            "localization"
        }
    };
    move_to(&mut tx, id, viewer.id, &article, next).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
pub struct ReturnInput {
    comment: String,
    /// Where to, when there is more than one place; without it to whoever made what is looked at.
    to: Option<String>,
}

/// The article goes back with what to change. Agents do it to each other only so many times in a row.
pub async fn send_back(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<ReturnInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    article.worker(&ws, &viewer)?;
    let by_agent = ws.role == Role::App;
    let mut places: Vec<&str> = match article.stage.as_str() {
        "plan" => vec!["research"],
        "check" => vec!["writing"],
        "plan_review" if !by_agent => vec!["plan", "research"],
        "review" if !by_agent => vec!["writing", "pictures", "plan", "research"],
        "publication" | "published" if !by_agent => {
            vec!["localization", "writing", "pictures", "plan", "research"]
        }
        _ => return Err(E::Conflict("There is nothing to send back at this stage.")),
    };
    if article.languages.is_empty() {
        places.retain(|place| *place != "localization");
    }
    if !article.pictured {
        places.retain(|place| *place != "pictures");
    }
    let next = match &input.to {
        None => places[0],
        Some(to) => places
            .into_iter()
            .find(|place| place == to)
            .ok_or(E::Conflict("The article cannot go back to this stage."))?,
    };
    if by_agent {
        if article.check_returns >= CHECK_RETURNS {
            return Err(E::Conflict(
                "The article has already been sent back twice. Submit it and write the remaining notes in a comment: a person decides.",
            ));
        }
        sqlx::query("UPDATE articles SET check_returns = check_returns + 1 WHERE issue_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    } else {
        decide(&mut tx, id, &article.stage).await?;
    }
    // Of the same moment as the new stage: the tray app knows by that the run of the stage answers this comment.
    comments::insert(&mut tx, id, viewer.id, &input.comment, None, Ask::Nothing).await?;
    move_to(&mut tx, id, viewer.id, &article, next).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

#[derive(Deserialize)]
pub struct UndoInput {
    /// Where the person was told they would get: an agent may have moved the article meanwhile.
    to: String,
}

/// A person takes back their last decision. An agent that has started on it since is stopped by the tray app.
pub async fn undo(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<UndoInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    if article.undo_to.as_ref() != Some(&input.to) {
        return Err(E::Conflict(
            "The article is already at another stage. Refresh the page.",
        ));
    }
    sqlx::query("UPDATE articles SET undone_at = now() WHERE issue_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    move_to(&mut tx, id, viewer.id, &article, &input.to).await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/* ---------- Publishing: the sending itself is in `blogs.rs` ---------- */

#[derive(Deserialize)]
pub struct PublishInput {
    /// `None` — now.
    at: Option<DateTime<Utc>>,
}

/// A person says when the accepted article goes to the blog. What has failed is tried again.
pub async fn publish(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
    J(input): J<PublishInput>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    if !["localization", "publication"].contains(&article.stage.as_str()) {
        return Err(E::Conflict("Accept the article first."));
    }
    let connected: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM blogs WHERE project_id = $1 AND address IS NOT NULL)",
    )
    .bind(article.project_id)
    .fetch_one(&mut *tx)
    .await?;
    if !connected {
        return Err(E::Conflict(
            "The project has no blog yet. Connect it first.",
        ));
    }
    sqlx::query("UPDATE articles SET publish_at = COALESCE($2, now()) WHERE issue_id = $1")
        .bind(id)
        .bind(input.at)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE article_publications p SET attempts = 0, retry_at = NULL, error = '', details = '', message = gen_random_uuid(),
                version_id = CASE WHEN p.removing THEN NULL ELSE p.version_id END, removing = false
         FROM articles a WHERE a.issue_id = p.issue_id AND p.issue_id = $1
           AND (p.language = a.language OR p.language = ANY(a.languages))",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    touch(&mut tx, id).await?;
    tx.commit().await?;
    app.publishing.notify_one();
    answer(&app, &ws, id).await
}

/// Puts the publication off, or takes a published article away from the blog.
pub async fn unpublish(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    sqlx::query("UPDATE articles SET publish_at = NULL WHERE issue_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE article_publications SET removing = url <> '', attempts = 0, retry_at = NULL, error = '', details = '',
                message = gen_random_uuid()
         WHERE issue_id = $1",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    if article.stage == "published" {
        move_to(&mut tx, id, viewer.id, &article, "publication").await?;
    }
    touch(&mut tx, id).await?;
    tx.commit().await?;
    app.publishing.notify_one();
    answer(&app, &ws, id).await
}

/// A person has published the article by hand, where there is no blog to hand it to.
pub async fn finish(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, identifier)): P<(String, String)>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let id = article_id(&app, &ws, &identifier).await?;
    let mut tx = app.pool.begin().await?;
    let article = lock(&mut tx, id).await?;
    if article.stage != "publication" {
        return Err(E::Conflict("Accept the article first."));
    }
    move_to(&mut tx, id, viewer.id, &article, "published").await?;
    tx.commit().await?;
    answer(&app, &ws, id).await
}

/// Everything there was to send has gone: the article is published.
pub(crate) async fn sent(conn: &mut PgConnection, id: Uuid) -> R<()> {
    let article = lock(conn, id).await?;
    if article.stage != "publication" || article.publish_at.is_none() {
        return Ok(());
    }
    let left: bool = sqlx::query_scalar(&format!(
        "SELECT EXISTS (SELECT 1 FROM ({}) d)",
        wanted("$1")
    ))
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    if left {
        return Ok(());
    }
    let creator: Uuid = sqlx::query_scalar("SELECT creator_id FROM issues WHERE id = $1")
        .bind(id)
        .fetch_one(&mut *conn)
        .await?;
    move_to(conn, id, creator, &article, "published").await
}

/// The texts of an article the blog does not have yet: the accepted one and the translations of it.
pub(crate) fn wanted(article: &str) -> String {
    format!(
        "SELECT v.id, v.language FROM articles ar JOIN article_versions v ON v.id = ar.accepted_version_id
             OR v.id = ANY(ARRAY(SELECT DISTINCT ON (x.language) x.id FROM article_versions x
                 WHERE x.issue_id = ar.issue_id AND x.kind = 'text' AND x.source_id = ar.accepted_version_id
                   AND x.language = ANY(ar.languages) ORDER BY x.language, x.number DESC))
         LEFT JOIN article_publications p ON p.issue_id = ar.issue_id AND p.language = v.language
         WHERE ar.issue_id = {article} AND p.version_id IS DISTINCT FROM v.id"
    )
}

/// Under every found picture stands whose it is.
pub(crate) fn credited(body: &str, credits: &[Credit]) -> String {
    let mut out: Vec<String> = Vec::new();
    for line in body.lines() {
        out.push(line.to_owned());
        for file in attachments_in(line) {
            let found = |credit: &&Credit| credit.attachment_id.to_string() == file;
            if let Some(credit) = credits.iter().find(found) {
                out.push(String::new());
                out.push(credit.line());
            }
        }
    }
    out.join("\n")
}

impl Credit {
    fn line(&self) -> String {
        let plain = |text: &str| {
            let mut out = String::new();
            for sign in text.chars() {
                if sign.is_ascii_punctuation() && !",.-:;'\"/()".contains(sign) {
                    out.push('\\');
                }
                out.push(if sign.is_control() { ' ' } else { sign });
            }
            out
        };
        let terms = match self.license_url.as_str() {
            "" => plain(&self.license),
            url => format!("[{}](<{url}>)", plain(&self.license)),
        };
        format!(
            "*[{}](<{}>) · {} · {terms}*",
            plain(&self.title),
            self.url,
            plain(&self.author)
        )
    }
}

/// The text as the blog gets it: facts become links to their sources, numbered as they come.
pub(crate) fn cited(body: &str, facts: &[Fact], sources: &[Source]) -> (String, Vec<Value>) {
    let mut listed: Vec<&Source> = Vec::new();
    let mut parts = body.split("[^");
    let mut out = parts.next().unwrap_or_default().to_owned();
    let mut last = None;
    for part in parts {
        let Some((mark, rest)) = part.split_once(']') else {
            out.push_str("[^");
            out.push_str(part);
            continue;
        };
        let source = mark
            .parse()
            .ok()
            .and_then(|number: i32| facts.iter().find(|fact| fact.number == number))
            .and_then(|fact| sources.iter().find(|source| source.number == fact.source));
        match source {
            // Two facts in a row from one source are one link.
            Some(source) if source.url.is_some() && last != Some(source.number) => {
                let at = listed
                    .iter()
                    .position(|known| known.number == source.number)
                    .unwrap_or_else(|| {
                        listed.push(source);
                        listed.len() - 1
                    });
                let url = source.url.as_deref().unwrap_or_default();
                out.push_str(&format!("[\\[{}\\]](<{url}>)", at + 1));
            }
            // What the owner has given has no address to link to.
            _ => {}
        }
        last = source
            .map(|source| source.number)
            .filter(|_| rest.is_empty());
        out.push_str(rest);
    }
    let list = listed
        .iter()
        .map(|source| json!({"title": source.title, "url": source.url, "published": source.published}))
        .collect();
    (out, list)
}

/// The files a text shows and the cover, for the blog to copy.
pub(crate) async fn files(
    app: &App,
    issue: Uuid,
    ids: Vec<String>,
) -> R<Vec<attachments::Attachment>> {
    let all = attachments::of_issue(app, issue).await?;
    Ok(all
        .into_iter()
        .filter(|file| ids.contains(&file.id.to_string()))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_topic_names_the_article() {
        assert_eq!(
            named("## How to pick a chair\nAnd more"),
            "How to pick a chair"
        );
        let long = named(&"word ".repeat(40));
        assert!(long.ends_with("word…") && long.chars().count() <= 90);
        assert_eq!(named(&"я".repeat(200)).chars().count(), 90);
    }

    #[test]
    fn length_is_counted_without_marks_and_addresses() {
        assert_eq!(
            words("One two[^1] three. ## Four — [five](https://a.b/c)"),
            5.0
        );
        assert_eq!(words("春天来了"), 2.0);
        assert_eq!(marks("a[^1] b[^12][^x]"), [1, 12]);
    }

    #[test]
    fn a_translation_keeps_the_shape() {
        let original = "Text 1,000 and 2.5%[^1]\n\n## One\n\n[a](https://a.b) ![p](attachment:x)\n";
        let good = "Текст 1 000 и 2,5 %[^1]\n\n## Раз\n\n[б](https://a.b) ![п](attachment:x)\n";
        assert!(lost(original, good, "ru").is_none());
        for (from, to) in [
            ("1 000", "тысяча"),
            ("[^1]", ""),
            ("## Раз", "Раз"),
            ("https://a.b", "https://c.d"),
        ] {
            assert!(
                lost(original, &good.replace(from, to), "ru").is_some(),
                "{from}"
            );
        }
        assert!(lost(original, &good.replace("1 000", "一千"), "zh").is_none());
        // A sentence that ends with a number is not a part of the next one.
        assert!(Shape::of("In 2024. 100 people").numbers.contains("2024"));
    }

    #[test]
    fn facts_become_links_to_their_sources() {
        let fact = |number, source| Fact {
            number,
            source,
            claim: String::new(),
            quote: String::new(),
            state: "found".into(),
            note: String::new(),
        };
        let source = |number, url: Option<&str>| Source {
            number,
            url: url.map(Into::into),
            knowledge_id: None,
            title: format!("Source {number}"),
            published: String::new(),
        };
        let facts = [fact(1, 1), fact(2, 2), fact(3, 2), fact(4, 3)];
        let sources = [
            source(1, Some("https://a.b")),
            source(2, Some("https://c.d")),
            source(3, None),
        ];
        let (body, list) = cited("A[^2][^3]. B[^1]. C[^4]. D[^3].", &facts, &sources);
        assert_eq!(
            body,
            "A[\\[1\\]](<https://c.d>). B[\\[2\\]](<https://a.b>). C. D[\\[1\\]](<https://c.d>)."
        );
        assert_eq!(list.len(), 2);
    }
}
