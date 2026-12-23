//! Steamworks UTM Analytics breakdown, limited to links issued by this project.
use crate::{
    App, E, J, P, R,
    auth::{Viewer, access},
};
use axum::{Json, extract::State};
use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Deserialize)]
pub struct Report {
    pub start: NaiveDate,
    pub end: NaiveDate,
    csv: String,
}

const BAD: &str =
    "Upload a Steam UTM Analytics table with tags, visits, wishlist additions and purchases.";
type Key = (String, String, String);
fn count(text: &str) -> R<i64> {
    let bad = || E::Bad("Check the numbers in the Steam report.");
    let mut groups = text.split([',', ' ', '\u{a0}', '\u{202f}']);
    let mut digits = groups.next().unwrap_or_default().to_owned();
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(bad());
    }
    for (index, group) in groups.enumerate() {
        if (index == 0 && digits.len() > 3)
            || group.len() != 3
            || !group.bytes().all(|b| b.is_ascii_digit())
        {
            return Err(bad());
        }
        digits.push_str(group);
    }
    digits.parse::<i32>().map(i64::from).map_err(|_| bad())
}

fn parse(csv: &str, campaign: &str) -> R<HashMap<Key, [i64; 4]>> {
    let raw = csv.trim_start_matches('\u{feff}').trim();
    let header = raw
        .lines()
        .find(|line| {
            let lower = line.to_lowercase();
            lower.contains("campaign") || lower.contains("кампания")
        })
        .ok_or(E::Bad(BAD))?;
    let raw = &raw[raw.find(header).ok_or(E::Bad(BAD))?..];
    let delimiter = (*b",;\t")
        .into_iter()
        .max_by_key(|sep| header.bytes().filter(|b| b == sep).count())
        .unwrap();
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(delimiter)
        .trim(csv::Trim::All)
        .from_reader(raw.as_bytes());
    let fields: Vec<_> = reader
        .headers()
        .map_err(|_| E::Bad(BAD))?
        .iter()
        .map(|s| {
            s.to_lowercase()
                .chars()
                .filter(|c| c.is_alphanumeric())
                .collect::<String>()
        })
        .collect();
    let col = |names: &[&str]| {
        fields
            .iter()
            .position(|f| names.contains(&f.as_str()))
            .ok_or(E::Bad(BAD))
    };
    let source = col(&["source", "utmsource", "источник"])?;
    let medium = col(&["medium", "utmmedium", "канал"])?;
    let content = col(&["content", "utmcontent", "содержание", "контент"])?;
    let tag = col(&["campaign", "utmcampaign", "кампания"])?;
    let metrics = [
        col(&["totalvisits", "visits", "всегопосещений", "всеговизитов"])?,
        col(&[
            "trackedvisits",
            "отслеживаемыепосещения",
            "отслеженныепосещения",
        ])?,
        col(&[
            "wishlists",
            "wishlistadds",
            "wishlistadditions",
            "wishlist",
            "добавлениявсписокжелаемого",
            "добавлениявжелаемое",
        ])?,
        col(&["purchases", "покупки"])?,
    ];
    let mut rows = HashMap::new();
    for record in reader.records() {
        let r = record.map_err(|_| E::Bad(BAD))?;
        if &r[tag] != campaign {
            continue;
        }
        let key = (
            r[source].to_lowercase(),
            r[medium].to_lowercase(),
            r[content].to_lowercase(),
        );
        let mut values = [0; 4];
        for (i, column) in metrics.iter().enumerate() {
            values[i] = count(&r[*column])?;
        }
        if rows.insert(key, values).is_some() {
            return Err(E::Bad(
                "The report has repeated tags. Choose a summary for one period.",
            ));
        }
    }
    Ok(rows)
}

pub async fn import(
    viewer: Viewer,
    State(app): State<App>,
    P((slug, project)): P<(String, Uuid)>,
    J(input): J<Report>,
) -> R<Json<Value>> {
    let ws = access(&app, &viewer, &slug).await?;
    ws.owner()?;
    if input.start > input.end {
        return Err(E::Bad("The period must start no later than it ends."));
    }
    let (source, game): (Uuid, i64) = sqlx::query_as(
        "SELECT s.id,s.game_id FROM project_stat_sources s JOIN projects p
         ON p.id=s.project_id
         WHERE s.project_id=$1 AND p.workspace_id=$2 AND s.platform='steam'
         AND 'steam'=ANY(p.platforms)",
    )
    .bind(project)
    .bind(ws.id)
    .fetch_optional(&app.pool)
    .await?
    .ok_or(E::Conflict("Connect Steam in the project first."))?;
    let mut parsed = parse(&input.csv, &format!("domovoi-{game}"))?;
    type Target = (String, String, Uuid, String, Option<Uuid>, Option<String>);
    let targets: Vec<Target> = sqlx::query_as(
        "SELECT b.platform,'video',b.id,concat_ws(' · ',COALESCE(c.name,b.platform),
         COALESCE(b.language,NULLIF(c.language,''))),c.id,i.title
         FROM video_posts b JOIN issues i ON i.id=b.issue_id LEFT JOIN youtube_channels c
         ON c.id=b.channel_id
         WHERE i.project_id=$1
         UNION ALL SELECT 'youtube','profile',id,
         concat_ws(' · ',name,NULLIF(language,'')),id,NULL FROM youtube_channels
         WHERE workspace_id=$2
         UNION ALL SELECT x,'profile',$1,x,NULL,NULL
         FROM unnest(ARRAY['tiktok','instagram']) AS x",
    )
    .bind(project)
    .bind(ws.id)
    .fetch_all(&app.pool)
    .await?;
    let mut rows: Vec<Value> = Vec::new();
    for (platform, medium, id, name, channel_id, title) in targets {
        if let Some([visits, tracked, wishlists, purchases]) =
            parsed.remove(&(platform.clone(), medium.clone(), id.to_string()))
        {
            rows.push(json!({"platform":platform,"channelId":channel_id,"channel":name,"postId":(medium=="video").then_some(id),
                "title":title,"visits":visits,"tracked":tracked,"wishlists":wishlists,"purchases":purchases}));
        }
    }
    if rows.is_empty() {
        return Err(E::Bad(
            "The report has no Domovoi links for this game. The previous data is kept.",
        ));
    }
    sqlx::query(
        "INSERT INTO steam_utm(source_id,start_day,end_day,rows) VALUES ($1,$2,$3,$4)
         ON CONFLICT(source_id) DO UPDATE
         SET start_day=$2,end_day=$3,rows=$4,imported_at=now()",
    )
    .bind(source)
    .bind(input.start)
    .bind(input.end)
    .bind(json!(rows))
    .execute(&app.pool)
    .await?;
    sqlx::query("SELECT pg_notify('changes',$1)")
        .bind(ws.id.to_string())
        .execute(&app.pool)
        .await?;
    Ok(Json(json!({"matched":rows.len()})))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn steam_breakdown() {
        let head = "\u{feff}UTM Source,UTM Medium,UTM Campaign,UTM Content,Total Visits,Tracked Visits,Wishlists,Purchases\r\n";
        let line = "youtube,video,domovoi-7,abc,\"1,000\",42,5,2\r\n";
        let rows = parse(
            &format!("{head}{line}store,profile,other,xyz,0,0,0,0"),
            "domovoi-7",
        )
        .unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows.values().next(), Some(&[1000, 42, 5, 2]));
        assert!(parse(&format!("{head}{line}{line}"), "domovoi-7").is_err());
        assert!(
            parse(
                &format!("{head}youtube,video,domovoi-7,abc,1,-1,0,0"),
                "domovoi-7"
            )
            .is_err()
        );
        assert!(parse("wrong,data", "x").is_err());
        assert_eq!(
            parse(&format!("Steam UTM Analytics\n\n{head}{line}"), "domovoi-7").unwrap(),
            rows
        );
        assert!(count("1,2").is_err());
        assert!(count("-1").is_err());
        assert_eq!(count("1 000 002").unwrap(), 1_000_002);
    }
}
