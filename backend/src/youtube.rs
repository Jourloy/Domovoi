//! Read-only Google authorizations are separate from sign-in. Only the connecting user can
//! browse uploads and read Analytics. The workspace shares the publication plan.
use crate::{
    App, E, J, P, Q, R,
    auth::{Viewer, access, invite_token, sha256_hex},
    secrets::Secrets,
    stats, videos,
};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, NaiveDate, Utc};
use reqwest::{RequestBuilder, Url};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::FromRow;
use uuid::Uuid;

const NOT_CONFIGURED: &str = "YouTube needs OAuth keys and an encryption key on the server.";
const API_ERROR: &str = "YouTube returned no data. Check the access to the channel and try again.";
const SCOPE: &str = "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly";

pub struct Config {
    client: String,
    secret: String,
    redirect: String,
    pub token_host: String,
    pub data: String,
    pub reports: String,
}

impl Config {
    pub fn new(client: String, secret: String, redirect: String) -> Self {
        Self {
            client,
            secret,
            redirect,
            token_host: "https://oauth2.googleapis.com".into(),
            data: "https://www.googleapis.com/youtube/v3".into(),
            reports: "https://youtubeanalytics.googleapis.com/v2/reports".into(),
        }
    }
}
fn config(app: &App) -> R<(&Config, &Secrets)> {
    app.youtube
        .as_deref()
        .zip(app.secrets.as_deref())
        .ok_or(E::Conflict(NOT_CONFIGURED))
}

// Do not log request errors or API response bodies: they may hold credentials.
async fn read(request: RequestBuilder) -> R<Value> {
    let reply = request.send().await.map_err(|_| E::Conflict(API_ERROR))?;
    if !reply.status().is_success() {
        return Err(E::Conflict(API_ERROR));
    }
    reply.json().await.map_err(|_| E::Conflict(API_ERROR))
}

async fn token(app: &App, cfg: &Config, fields: &[(&str, &str)]) -> R<Value> {
    let mut form = vec![
        ("client_id", cfg.client.as_str()),
        ("client_secret", cfg.secret.as_str()),
    ];
    form.extend_from_slice(fields);
    read(
        app.http
            .post(format!("{}/token", cfg.token_host))
            .form(&form),
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Start {
    project_id: Option<Uuid>,
}

pub async fn start(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    Q(input): Q<Start>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let (cfg, _) = config(&app)?;
    let state = invite_token();
    sqlx::query("DELETE FROM youtube_oauth WHERE expires_at < now()")
        .execute(&app.pool)
        .await?;
    sqlx::query(
        "INSERT INTO youtube_oauth (state_hash,workspace_id,user_id,project_id)
        SELECT $1,$2,$3,$4 WHERE $4::uuid IS NULL OR EXISTS
        (SELECT FROM projects WHERE id=$4 AND workspace_id=$2) RETURNING user_id",
    )
    .bind(sha256_hex(&state))
    .bind(ws.id)
    .bind(viewer.id)
    .bind(input.project_id)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::Bad("Choose a project of this workspace."))?;
    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    url.query_pairs_mut().extend_pairs([
        ("client_id", cfg.client.as_str()),
        ("redirect_uri", cfg.redirect.as_str()),
        ("response_type", "code"),
        ("access_type", "offline"),
        ("prompt", "select_account consent"),
        ("scope", SCOPE),
        ("state", &state),
    ]);
    Ok(Json(json!({"url":url.as_str(),"state":state})))
}

#[derive(Deserialize)]
pub struct Grant {
    state: String,
    code: String,
}

pub async fn connect(
    viewer: Viewer,
    State(app): State<App>,
    P(slug): P<String>,
    J(grant): J<Grant>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let (cfg, secrets) = config(&app)?;
    let project: Option<Uuid> = sqlx::query_scalar(
        "DELETE FROM youtube_oauth WHERE state_hash=$1 AND workspace_id=$2 AND user_id=$3
         AND expires_at>now() RETURNING project_id",
    )
    .bind(sha256_hex(&grant.state))
    .bind(ws.id)
    .bind(viewer.id)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::Bad(
        "The time to connect has run out. Connect the channel again.",
    ))?;
    let tokens = token(
        &app,
        cfg,
        &[
            ("grant_type", "authorization_code"),
            ("code", &grant.code),
            ("redirect_uri", &cfg.redirect),
        ],
    )
    .await?;
    let refresh = tokens["refresh_token"].as_str().ok_or(E::Conflict(
        "Google did not give lasting access. Connect the channel again.",
    ))?;
    let bearer = tokens["access_token"]
        .as_str()
        .ok_or(E::Conflict(API_ERROR))?;
    let scope = tokens["scope"].as_str().unwrap_or_default();
    if !SCOPE
        .split_whitespace()
        .all(|s| scope.split_whitespace().any(|allowed| s == allowed))
    {
        return Err(E::Conflict(
            "Connecting needs access to the channel and to YouTube statistics.",
        ));
    }
    let channels = read(
        app.http
            .get(format!("{}/channels", cfg.data))
            .bearer_auth(bearer)
            .query(&[("part", "snippet,contentDetails"), ("mine", "true")]),
    )
    .await?;
    let c = &channels["items"][0];
    let external = c["id"]
        .as_str()
        .ok_or(E::Bad("This account has no YouTube channel."))?;
    let name = c["snippet"]["title"]
        .as_str()
        .ok_or(E::Conflict(API_ERROR))?;
    let playlist = c["contentDetails"]["relatedPlaylists"]["uploads"]
        .as_str()
        .ok_or(E::Conflict(API_ERROR))?;
    let mut tx = app.pool.begin().await?;
    let id = sqlx::query_scalar::<_, Uuid>(
        "INSERT INTO youtube_channels(workspace_id,user_id,external_id,name,playlist,
         refresh_sealed,project_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (workspace_id,external_id) DO UPDATE
         SET name=$4,playlist=$5,refresh_sealed=$6,error=NULL,attempted_at=NULL,archive_at=NULL,
             project_id=$7
         WHERE youtube_channels.user_id=$2 RETURNING id",
    )
    .bind(ws.id)
    .bind(viewer.id)
    .bind(external)
    .bind(name)
    .bind(playlist)
    .bind(secrets.seal(ws.id, refresh))
    .bind(project)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(E::Conflict(
        "Another owner has already connected this channel.",
    ))?;
    if let Some(project) = project {
        videos::ensure_workflow(&mut tx, project, id).await?;
    }
    tx.commit().await?;
    enqueue(app, id);
    Ok(Json(json!({"id":id})))
}

pub async fn list(viewer: Viewer, State(app): State<App>, P(slug): P<String>) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let channels: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('id',id,'name',name,'language',language,
         'projectId',project_id,'mine',user_id=$2,'externalId',external_id,'collectedAt',collected_at,'error',error)
         FROM youtube_channels WHERE workspace_id=$1 ORDER BY lower(name),id",
    )
    .bind(ws.id)
    .bind(viewer.id)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(
        json!({"channels":channels,"configured":config(&app).is_ok()}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Edit {
    language: String,
    #[serde(default, deserialize_with = "crate::present")]
    project_id: Option<Option<Uuid>>,
}
pub async fn edit(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Edit>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let lang = input.language.trim();
    if lang.chars().count() > 40 {
        return Err(E::Bad("The language takes up to 40 characters."));
    }
    let mut tx = app.pool.begin().await?;
    if let Some(project) = input.project_id.flatten() {
        sqlx::query("SELECT FROM projects WHERE id=$1 AND workspace_id=$2")
            .bind(project)
            .bind(ws.id)
            .fetch_one(&mut *tx)
            .await?;
        videos::ensure_workflow(&mut tx, project, id).await?;
    }
    sqlx::query(
        "UPDATE youtube_channels SET language=$4, project_id=CASE WHEN $6 THEN $5 ELSE project_id END,
            archive_at=CASE WHEN NOT $6 THEN archive_at END,
            attempted_at=CASE WHEN NOT $6 THEN attempted_at END
         WHERE id=$1 AND workspace_id=$2 AND user_id=$3 RETURNING id",
    )
    .bind(id)
    .bind(ws.id)
    .bind(viewer.id)
    .bind(lang)
    .bind(input.project_id.flatten())
    .bind(input.project_id.is_some())
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    if input.project_id.is_some() {
        enqueue(app, id);
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn disconnect(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let sealed: Vec<u8> = sqlx::query_scalar(
        "DELETE FROM youtube_channels WHERE id=$1 AND workspace_id=$2 AND user_id=$3
         RETURNING refresh_sealed",
    )
    .bind(id)
    .bind(ws.id)
    .bind(viewer.id)
    .fetch_one(&app.pool)
    .await?;
    if let Ok((cfg, secrets)) = config(&app)
        && let Some(refresh) = secrets.open(ws.id, &sealed)
    {
        let _ = app
            .http
            .post(format!("{}/revoke", cfg.token_host))
            .form(&[("token", refresh)])
            .send()
            .await;
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn uploads(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    Q(filter): Q<Start>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.human()?;
    let uploads: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('id',u.video_id,'title',u.title,'publishedAt',
         u.published_at,'scheduledAt',u.scheduled_at,'selected',p.id IS NOT NULL)
         FROM youtube_uploads u JOIN youtube_channels c ON c.id=u.channel_id
         LEFT JOIN video_posts p ON p.channel_id=u.channel_id AND p.youtube_id=u.video_id
         LEFT JOIN videos v ON v.issue_id=p.issue_id LEFT JOIN issues i ON i.id=p.issue_id
         WHERE c.workspace_id=$1 AND c.user_id=$2 AND c.id=$3
           AND (p.id IS NULL OR (v.imported AND i.project_id=$4))
           AND (u.published_at IS NOT NULL OR $4::uuid IS NOT NULL)
         ORDER BY COALESCE(u.published_at,u.scheduled_at) DESC,u.video_id",
    )
    .bind(ws.id)
    .bind(viewer.id)
    .bind(id)
    .bind(filter.project_id)
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"uploads":uploads})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Selection {
    project_id: Uuid,
    add: Vec<String>,
    remove: Vec<String>,
}

/// Apply only the edited rows. A stale selection cannot delete a workflow or another project's uploads.
pub async fn select_uploads(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
    J(input): J<Selection>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    let mut tx = app.pool.begin().await?;
    let project = input.project_id;
    sqlx::query(
        "SELECT FROM youtube_channels c JOIN projects p ON p.workspace_id=c.workspace_id
                 WHERE c.workspace_id=$1 AND c.user_id=$2 AND c.id=$3 AND p.id=$4 FOR UPDATE OF c",
    )
    .bind(ws.id)
    .bind(viewer.id)
    .bind(id)
    .bind(project)
    .fetch_one(&mut *tx)
    .await?;
    let remove: Vec<Uuid> = sqlx::query_scalar(
        "SELECT v.issue_id FROM video_posts b JOIN videos v ON v.issue_id=b.issue_id
         JOIN issues i ON i.id=v.issue_id WHERE b.channel_id=$1 AND b.youtube_id=ANY($2)
         AND i.project_id=$3 AND v.imported FOR UPDATE OF v",
    )
    .bind(id)
    .bind(&input.remove)
    .bind(project)
    .fetch_all(&mut *tx)
    .await?;
    let add: Vec<videos::Upload> = sqlx::query_as(
        "SELECT video_id,title,published_at,scheduled_at FROM youtube_uploads u
         WHERE channel_id=$1 AND video_id=ANY($2) AND NOT EXISTS
         (SELECT FROM video_posts b WHERE b.channel_id=$1 AND b.youtube_id=u.video_id)",
    )
    .bind(id)
    .bind(&input.add)
    .fetch_all(&mut *tx)
    .await?;
    if add.len() != input.add.len() || remove.len() != input.remove.len() {
        return Err(E::Conflict(
            "The list of videos has changed. Open it again.",
        ));
    }
    if !remove.is_empty() {
        videos::exclude_uploads(&mut tx, &remove).await?;
        sqlx::query("DELETE FROM issues WHERE id=ANY($1)")
            .bind(&remove)
            .execute(&mut *tx)
            .await?;
    }
    if !add.is_empty() {
        videos::ensure_workflow(&mut tx, project, id).await?;
        sqlx::query("DELETE FROM youtube_exclusions WHERE project_id=$1 AND video_id=ANY($2)")
            .bind(project)
            .bind(&input.add)
            .execute(&mut *tx)
            .await?;
        for upload in &add {
            videos::import_upload(&mut tx, ws.id, viewer.id, project, id, upload).await?;
        }
        sqlx::query("UPDATE youtube_channels SET attempted_at=NULL WHERE id=$1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    if !remove.is_empty() {
        tokio::spawn(crate::storage::sweep(app.clone()));
    }
    if !add.is_empty() {
        enqueue(app, id);
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn analytics(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<Json<Value>> {
    let platforms = stats::project(&app, &viewer, &slug, id).await?;
    let posts: Vec<Value> = sqlx::query_scalar(
        "SELECT jsonb_build_object('id',p.id,'identifier',t.key||'-'||i.number,'name',
         i.title,
         'platform',p.platform,'publishedAt',p.published_at,'channelId',c.id,'channel',
         c.name,'language',COALESCE(p.language,NULLIF(c.language,''),v.language),
         'metrics',u.metrics,'refreshedAt',u.refreshed_at,'url',p.url)
         FROM video_posts p JOIN issues i ON i.id=p.issue_id JOIN workspaces t ON t.id = i.workspace_id
         JOIN videos v ON v.issue_id=i.id
         LEFT JOIN youtube_channels c ON c.id=p.channel_id
         LEFT JOIN youtube_uploads u ON c.user_id=$2 AND u.channel_id=c.id
         AND p.youtube_id=u.video_id
         WHERE i.project_id=$1
         ORDER BY p.published_at DESC NULLS LAST,i.number DESC,p.platform,c.name",
    )
    .bind(id)
    .bind(viewer.id)
    .fetch_all(&app.pool)
    .await?;
    let utm: Option<Value> = if platforms.iter().any(|p| p == "steam") {
        sqlx::query_scalar(
            "SELECT jsonb_build_object('start',r.start_day,'end',r.end_day,'importedAt',
             r.imported_at,'rows',r.rows)
             FROM steam_utm r JOIN project_stat_sources s ON s.id=r.source_id
             WHERE s.project_id=$1 AND s.platform='steam'",
        )
        .bind(id)
        .fetch_optional(&app.pool)
        .await?
    } else {
        None
    };
    Ok(Json(json!({"posts":posts,"utm":utm})))
}

#[derive(FromRow)]
struct Channel {
    id: Uuid,
    workspace_id: Uuid,
    playlist: String,
    archive_at: Option<DateTime<Utc>>,
    user_id: Uuid,
    project_id: Option<Uuid>,
    refresh_sealed: Vec<u8>,
    external_id: String,
}

fn timestamp(value: &Value) -> Option<DateTime<Utc>> {
    value.as_str()?.parse().ok()
}

// Before the first Analytics report there is no creatorContentType. Use the
// uploaded frame, not the always-landscape thumbnail, for the initial estimate.
fn video_format(item: &Value) -> &'static str {
    if item["liveStreamingDetails"].is_object()
        || matches!(
            item["snippet"]["liveBroadcastContent"].as_str(),
            Some("upcoming" | "live")
        )
    {
        return "stream";
    }
    let file = &item["fileDetails"];
    let stream = &file["videoStreams"][0];
    let (Some(width), Some(height)) = (
        stream["widthPixels"].as_u64(),
        stream["heightPixels"].as_u64(),
    ) else {
        return "video";
    };
    let vertical = match stream["rotation"].as_str() {
        Some("clockwise" | "counterClockwise") => width >= height,
        _ => height >= width,
    };
    let millis = file["durationMs"]
        .as_str()
        .and_then(|v| v.parse::<u64>().ok());
    let limit = if item["snippet"]["publishedAt"]
        .as_str()
        .is_some_and(|date| date < "2024-10-15")
    {
        60_000
    } else {
        180_000
    };
    if vertical && millis.is_some_and(|n| n > 0 && n <= limit) {
        "short"
    } else {
        "video"
    }
}

fn upload(item: &Value) -> Option<videos::Upload> {
    let snippet = &item["snippet"];
    let status = &item["status"];
    let live = &item["liveStreamingDetails"];
    let public = match status["privacyStatus"].as_str()? {
        "public" => true,
        "private" => false,
        _ => return None,
    };
    let actual = timestamp(&live["actualStartTime"]);
    let scheduled = timestamp(&status["publishAt"]);
    let upcoming = actual.is_none()
        && (snippet["liveBroadcastContent"] == "upcoming" || (!public && scheduled.is_some()));
    let (published_at, scheduled_at) = if upcoming {
        (
            None,
            Some(timestamp(&live["scheduledStartTime"]).or(scheduled)?),
        )
    } else if public {
        (
            Some(actual.or_else(|| timestamp(&snippet["publishedAt"]))?),
            None,
        )
    } else {
        return None;
    };
    Some(videos::Upload {
        video_id: item["id"].as_str()?.to_owned(),
        title: snippet["title"].as_str()?.to_owned(),
        published_at,
        scheduled_at,
    })
}

async fn catalog(app: &App, c: &Channel, cfg: &Config, bearer: &str) -> R<()> {
    let full = c
        .archive_at
        .is_none_or(|last| last < Utc::now() - chrono::Duration::days(1));
    let mut ids: Vec<String> = sqlx::query_scalar(
        "SELECT video_id FROM youtube_uploads WHERE channel_id=$1 AND scheduled_at IS NOT NULL",
    )
    .bind(c.id)
    .fetch_all(&app.pool)
    .await?;
    // Upcoming broadcasts need not be in the uploads playlist. A channel can
    // have live streaming disabled while its ordinary videos remain readable.
    for (source, filter) in [
        ("playlistItems", ("playlistId", c.playlist.as_str())),
        ("liveBroadcasts", ("broadcastStatus", "upcoming")),
        ("liveBroadcasts", ("broadcastStatus", "active")),
    ] {
        let mut next = String::new();
        loop {
            let mut req = app
                .http
                .get(format!("{}/{source}", cfg.data))
                .bearer_auth(bearer)
                .query(&[
                    filter,
                    ("maxResults", "50"),
                    (
                        "part",
                        if source == "playlistItems" {
                            "contentDetails"
                        } else {
                            "id"
                        },
                    ),
                ]);
            if !next.is_empty() {
                req = req.query(&[("pageToken", &next)]);
            }
            let page = match read(req).await {
                Ok(page) => page,
                Err(_) if source == "liveBroadcasts" => break,
                Err(e) => return Err(e),
            };
            let items = page["items"].as_array().ok_or(E::Conflict(API_ERROR))?;
            for item in items {
                let id = if source == "playlistItems" {
                    &item["contentDetails"]["videoId"]
                } else {
                    &item["id"]
                };
                if let Some(id) = id.as_str() {
                    ids.push(id.to_owned());
                }
            }
            let Some(token) = page["nextPageToken"].as_str() else {
                break;
            };
            if !full && source == "playlistItems" {
                break;
            }
            next = token.to_owned();
        }
    }
    let mut seen = std::collections::HashSet::new();
    ids.retain(|id| seen.insert(id.clone()));
    let mut kept = Vec::new();
    for batch in ids.chunks(50) {
        let page = read(
            app.http.get(format!("{}/videos", cfg.data)).bearer_auth(bearer).query(&[
                ("part", "snippet,status,liveStreamingDetails,fileDetails"),
                ("id", &batch.join(",")),
                ("fields", concat!(
                    "items(id,snippet(title,channelId,publishedAt,liveBroadcastContent),",
                    "status(privacyStatus,publishAt),liveStreamingDetails(actualStartTime,scheduledStartTime),",
                    "fileDetails(durationMs,videoStreams(widthPixels,heightPixels,rotation)))",
                )),
            ])
        ).await?;
        let items = page["items"].as_array().ok_or(E::Conflict(API_ERROR))?;
        let mut tx = app.pool.begin().await?;
        sqlx::query(
            "SELECT FROM youtube_channels WHERE id=$1 AND project_id IS NOT DISTINCT FROM $2 FOR UPDATE",
        )
        .bind(c.id)
        .bind(c.project_id)
        .fetch_one(&mut *tx)
        .await?;
        let linked: Vec<String> = sqlx::query_scalar(
            "SELECT youtube_id FROM video_posts WHERE channel_id=$1 AND youtube_id=ANY($2)",
        )
        .bind(c.id)
        .bind(batch)
        .fetch_all(&mut *tx)
        .await?;
        let excluded: Vec<String> = sqlx::query_scalar(
            "SELECT video_id FROM youtube_exclusions WHERE project_id=$1 AND video_id=ANY($2)",
        )
        .bind(c.project_id)
        .bind(batch)
        .fetch_all(&mut *tx)
        .await?;
        for item in items {
            if item["snippet"]["channelId"] != c.external_id {
                continue;
            }
            let Some(info) = upload(item) else { continue };
            kept.push(info.video_id.clone());
            let saved = sqlx::query(
                "INSERT INTO youtube_uploads AS u(channel_id,video_id,title,published_at,scheduled_at,format)
                 VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (channel_id,video_id) DO UPDATE
                 SET title=$3,published_at=$4,scheduled_at=$5,format=$6
                 WHERE (u.title,u.published_at,u.scheduled_at,u.format) IS DISTINCT FROM ($3,$4,$5,$6)",
            )
            .bind(c.id)
            .bind(&info.video_id)
            .bind(&info.title)
            .bind(info.published_at)
            .bind(info.scheduled_at)
            .bind(video_format(item))
            .execute(&mut *tx).await?;
            // Existing links follow YouTube in either mode. Only an unlinked upload
            // on an automatic channel may match a title or create a new entry.
            let target = c
                .project_id
                .filter(|_| !linked.contains(&info.video_id) && !excluded.contains(&info.video_id));
            if target.is_some() || saved.rows_affected() != 0 {
                videos::sync_upload(&mut tx, c.workspace_id, c.user_id, target, c.id, &info)
                    .await?;
            }
        }
        tx.commit().await?;
    }
    let mut tx = app.pool.begin().await?;
    // Removing a schedule clears the calendar slot but keeps the task and its discussion.
    sqlx::query(
        "UPDATE videos v SET publish_at=NULL FROM video_posts b JOIN youtube_uploads u
        ON u.channel_id=b.channel_id AND u.video_id=b.youtube_id
        WHERE v.issue_id=b.issue_id AND u.channel_id=$1 AND u.scheduled_at IS NOT NULL
        AND u.video_id<>ALL($2) AND v.publish_at=u.scheduled_at",
    )
    .bind(c.id)
    .bind(&kept)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "DELETE FROM youtube_uploads WHERE channel_id=$1 AND video_id<>ALL($2)
                 AND ($3 OR video_id=ANY($4))",
    )
    .bind(c.id)
    .bind(kept)
    .bind(full)
    .bind(ids)
    .execute(&mut *tx)
    .await?;
    if full {
        sqlx::query("UPDATE youtube_channels SET archive_at=now() WHERE id=$1")
            .bind(c.id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

fn daily_rows(data: &Value) -> (Vec<Value>, Option<&'static str>) {
    let mut days = std::collections::BTreeMap::new();
    let mut format = None;
    for row in data["rows"].as_array().into_iter().flatten() {
        let Some(day) = row[0].as_str() else { continue };
        format = match row[1].as_str() {
            Some("SHORTS") => Some("short"),
            Some("LIVE_STREAM") => Some("stream"),
            Some("VIDEO_ON_DEMAND") if format.is_none() => Some("video"),
            _ => format,
        };
        let totals = days.entry(day).or_insert([0_i64; 6]);
        for (index, total) in totals.iter_mut().enumerate() {
            *total += row[index + 2].as_i64().unwrap_or_default();
        }
    }
    (
        days.into_iter()
            .map(|(day, [a, b, c, d, e, f])| json!([day, a, b, c, d, e, f]))
            .collect(),
        format,
    )
}

async fn pull(app: &App, c: &Channel) -> R<()> {
    let (cfg, secrets) = config(app)?;
    let refresh = secrets
        .open(c.workspace_id, &c.refresh_sealed)
        .ok_or(E::Conflict(API_ERROR))?;
    let tokens = token(
        app,
        cfg,
        &[("grant_type", "refresh_token"), ("refresh_token", &refresh)],
    )
    .await?;
    let bearer = tokens["access_token"]
        .as_str()
        .ok_or(E::Conflict(API_ERROR))?;
    catalog(app, c, cfg, bearer).await?;
    // Bound the Analytics backlog so a large archive cannot hold up the next channel.
    let linked: Vec<(String, NaiveDate)> = sqlx::query_as(
        "SELECT u.video_id,(u.published_at AT TIME ZONE 'America/Los_Angeles')::date
         FROM youtube_uploads u JOIN video_posts p ON p.channel_id=u.channel_id
         AND p.youtube_id=u.video_id
         WHERE u.channel_id=$1 AND u.published_at IS NOT NULL AND (u.refreshed_at IS NULL OR u.refreshed_at < now() -
         CASE WHEN u.published_at>now()-interval '30 days' THEN interval '55 minutes' ELSE
         interval '23 hours' END)
         ORDER BY u.refreshed_at NULLS FIRST,u.published_at DESC LIMIT 50",
    )
    .bind(c.id)
    .fetch_all(&app.pool)
    .await?;
    for (video, start) in linked {
        let end = Utc::now().date_naive().to_string();
        let data = read(app.http.get(&cfg.reports).bearer_auth(bearer).query(&[
            ("ids", format!("channel=={}", c.external_id)),
            ("startDate", start.to_string()),
            ("endDate", end),
            (
                "metrics",
                "views,likes,comments,shares,estimatedMinutesWatched,subscribersGained".into(),
            ),
            ("dimensions", "day,creatorContentType".into()),
            ("filters", format!("video=={video}")),
            ("sort", "day".into()),
        ]))
        .await?;
        let (rows, format) = daily_rows(&data);
        sqlx::query(
            "UPDATE youtube_uploads SET metrics=$3,refreshed_at=now(),reported_format=COALESCE($4,reported_format)
             WHERE channel_id=$1 AND video_id=$2",
        )
        .bind(c.id)
        .bind(video)
        .bind(json!(rows))
        .bind(format)
        .execute(&app.pool)
        .await?;
    }
    Ok(())
}

pub async fn sync(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, id)): P<(String, Uuid)>,
) -> R<StatusCode> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    config(&app)?;
    sqlx::query(
        "UPDATE youtube_channels SET attempted_at=NULL,archive_at=NULL WHERE id=$1 AND workspace_id=$2
         AND user_id=$3 RETURNING id",
    )
    .bind(id)
    .bind(ws.id)
    .bind(viewer.id)
    .fetch_one(&app.pool)
    .await?;
    enqueue(app, id);
    Ok(StatusCode::NO_CONTENT)
}

pub fn enqueue(app: App, id: Uuid) {
    tokio::spawn(async move {
        if let Err(e) = collect(&app, id).await {
            tracing::error!(%e,"updating YouTube channel")
        }
    });
}

async fn collect(app: &App, id: Uuid) -> sqlx::Result<()> {
    let channel: Option<Channel> = sqlx::query_as(
        "UPDATE youtube_channels SET attempted_at=now() WHERE id=$1
         AND (attempted_at IS NULL OR attempted_at<now()-interval '5 minutes') RETURNING *",
    )
    .bind(id)
    .fetch_optional(&app.pool)
    .await?;
    let Some(c) = channel else { return Ok(()) };
    let failed = pull(app, &c).await.is_err();
    sqlx::query(
        "UPDATE youtube_channels
         SET error=$2,collected_at=CASE WHEN $2 IS NULL THEN now() ELSE collected_at END
         WHERE id=$1",
    )
    .bind(id)
    .bind(failed.then_some(API_ERROR))
    .execute(&app.pool)
    .await?;
    sqlx::query("SELECT pg_notify('changes',$1)")
        .bind(c.workspace_id.to_string())
        .execute(&app.pool)
        .await?;
    Ok(())
}
pub async fn collect_due(app: &App) {
    let result = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM youtube_channels
         WHERE attempted_at IS NULL OR attempted_at<now()-interval '5 minutes'",
    )
    .fetch_all(&app.pool)
    .await;
    match result {
        Ok(ids) => {
            for id in ids {
                if let Err(e) = collect(app, id).await {
                    tracing::error!(%e,"updating YouTube channel")
                }
            }
        }
        Err(e) => tracing::error!(%e,"loading YouTube channels"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_releases_and_scheduled_uploads_enter_the_project() {
        let mut item = json!({"id":"clip", "snippet":{"title":"First","publishedAt":"2026-03-01T22:00:00Z"},
            "status":{"privacyStatus":"private"}});
        assert!(upload(&item).is_none());
        item["status"]["publishAt"] = json!("2027-03-01T22:00:00Z");
        let plan = upload(&item).unwrap();
        assert!(plan.published_at.is_none());
        assert_eq!(plan.scheduled_at, timestamp(&item["status"]["publishAt"]));
        item["status"]["privacyStatus"] = json!("unlisted");
        assert!(upload(&item).is_none());
        item["status"] = json!({"privacyStatus":"public"});
        item["liveStreamingDetails"] = json!({"actualStartTime":"2026-03-03T10:00:00Z"});
        assert_eq!(video_format(&item), "stream");
        assert_eq!(
            upload(&item).unwrap().published_at,
            timestamp(&item["liveStreamingDetails"]["actualStartTime"])
        );
    }

    #[test]
    fn shorts_need_a_square_or_vertical_frame_and_a_short_runtime() {
        let mut item = json!({"snippet":{"publishedAt":"2026-01-03T00:00:00Z"},
            "fileDetails":{"durationMs":"180000","videoStreams":[{"widthPixels":1920,"heightPixels":1080}]}});
        assert_eq!(video_format(&item), "video");
        item["fileDetails"]["videoStreams"][0]["rotation"] = json!("clockwise");
        assert_eq!(video_format(&item), "short");
        item["fileDetails"]["durationMs"] = json!("180001");
        assert_eq!(video_format(&item), "video");
    }

    #[test]
    fn analytics_keeps_one_row_per_day_and_the_original_metric_columns() {
        let data = json!({"rows":[["2026-03-01","SHORTS",19,2,1,0,4,0],
            ["2026-03-01","UNSPECIFIED",1,0,0,1,1,0]]});
        let (rows, format) = daily_rows(&data);
        assert_eq!(format, Some("short"));
        assert_eq!(rows, [json!(["2026-03-01", 20, 2, 1, 1, 5, 0])]);
    }
}
