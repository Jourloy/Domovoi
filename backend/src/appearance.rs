//! A small portrait and a comment theme, shared once per person in the site's workspace response.
use crate::{App, E, J, R, auth::Viewer};
use axum::{Json, extract::State};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::io::Cursor;
use uuid::Uuid;

const PNG: &str = "data:image/png;base64,";
const SIDE: u32 = 96;
const BAD_IMAGE: E = E::Bad("Choose another file. The image must be a 96 × 96 pixel PNG.");

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Theme {
    Plain,
    Stars,
    Waves,
    Dawn,
}

#[derive(Serialize, Deserialize)]
pub struct Appearance {
    avatar: String,
    theme: Theme,
    animated: bool,
}

/// Only pixels cross between accounts. Discard metadata, extra chunks and trailing bytes.
fn portrait(value: &str) -> R<String> {
    if matches!(
        value,
        "auto" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8"
    ) {
        return Ok(value.to_owned());
    }
    let encoded = value
        .strip_prefix(PNG)
        .filter(|s| s.len() <= 65536)
        .ok_or(BAD_IMAGE)?;
    let bytes = STANDARD.decode(encoded).map_err(|_| BAD_IMAGE)?;
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_ignore_text_chunk(true);
    decoder.set_ignore_iccp_chunk(true);
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    if decoder.read_header_info().map_err(|_| BAD_IMAGE)?.size() != (SIDE, SIDE) {
        return Err(BAD_IMAGE);
    }
    let mut reader = decoder.read_info().map_err(|_| BAD_IMAGE)?;
    if reader.info().animation_control.is_some() {
        return Err(BAD_IMAGE);
    }
    let mut pixels = vec![0; reader.output_buffer_size().ok_or(BAD_IMAGE)?];
    let frame = reader.next_frame(&mut pixels).map_err(|_| BAD_IMAGE)?;
    reader.finish().map_err(|_| BAD_IMAGE)?;
    let mut clean = Vec::new();
    let mut encoder = png::Encoder::new(&mut clean, SIDE, SIDE);
    encoder.set_color(frame.color_type);
    encoder
        .write_header()
        .map_err(|_| E::Internal)?
        .write_image_data(&pixels)
        .map_err(|_| E::Internal)?;
    Ok(format!("{PNG}{}", STANDARD.encode(clean)))
}

pub async fn save(
    viewer: Viewer,
    State(app): State<App>,
    J(mut look): J<Appearance>,
) -> R<Json<Appearance>> {
    viewer.human()?;
    look.avatar = portrait(&look.avatar)?;
    sqlx::query("UPDATE users SET appearance = $2 WHERE id = $1")
        .bind(viewer.id)
        .bind(sqlx::types::Json(&look))
        .execute(&app.pool)
        .await?;
    Ok(Json(look))
}

pub async fn for_workspace(pool: &PgPool, workspace: Uuid) -> R<serde_json::Value> {
    Ok(sqlx::query_scalar(
        "SELECT COALESCE(jsonb_object_agg(u.id, u.appearance), '{}'::jsonb)
         FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = $1 AND u.appearance IS NOT NULL",
    )
    .bind(workspace)
    .fetch_one(pool)
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(side: u32) -> String {
        let mut bytes = Vec::new();
        let mut encoder = png::Encoder::new(&mut bytes, side, side);
        encoder.set_color(png::ColorType::Rgba);
        encoder
            .add_text_chunk("Comment".into(), "private".into())
            .unwrap();
        encoder
            .write_header()
            .unwrap()
            .write_image_data(&vec![128; (side * side * 4) as usize])
            .unwrap();
        format!("{PNG}{}", STANDARD.encode(bytes))
    }

    #[test]
    fn only_a_preset_or_a_clean_thumbnail() {
        for bad in [
            "9",
            "https://example.org",
            "data:image/svg+xml;base64,WA==",
            "data:image/png;base64,WA==",
            &image(97),
        ] {
            assert!(portrait(bad).is_err());
        }
        let upload = image(SIDE);
        let saved = portrait(&upload).unwrap();
        assert_ne!(saved, upload);
        assert_eq!(portrait(&saved).unwrap(), saved);
    }
}
