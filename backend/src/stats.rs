//! Statistics of games on Steam and Roblox: one value per metric and day.
//!
//! Anyone can see the players, reviews and followers of a game, so a link to it is enough for them. Wishlists and sales on
//! Steam, the audience and the revenue on Roblox need the developer's key ("Game statistics" in `docs/api.md`).

use crate::{
    App, E, J, P, Q, R,
    auth::{Viewer, access},
    present,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Days, NaiveDate, Utc};
use reqwest::{RequestBuilder, header::HeaderValue};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use std::{collections::BTreeMap, time::Duration};
use uuid::Uuid;

const PLATFORMS: [&str; 2] = ["steam", "roblox"];
/// The site gets this many last days; the rest stays in the database.
const SHOWN_DAYS: u64 = 90;
const MISSING: &str = "Statistics from this platform are not connected.";

/// Where the platforms are; tests put their own server here.
#[derive(Clone)]
pub struct Hosts {
    pub steam_api: String,
    pub steam_partner: String,
    pub steam_store: String,
    pub steam_community: String,
    pub roblox_games: String,
    pub roblox_apis: String,
}

impl Default for Hosts {
    fn default() -> Self {
        Hosts {
            steam_api: "https://api.steampowered.com".into(),
            steam_partner: "https://partner.steam-api.com".into(),
            steam_store: "https://store.steampowered.com".into(),
            steam_community: "https://steamcommunity.com".into(),
            roblox_games: "https://games.roblox.com".into(),
            roblox_apis: "https://apis.roblox.com".into(),
        }
    }
}

/// Why a platform gave nothing.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Fail {
    /// The key is wrong, revoked or has no access to this game.
    Key,
    Unavailable,
}

impl From<sqlx::Error> for Fail {
    fn from(error: sqlx::Error) -> Self {
        tracing::error!(%error, "storing statistics");
        Fail::Unavailable
    }
}

impl Fail {
    fn code(self) -> &'static str {
        match self {
            Fail::Key => "key",
            Fail::Unavailable => "unavailable",
        }
    }
}

type Got<T = ()> = Result<T, Fail>;

/// The body of an answer; empty when the platform has nothing at this address.
async fn body(request: RequestBuilder) -> Got<String> {
    let down = |error: reqwest::Error| {
        tracing::warn!(error = %error.without_url(), "statistics request");
        Fail::Unavailable
    };
    let response = request.send().await.map_err(down)?;
    match response.status() {
        StatusCode::NOT_FOUND => Ok(String::new()),
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => Err(Fail::Key),
        status if status.is_success() => response.text().await.map_err(down),
        status => {
            tracing::warn!(%status, host = response.url().host_str(), path = response.url().path(), "statistics request");
            Err(Fail::Unavailable)
        }
    }
}

async fn ask(request: RequestBuilder) -> Got<Value> {
    let body = body(request).await?;
    if body.is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&body).map_err(|_| {
        tracing::warn!("statistics answer is not JSON");
        Fail::Unavailable
    })
}

/// A refusal without a key is not about the key.
async fn ask_open(request: RequestBuilder) -> Got<Value> {
    ask(request).await.map_err(|_| Fail::Unavailable)
}

fn secret(key: &str) -> Got<HeaderValue> {
    let mut value = HeaderValue::from_str(key).map_err(|_| Fail::Key)?;
    value.set_sensitive(true);
    Ok(value)
}

/// Steam gives some numbers as strings.
fn number(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
}

fn date(value: &Value) -> Option<NaiveDate> {
    let text = value.as_str()?;
    ["%Y-%m-%d", "%Y/%m/%d", "%Y%m%d"]
        .iter()
        .find_map(|format| NaiveDate::parse_from_str(text, format).ok())
}

/// The share of good marks in percent, to a tenth; none without marks.
fn rating(good: f64, bad: f64) -> Option<f64> {
    (good + bad > 0.0).then(|| (good / (good + bad) * 1000.0).round() / 10.0)
}

/// The number in a link to a game, or the number itself: App ID on Steam, place ID on Roblox.
fn game_number(platform: &str, text: &str) -> Option<i64> {
    let text = text.trim();
    let digits = if text.contains('/') {
        let before = if platform == "steam" { "app" } else { "games" };
        let mut parts = text.split(['/', '?', '#']);
        parts.find(|part| *part == before)?;
        parts.next()?
    } else {
        text
    };
    if !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

struct Game {
    id: i64,
    name: String,
    url: String,
}

/// `None` when the platform has no such game.
async fn find_game(app: &App, platform: &str, number: i64) -> Got<Option<Game>> {
    let hosts = &app.hosts;
    if platform == "steam" {
        let id = number.to_string();
        let found = ask_open(
            app.http
                .get(format!("{}/api/appdetails", hosts.steam_store))
                .query(&[("appids", id.as_str()), ("filters", "basic")]),
        )
        .await?;
        // Steam answers with a bare null when asked too often.
        let found = found.get(&id).ok_or(Fail::Unavailable)?;
        return Ok(found["data"]["name"].as_str().map(|name| Game {
            id: number,
            name: name.to_owned(),
            url: format!("https://store.steampowered.com/app/{number}"),
        }));
    }
    let place = ask_open(app.http.get(format!(
        "{}/universes/v1/places/{number}/universe",
        hosts.roblox_apis
    )))
    .await?;
    let Some(id) = place["universeId"].as_i64() else {
        return Ok(None);
    };
    let found = roblox_game(app, id).await?;
    Ok(found["name"].as_str().map(|name| Game {
        id,
        name: name.to_owned(),
        url: format!("https://www.roblox.com/games/{number}"),
    }))
}

#[derive(FromRow)]
struct Source {
    id: Uuid,
    workspace_id: Uuid,
    platform: String,
    game_id: i64,
    key_sealed: Option<Vec<u8>>,
    sales_mark: String,
}

/// The highest of the values of a day stays with `peak`, otherwise the last one.
async fn store(
    app: &App,
    source: Uuid,
    metric: &str,
    values: &[(NaiveDate, f64)],
    peak: bool,
) -> sqlx::Result<()> {
    let (days, values): (Vec<_>, Vec<_>) = values.iter().copied().unzip();
    sqlx::query(
        "INSERT INTO project_stats AS s (source_id, metric, day, value)
         SELECT $1, $2, d.day, d.value FROM unnest($3::date[], $4::float8[]) AS d (day, value)
         ON CONFLICT (source_id, metric, day) DO UPDATE
         SET value = CASE WHEN $5 THEN GREATEST(s.value, EXCLUDED.value) ELSE EXCLUDED.value END",
    )
    .bind(source)
    .bind(metric)
    .bind(days)
    .bind(values)
    .bind(peak)
    .execute(&app.pool)
    .await?;
    Ok(())
}

/// Stores today's values of what is counted as a total, skipping what the platform did not give.
async fn store_today(app: &App, source: &Source, values: &[(&str, Option<f64>)]) -> Got {
    let today = Utc::now().date_naive();
    for (metric, value) in values {
        if let Some(value) = value {
            let peak = *metric == "players";
            store(app, source.id, metric, &[(today, *value)], peak).await?;
        }
    }
    Ok(())
}

async fn steam_players(app: &App, source: &Source) -> Got {
    let found = ask_open(
        app.http
            .get(format!(
                "{}/ISteamUserStats/GetNumberOfCurrentPlayers/v1/",
                app.hosts.steam_api
            ))
            .query(&[("appid", source.game_id)]),
    )
    .await?;
    // A game that is not out has no players.
    let players = number(&found["response"]["player_count"]);
    store_today(app, source, &[("players", players)]).await
}

async fn steam_reviews(app: &App, source: &Source) -> Got {
    let found = ask_open(
        app.http
            .get(format!(
                "{}/IUserReviewsService/GetAppReviews/v1/",
                app.hosts.steam_api
            ))
            // Reviews in all languages, of copies bought anywhere.
            .query(&[
                ("appid", source.game_id.to_string().as_str()),
                ("languages[0]", "all"),
                ("purchase_type", "1"),
                ("num_per_page", "1"),
            ]),
    )
    .await?;
    let summary = &found["response"]["query_summary"];
    let good = number(&summary["total_positive"]).unwrap_or(0.0);
    let bad = number(&summary["total_negative"]).unwrap_or(0.0);
    let values = [
        ("reviews", number(&summary["total_reviews"])),
        ("rating", rating(good, bad)),
    ];
    store_today(app, source, &values).await
}

/// The group of the game has its size twice; the one the community page shows comes after the details.
fn followers(xml: &str) -> Option<f64> {
    let (_, rest) = xml.split_once("</groupDetails>")?;
    let (_, rest) = rest.split_once("<memberCount>")?;
    rest.split_once('<')?.0.parse().ok()
}

async fn steam_followers(app: &App, source: &Source) -> Got {
    let page = body(
        app.http
            .get(format!(
                "{}/games/{}/memberslistxml/",
                app.hosts.steam_community, source.game_id
            ))
            .query(&[("xml", "1")]),
    )
    .await
    .map_err(|_| Fail::Unavailable)?;
    store_today(app, source, &[("followers", followers(&page))]).await
}

fn steam_finance(app: &App, method: &str, key: &str) -> Got<RequestBuilder> {
    Ok(app
        .http
        .get(format!(
            "{}/IPartnerFinancialsService/{method}/v001/",
            app.hosts.steam_partner
        ))
        .header("x-webapi-key", secret(key)?))
}

async fn wishlist_day(app: &App, game: i64, key: &str, day: NaiveDate) -> Got<Value> {
    let request = steam_finance(app, "GetAppWishlistReporting", key)?
        .query(&[("appid", game.to_string()), ("date", day.to_string())]);
    let found = ask(request).await?;
    Ok(found.get("response").cloned().unwrap_or(found))
}

async fn steam_wishlists(app: &App, source: &Source, key: &str) -> Got {
    let (last,): (Option<NaiveDate>,) = sqlx::query_as(
        "SELECT max(day) FROM project_stats WHERE source_id = $1
         AND metric = 'wishlist_checked'",
    )
    .bind(source.id)
    .fetch_one(&app.pool)
    .await?;
    // Steam counts whole days and may still correct the last two.
    let yesterday = Utc::now().date_naive() - Days::new(1);
    let start = match last {
        Some(last) => last - Days::new(2),
        None => date(&wishlist_day(app, source.game_id, key, yesterday).await?["app_min_date"])
            .unwrap_or(yesterday),
    };
    for day in start.iter_days().take_while(|day| *day <= yesterday) {
        let found = wishlist_day(app, source.game_id, key, day).await?;
        let summary = &found["wishlist_summary"];
        if summary.is_null() {
            continue;
        }
        let of = |field: &str| number(&summary[field]).unwrap_or(0.0);
        let left = of("wishlist_purchases") + of("wishlist_gifts");
        if let Some(languages) = found["language_summary"].as_array() {
            let mut names = Vec::new();
            let mut counts = Vec::new();
            for entry in languages {
                if let (Some(name), Some(count)) = (
                    entry["language_name"].as_str(),
                    number(&entry["summary_actions"]["wishlist_adds"]),
                ) {
                    names.push(format!("wishlist_language:{name}"));
                    counts.push(count);
                }
            }
            let mut tx = app.pool.begin().await?;
            sqlx::query(
                "DELETE FROM project_stats WHERE source_id=$1 AND day=$2
                 AND (metric LIKE 'wishlist_language:%' OR metric='wishlist_languages')",
            )
            .bind(source.id)
            .bind(day)
            .execute(&mut *tx)
            .await?;
            // A missing language means zero only when all additions for this day are accounted for.
            if counts.iter().sum::<f64>() == of("wishlist_adds") {
                names.push("wishlist_languages".into());
                counts.push(1.);
            }
            sqlx::query(
                "INSERT INTO project_stats(source_id,day,metric,value)
                 SELECT $1,$2,unnest($3::text[]),unnest($4::float8[])
                 ON CONFLICT (source_id,metric,day) DO UPDATE SET value=excluded.value",
            )
            .bind(source.id)
            .bind(day)
            .bind(names)
            .bind(counts)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
        }
        // The checkpoint also makes existing games backfill their language breakdown.
        for (metric, value) in [
            ("wishlist_bought", left),
            ("wishlist_deletes", of("wishlist_deletes")),
            ("wishlist_adds", of("wishlist_adds")),
            ("wishlist_checked", 1.),
        ] {
            store(app, source.id, metric, &[(day, value)], false).await?;
        }
    }
    Ok(())
}

/// Copies and dollars of one game in a page of GetDetailedSales.
fn sales(results: &Value, game: i64) -> (f64, f64) {
    let mut sum = (0.0, 0.0);
    for line in results.as_array().into_iter().flatten() {
        let of_game = ["primary_appid", "appid"]
            .iter()
            .any(|field| number(&line[field]) == Some(game as f64));
        if !of_game {
            continue;
        }
        // Purchases inside the game bring money, not copies.
        if line["line_item_type"] == "Package" {
            sum.0 += number(&line["net_units_sold"]).unwrap_or(0.0);
        }
        sum.1 += number(&line["net_sales_usd"]).unwrap_or(0.0);
    }
    sum
}

/// Steam names the days whose sales changed since the last time; such a day is read again as a whole.
async fn steam_sales(app: &App, source: &Source, key: &str) -> Got {
    let found = ask(steam_finance(app, "GetChangedDatesForPartner", key)?
        .query(&[("highwatermark", &source.sales_mark)]))
    .await?;
    let found = found.get("response").unwrap_or(&found);
    for changed in found["dates"].as_array().into_iter().flatten() {
        let Some(day) = date(changed) else { continue };
        let (mut units, mut revenue) = (0.0, 0.0);
        let mut mark = "0".to_owned();
        loop {
            let page = ask(steam_finance(app, "GetDetailedSales", key)?
                .query(&[("date", &day.to_string()), ("highwatermark_id", &mark)]))
            .await?;
            let page = page.get("response").unwrap_or(&page);
            let part = sales(&page["results"], source.game_id);
            units += part.0;
            revenue += part.1;
            match text_number(&page["max_id"]) {
                Some(next) if next != mark => mark = next,
                _ => break,
            }
        }
        store(app, source.id, "units", &[(day, units)], false).await?;
        store(app, source.id, "revenue", &[(day, revenue)], false).await?;
    }
    if let Some(mark) = text_number(&found["result_highwatermark"]) {
        sqlx::query("UPDATE project_stat_sources SET sales_mark = $2 WHERE id = $1")
            .bind(source.id)
            .bind(mark)
            .execute(&app.pool)
            .await?;
    }
    Ok(())
}

/// A 64-bit number, as a string or not: it goes back to Steam as it came.
fn text_number(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

async fn roblox_game(app: &App, id: i64) -> Got<Value> {
    let url = format!("{}/v1/games", app.hosts.roblox_games);
    let found = ask_open(app.http.get(url).query(&[("universeIds", id)])).await?;
    Ok(found["data"][0].clone())
}

/// Roblox gives this instead of the name while a game is closed to strangers.
const CLOSED_NAME: &str = "[TITLE UNAVAILABLE]";

async fn roblox_public(app: &App, source: &Source) -> Got {
    let game = roblox_game(app, source.game_id).await?;
    if let Some(name) = game["name"].as_str().filter(|name| *name != CLOSED_NAME) {
        sqlx::query("UPDATE project_stat_sources SET name = $2 WHERE id = $1")
            .bind(source.id)
            .bind(name)
            .execute(&app.pool)
            .await?;
    }
    let values = [
        ("players", number(&game["playing"])),
        ("visits", number(&game["visits"])),
        ("favorites", number(&game["favoritedCount"])),
    ];
    store_today(app, source, &values).await
}

async fn roblox_votes(app: &App, source: &Source) -> Got {
    let url = format!("{}/v1/games/votes", app.hosts.roblox_games);
    let found = ask_open(app.http.get(url).query(&[("universeIds", source.game_id)])).await?;
    let votes = &found["data"][0];
    let good = number(&votes["upVotes"]).unwrap_or(0.0);
    let bad = number(&votes["downVotes"]).unwrap_or(0.0);
    store_today(app, source, &[("rating", rating(good, bad))]).await
}

/// Our metric and theirs.
const ROBLOX_METRICS: [(&str, &str); 5] = [
    ("dau", "DailyActiveUsers"),
    ("revenue", "DailyRevenue"),
    ("retention_d1", "ForwardD1Retention"),
    ("retention_d7", "ForwardD7Retention"),
    ("session", "AverageSessionLengthMinutes"),
];

fn roblox_points(found: &Value) -> Vec<(NaiveDate, f64)> {
    let points = &found["response"]["values"][0]["dataPoints"];
    let mut days: Vec<(NaiveDate, f64)> = points
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|point| {
            let time: DateTime<Utc> = point["time"].as_str()?.parse().ok()?;
            Some((time.date_naive(), number(&point["value"])?))
        })
        .collect();
    days.dedup_by_key(|(day, _)| *day);
    days
}

/// The days of one metric up to today. Roblox may take a while to count them.
async fn roblox_metric(app: &App, game: i64, key: &str, metric: &str, days: u64) -> Got<Value> {
    let base = format!("{}/analytics-query-api", app.hosts.roblox_apis);
    let today = Utc::now().date_naive();
    let mut found = ask(app
        .http
        .post(format!("{base}/v1/universes/{game}/metrics"))
        .header("x-api-key", secret(key)?)
        .json(&json!({
            "metric": metric, "granularity": "OneDay",
            "startTime": format!("{}T00:00:00Z", today - Days::new(days)),
            "endTime": format!("{today}T00:00:00Z"),
        })))
    .await?;
    for _ in 0..15 {
        if found["done"] != false {
            break;
        }
        let path = found["path"].as_str().ok_or(Fail::Unavailable)?;
        let next = format!("{base}/{}", path.trim_start_matches('/'));
        tokio::time::sleep(Duration::from_secs(2)).await;
        found = ask(app.http.get(next).header("x-api-key", secret(key)?)).await?;
    }
    if found["done"] != true || !found["error"].is_null() {
        tracing::warn!(metric, error = %found["error"], "Roblox gave no metric");
        return Err(Fail::Unavailable);
    }
    Ok(found)
}

async fn roblox_private(app: &App, source: &Source, key: &str) -> Got {
    let mut result = Ok(());
    // Roblox does not say whether retention is a share or a percent. No game keeps less than a percent of players for a day
    // all the time, so the first-day values tell; the rest of the metrics are as they come.
    let mut percent = 1.0;
    for (metric, theirs) in ROBLOX_METRICS {
        // Retention of a day is known only later, so all the shown days are read every time.
        let found = match roblox_metric(app, source.game_id, key, theirs, SHOWN_DAYS).await {
            Ok(found) => found,
            Err(Fail::Key) => return Err(Fail::Key),
            Err(fail) => {
                result = Err(fail);
                continue;
            }
        };
        let mut points = roblox_points(&found);
        if metric == "retention_d1" && points.iter().all(|(_, value)| *value <= 1.0) {
            percent = 100.0;
        }
        if metric.starts_with("retention") {
            points.iter_mut().for_each(|(_, value)| *value *= percent);
        }
        store(app, source.id, metric, &points, false).await?;
    }
    result
}

/// Reads everything a source can give. What one part fails to give does not stop the others.
async fn collect(app: &App, id: Uuid) -> sqlx::Result<()> {
    let source: Option<Source> = sqlx::query_as(
        "UPDATE project_stat_sources s SET attempted_at = now() FROM projects p
         WHERE s.id = $1 AND p.id = s.project_id
         RETURNING s.id, p.workspace_id, s.platform, s.game_id, s.key_sealed, s.sales_mark",
    )
    .bind(id)
    .fetch_optional(&app.pool)
    .await?;
    let Some(source) = source else {
        return Ok(()); // disconnected meanwhile
    };
    let key = source.key_sealed.as_ref().map(|sealed| {
        // Another SECRETS_KEY than the one it was sealed with: only a new key helps.
        let secrets = app.secrets.as_ref().ok_or(Fail::Key)?;
        secrets.open(source.id, sealed).ok_or(Fail::Key)
    });
    let mut results = Vec::new();
    if source.platform == "steam" {
        results.push(steam_players(app, &source).await);
        results.push(steam_reviews(app, &source).await);
        // Steam often refuses its community pages to programs. One answer a day is enough, so this is not an error.
        steam_followers(app, &source).await.ok();
        match &key {
            Some(Ok(key)) => {
                // The first history takes minutes: what is there already is shown meanwhile.
                announce(app, &source).await?;
                results.push(steam_wishlists(app, &source, key).await);
                results.push(steam_sales(app, &source, key).await);
            }
            Some(Err(fail)) => results.push(Err(*fail)),
            None => {}
        }
    } else {
        results.push(roblox_public(app, &source).await);
        results.push(roblox_votes(app, &source).await);
        match &key {
            Some(Ok(key)) => results.push(roblox_private(app, &source, key).await),
            Some(Err(fail)) => results.push(Err(*fail)),
            None => {}
        }
    }
    let fails: Vec<Fail> = results.into_iter().filter_map(Result::err).collect();
    // The key is what people can do something about.
    let error = [Fail::Key, Fail::Unavailable]
        .into_iter()
        .find(|fail| fails.contains(fail));
    sqlx::query(
        "UPDATE project_stat_sources SET error = $2,
                collected_at = CASE WHEN $2 = 'unavailable' THEN collected_at ELSE now() END
         WHERE id = $1",
    )
    .bind(source.id)
    .bind(error.map(Fail::code))
    .execute(&app.pool)
    .await?;
    announce(app, &source).await
}

/// Open pages read the statistics again.
async fn announce(app: &App, source: &Source) -> sqlx::Result<()> {
    sqlx::query("SELECT pg_notify('changes', $1)")
        .bind(source.workspace_id.to_string())
        .execute(&app.pool)
        .await?;
    Ok(())
}

/// Every source once an hour; the caller comes more often than that.
pub async fn collect_due(app: &App) {
    let due: Result<Vec<(Uuid,)>, _> = sqlx::query_as(
        "SELECT s.id FROM project_stat_sources s JOIN projects p ON p.id = s.project_id
         WHERE s.platform = ANY (p.platforms) AND p.archived_at IS NULL
           AND (s.attempted_at IS NULL OR s.attempted_at < now() - interval '1 hour')
         ORDER BY s.attempted_at NULLS FIRST",
    )
    .fetch_all(&app.pool)
    .await;
    match due {
        Ok(due) => {
            for (id,) in due {
                if let Err(error) = collect(app, id).await {
                    tracing::error!(%error, "collecting statistics");
                }
            }
        }
        Err(error) => tracing::error!(%error, "looking for statistics to collect"),
    }
}

#[derive(Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
struct SourceView {
    #[serde(skip)]
    id: Uuid,
    platform: String,
    name: String,
    url: String,
    has_key: bool,
    error: Option<String>,
    collected_at: Option<DateTime<Utc>>,
    /// Days from old to new: `[["2026-12-01", 5], …]`.
    #[sqlx(skip)]
    metrics: BTreeMap<String, Vec<(NaiveDate, f64)>>,
}

/// The sources of the platforms the project has now: one whose platform was unticked waits for it to come back.
async fn load(app: &App, project: Uuid, around: Option<NaiveDate>) -> R<Vec<SourceView>> {
    let mut sources: Vec<SourceView> = sqlx::query_as(
        "SELECT s.id, s.platform, s.name, s.url, s.key_sealed IS NOT NULL AS has_key, s.error, s.collected_at
         FROM project_stat_sources s JOIN projects p ON p.id = s.project_id
         WHERE s.project_id = $1 AND s.platform = ANY (p.platforms)",
    )
    .bind(project)
    .fetch_all(&app.pool)
    .await?;
    let today = Utc::now().date_naive();
    let around =
        around.filter(|d| *d >= NaiveDate::from_ymd_opt(1970, 1, 1).unwrap() && *d <= today);
    let (since, until) = around.map_or((today - Days::new(SHOWN_DAYS), today), |d| {
        (d - Days::new(31), d + Days::new(30))
    });
    for source in &mut sources {
        // Steam tells who came and left; how many are in wishlists is the sum from the first day.
        let values: Vec<(String, NaiveDate, f64)> = sqlx::query_as(
            "SELECT metric, day, value FROM (
                 SELECT metric, day, value FROM project_stats WHERE source_id = $1
                 UNION ALL
                 SELECT 'wishlists', day,
                        sum(sum(CASE metric WHEN 'wishlist_adds' THEN value ELSE -value END)) OVER (ORDER BY day)
                 FROM project_stats
                 WHERE source_id = $1 AND metric IN ('wishlist_adds', 'wishlist_deletes', 'wishlist_bought')
                 GROUP BY day
             ) v WHERE day BETWEEN $2 AND $3 AND metric <> 'wishlist_checked' ORDER BY metric, day",
        )
        .bind(source.id)
        .bind(since)
        .bind(until)
        .fetch_all(&app.pool)
        .await?;
        for (metric, day, value) in values {
            source.metrics.entry(metric).or_default().push((day, value));
        }
    }
    Ok(sources)
}

/// Statistics are for people: they may hold the revenue of the game.
pub(crate) async fn project(
    app: &App,
    viewer: &Viewer,
    slug: &str,
    project: Uuid,
) -> R<Vec<String>> {
    let ws = access(app, viewer, slug).await?;
    ws.human()?;
    let found: Option<(Vec<String>,)> =
        sqlx::query_as("SELECT platforms FROM projects WHERE id = $1 AND workspace_id = $2")
            .bind(project)
            .bind(ws.id)
            .fetch_optional(&app.pool)
            .await?;
    Ok(found.ok_or(E::NotFound("Project not found."))?.0)
}

#[derive(Deserialize)]
pub struct Range {
    around: Option<NaiveDate>,
}
pub async fn get(
    Q(range): Q<Range>,
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    project(&app, &viewer, &slug, id).await?;
    let markers: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('name',i.title,'platform',b.platform,'channel',c.name,
         'publishedAt',b.published_at,'identifier',t.key||'-'||i.number)
         FROM video_posts b JOIN issues i ON i.id=b.issue_id JOIN workspaces t ON t.id = i.workspace_id
         LEFT JOIN youtube_channels c ON c.id=b.channel_id WHERE i.project_id=$1
         AND b.published_at>=now()-interval '91 days'
         ORDER BY b.published_at",
    )
    .bind(id)
    .fetch_all(&app.pool)
    .await?;
    // Tasks only: videos have marks of their own, a model or an assessment changes nothing for players. Archived ones
    // stay: they open by their number.
    let closed: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('identifier', t.key || '-' || i.number, 'title', i.title,
                                   'completedAt', i.completed_at)
         FROM issues i JOIN workspaces t ON t.id = i.workspace_id
         WHERE i.project_id = $1 AND i.completed_at >= now() - interval '91 days'
           AND NOT i.is_goal AND NOT i.evaluate_project
           AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.issue_id = i.id)
           AND NOT EXISTS (SELECT 1 FROM models m WHERE m.issue_id = i.id)
           AND NOT EXISTS (SELECT 1 FROM articles a WHERE a.issue_id = i.id)
           AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.issue_id = i.id)
         ORDER BY i.completed_at",
    )
    .bind(id)
    .fetch_all(&app.pool)
    .await?;
    let goals: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('identifier', t.key || '-' || i.number, 'title', i.title,
                                   'completedAt', i.completed_at)
         FROM issues i JOIN workspaces t ON t.id = i.workspace_id
         WHERE i.project_id = $1 AND i.completed_at >= now() - interval '91 days' AND i.is_goal
         ORDER BY i.completed_at",
    )
    .bind(id)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({
        "markers":markers,
        "closed": closed,
        "goals": goals,
        "sources": load(&app, id, range.around).await?,
        "keysAllowed": app.secrets.is_some(),
    })))
}

#[derive(Deserialize)]
pub struct SourceInput {
    /// A link to the game or its number.
    game: String,
    /// Absent keeps the key of the same game, `null` removes it.
    #[serde(default, deserialize_with = "present")]
    key: Option<Option<String>>,
}

fn unavailable(platform: &str) -> E {
    E::Conflict(if platform == "steam" {
        "Steam did not respond. Try again a bit later."
    } else {
        "Roblox did not respond. Try again a bit later."
    })
}

async fn check_key(app: &App, platform: &str, game: i64, key: &str) -> R<()> {
    let checked = if platform == "steam" {
        let yesterday = Utc::now().date_naive() - Days::new(1);
        wishlist_day(app, game, key, yesterday).await
    } else {
        roblox_metric(app, game, key, "DailyActiveUsers", 7).await
    };
    match checked {
        Ok(_) => Ok(()),
        Err(Fail::Key) => Err(E::Bad(if platform == "steam" {
            "Steam did not accept the key. It must be a key of a Financial API Group with access to this game."
        } else {
            "Roblox did not accept the key. Check that the key has the universe.analytics:read permission for this game."
        })),
        Err(Fail::Unavailable) => Err(unavailable(platform)),
    }
}

pub async fn put(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id, platform)): P<(String, Uuid, String)>,
    J(input): J<SourceInput>,
) -> R<Json<Value>> {
    let platforms = project(&app, &viewer, &slug, id).await?;
    if !PLATFORMS.contains(&platform.as_str()) {
        return Err(E::NotFound(
            "Statistics are not collected from this platform.",
        ));
    }
    if !platforms.contains(&platform) {
        return Err(E::Conflict("Choose this platform in the project first."));
    }
    let number = game_number(&platform, &input.game).ok_or(E::Bad(if platform == "steam" {
        "Paste a link to the game's Steam page or its App ID."
    } else {
        "Paste a link to the game's Roblox page or its Place ID."
    }))?;
    let game = find_game(&app, &platform, number)
        .await
        .map_err(|_| unavailable(&platform))?
        .ok_or(E::Bad(if platform == "steam" {
            "There is no such game on Steam. Check the link."
        } else {
            "There is no such game on Roblox. Check the link."
        }))?;
    let key = input.key.map(|key| {
        key.map(|key| key.trim().to_owned())
            .filter(|key| !key.is_empty())
    });
    if let Some(Some(key)) = &key {
        if app.secrets.is_none() {
            return Err(E::Conflict(
                "Key storage is not set up on the server. Connect the game without a key.",
            ));
        }
        if key.len() > 4000 {
            return Err(E::Bad("The key is too long."));
        }
        check_key(&app, &platform, game.id, key).await?;
    }

    let mut tx = app.pool.begin().await?;
    // Another game starts afresh: neither the numbers nor the key of the previous one are its own.
    sqlx::query(
        "DELETE FROM project_stat_sources WHERE project_id = $1 AND platform = $2 AND game_id <> $3",
    )
    .bind(id)
    .bind(&platform)
    .bind(game.id)
    .execute(&mut *tx)
    .await?;
    let (source,): (Uuid,) = sqlx::query_as(
        "INSERT INTO project_stat_sources (project_id, platform, game_id, name, url) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (project_id, platform) DO UPDATE SET name = $4, url = $5, error = NULL RETURNING id",
    )
    .bind(id)
    .bind(&platform)
    .bind(game.id)
    .bind(&game.name)
    .bind(&game.url)
    .fetch_one(&mut *tx)
    .await?;
    if let Some(key) = key {
        let sealed = key
            .zip(app.secrets.as_ref())
            .map(|(key, secrets)| secrets.seal(source, &key));
        // The mark of the sales belongs to the owner of the key.
        sqlx::query(
            "UPDATE project_stat_sources SET key_sealed = $2, sales_mark = '0' WHERE id = $1",
        )
        .bind(source)
        .bind(sealed)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    // The history of a game may take minutes; the page hears of it from the stream of changes.
    let collector = app.clone();
    tokio::spawn(async move {
        if let Err(error) = collect(&collector, source).await {
            tracing::error!(%error, "collecting statistics");
        }
    });
    Ok(Json(json!({
        "sources": load(&app, id,None).await?,
        "keysAllowed": app.secrets.is_some(),
    })))
}

/// Disconnects the platform: its key and the collected numbers go too.
pub async fn remove(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id, platform)): P<(String, Uuid, String)>,
) -> R<StatusCode> {
    project(&app, &viewer, &slug, id).await?;
    let done =
        sqlx::query("DELETE FROM project_stat_sources WHERE project_id = $1 AND platform = $2")
            .bind(id)
            .bind(platform)
            .execute(&app.pool)
            .await?;
    if done.rows_affected() == 0 {
        return Err(E::NotFound(MISSING));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_is_a_link_or_a_number() {
        let steam = |text| game_number("steam", text);
        assert_eq!(steam(" 413150 "), Some(413150));
        assert_eq!(
            steam("https://store.steampowered.com/app/413150/Stardew_Valley/?l=russian"),
            Some(413150)
        );
        assert_eq!(
            steam("https://store.steampowered.com/app/413150?l=russian"),
            Some(413150)
        );
        assert_eq!(steam("https://store.steampowered.com/app/"), None);
        assert_eq!(steam("https://www.roblox.com/games/920587237"), None);
        assert_eq!(steam(""), None);
        assert_eq!(steam("-5"), None);
        assert_eq!(
            game_number(
                "roblox",
                "https://www.roblox.com/ru/games/920587237/Adopt-Me"
            ),
            Some(920587237)
        );
    }

    #[test]
    fn followers_are_those_of_the_community_page() {
        let xml = "<memberList><groupDetails><memberCount>10</memberCount></groupDetails>
            <memberCount>12</memberCount><totalPages>1</totalPages></memberList>";
        assert_eq!(followers(xml), Some(12.0));
        assert_eq!(followers("<html></html>"), None);
    }

    #[test]
    fn sales_are_of_this_game_and_purchases_inside_are_not_copies() {
        let results = json!([
            {"line_item_type": "Package", "primary_appid": 7, "net_units_sold": 3, "net_sales_usd": "29.9700"},
            {"line_item_type": "Package", "primary_appid": 7, "net_units_sold": "-1", "net_sales_usd": "-9.9900"},
            {"line_item_type": "MicroTxn", "appid": 7, "net_units_sold": 5, "net_sales_usd": "5.0000"},
            {"line_item_type": "Package", "primary_appid": 8, "net_units_sold": 9, "net_sales_usd": "90.0000"},
        ]);
        let (units, revenue) = sales(&results, 7);
        assert_eq!(units, 2.0);
        assert!((revenue - 24.98).abs() < 1e-9);
        assert_eq!(sales(&Value::Null, 7), (0.0, 0.0));
    }

    #[test]
    fn rating_needs_marks() {
        assert_eq!(rating(9.0, 1.0), Some(90.0));
        assert_eq!(rating(2.0, 1.0), Some(66.7));
        assert_eq!(rating(0.0, 0.0), None);
    }
}
