//! The S3 bucket. `videos/` holds the versions of videos, `attachments/` the files of issues. Both are private: files come in and go out by signed links, so the endpoint has to be the storage's public address.

use crate::{App, E, R};
use aws_sdk_s3::{
    Client,
    config::{BehaviorVersion, Credentials, Region},
    presigning::PresigningConfig,
    types::{
        AbortIncompleteMultipartUpload, BucketLifecycleConfiguration, CompletedMultipartUpload,
        CompletedPart, CorsConfiguration, CorsRule, ExpirationStatus, LifecycleRule,
        LifecycleRuleFilter,
    },
};
use sqlx::PgPool;
use std::{
    fmt::Debug,
    sync::LazyLock,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

/// `MINIO_BUCKET` and `MINIO_REGION` are for a storage from elsewhere.
pub static BUCKET: LazyLock<String> = LazyLock::new(|| setting("MINIO_BUCKET", "domovoi"));
static REGION: LazyLock<String> = LazyLock::new(|| setting("MINIO_REGION", "us-east-1"));

fn setting(name: &str, usual: &str) -> String {
    std::env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| usual.into())
}

/// S3 takes parts of 5 MB and more, only the last one may be smaller.
pub const PART_SIZE: i64 = 8 * 1024 * 1024;
/// Long enough to watch a video on an open page.
const LINK_LIFETIME: Duration = Duration::from_secs(12 * 60 * 60);
/// Links to one file signed within such a window are the same, so browsers find the file in their cache.
const LINK_WINDOW: Duration = Duration::from_secs(6 * 60 * 60);

pub fn client(endpoint: &str, access_key: &str, secret_key: &str) -> Client {
    Client::from_conf(
        aws_sdk_s3::config::Builder::new()
            .behavior_version(BehaviorVersion::latest())
            .region(Region::new(REGION.as_str()))
            .credentials_provider(Credentials::new(
                access_key, secret_key, None, None, "domovoi",
            ))
            .endpoint_url(endpoint)
            .force_path_style(true)
            .build(),
    )
}

/// Creates the bucket on a storage that does not have it yet.
/// An existing bucket is left as it is.
pub async fn ensure_bucket(client: &Client) -> Result<(), aws_sdk_s3::Error> {
    match client.head_bucket().bucket(BUCKET.as_str()).send().await {
        Ok(_) => return Ok(()),
        Err(error) if error.as_service_error().is_some_and(|e| e.is_not_found()) => {}
        Err(error) => return Err(error.into()),
    }
    client
        .create_bucket()
        .bucket(BUCKET.as_str())
        .send()
        .await?;
    tracing::info!(bucket = BUCKET.as_str(), "created the bucket");
    Ok(())
}

/// The bucket of a server of one's own: the site may send files there, and uploads nobody completes go away. MinIO does
/// both by itself, other storages do not.
pub async fn prepare(client: &Client, site: &str) -> anyhow::Result<()> {
    let exists = client.head_bucket().bucket(BUCKET.as_str()).send().await;
    if exists.is_err_and(|error| error.as_service_error().is_some_and(|e| e.is_not_found())) {
        client
            .create_bucket()
            .bucket(BUCKET.as_str())
            .send()
            .await?;
    }
    let rule = CorsRule::builder()
        .allowed_origins(site)
        .allowed_methods("GET")
        .allowed_methods("PUT")
        .allowed_headers("*")
        .expose_headers("ETag")
        .max_age_seconds(3600)
        .build()?;
    client
        .put_bucket_cors()
        .bucket(BUCKET.as_str())
        .cors_configuration(CorsConfiguration::builder().cors_rules(rule).build()?)
        .send()
        .await?;
    let rule = LifecycleRule::builder()
        .id("unfinished-uploads")
        .status(ExpirationStatus::Enabled)
        .filter(LifecycleRuleFilter::builder().prefix("").build())
        .abort_incomplete_multipart_upload(
            AbortIncompleteMultipartUpload::builder()
                .days_after_initiation(2)
                .build(),
        )
        .build()?;
    client
        .put_bucket_lifecycle_configuration()
        .bucket(BUCKET.as_str())
        .lifecycle_configuration(
            BucketLifecycleConfiguration::builder()
                .rules(rule)
                .build()?,
        )
        .send()
        .await?;
    Ok(())
}

fn failed(error: impl Debug) -> E {
    tracing::error!(?error, "storage");
    E::Internal
}

/// Starts an upload and returns its id. The storage itself drops uploads that nobody completes.
pub async fn start(client: &Client, key: &str, content_type: &str) -> R<String> {
    let upload = client
        .create_multipart_upload()
        .bucket(BUCKET.as_str())
        .key(key)
        .content_type(content_type)
        .send()
        .await
        .map_err(failed)?;
    upload
        .upload_id
        .ok_or_else(|| failed("an upload without an id"))
}

/// Sends a small file in one request.
pub async fn put(client: &Client, key: &str, content_type: &str, bytes: Vec<u8>) -> R<()> {
    client
        .put_object()
        .bucket(BUCKET.as_str())
        .key(key)
        .content_type(content_type)
        .body(bytes.into())
        .send()
        .await
        .map_err(failed)?;
    Ok(())
}

/// Copies a file within the bucket, so that the copy lives and goes away by itself.
pub async fn copy(client: &Client, from: &str, to: &str) -> R<()> {
    client
        .copy_object()
        .bucket(BUCKET.as_str())
        .copy_source(format!("{}/{from}", *BUCKET))
        .key(to)
        .send()
        .await
        .map_err(failed)?;
    Ok(())
}

/// Signed links to send the parts of a file of `size` bytes to, in their order. Each takes exactly the bytes of its
/// part, so nobody sends more than the plan was asked for.
pub async fn part_links(client: &Client, key: &str, upload: &str, size: i64) -> R<Vec<String>> {
    let config = PresigningConfig::expires_in(LINK_LIFETIME).map_err(failed)?;
    let mut links = Vec::new();
    for number in 1..=(size + PART_SIZE - 1) / PART_SIZE {
        let request = client
            .upload_part()
            .bucket(BUCKET.as_str())
            .key(key)
            .upload_id(upload)
            .part_number(number as i32)
            .content_length(PART_SIZE.min(size - (number - 1) * PART_SIZE))
            .presigned(config.clone())
            .await
            .map_err(failed)?;
        links.push(request.uri().to_owned());
    }
    Ok(links)
}

/// Puts the parts together; `false` if they do not make up `size` bytes yet.
pub async fn finish(client: &Client, key: &str, upload: &str, size: i64) -> R<bool> {
    let listed = client
        .list_parts()
        .bucket(BUCKET.as_str())
        .key(key)
        .upload_id(upload)
        .send()
        .await
        .map_err(failed)?;
    let parts = listed.parts();
    if parts.iter().filter_map(|part| part.size()).sum::<i64>() != size {
        return Ok(false);
    }
    let parts = parts
        .iter()
        .map(|part| {
            CompletedPart::builder()
                .set_part_number(part.part_number())
                .set_e_tag(part.e_tag().map(str::to_owned))
                .build()
        })
        .collect();
    client
        .complete_multipart_upload()
        .bucket(BUCKET.as_str())
        .key(key)
        .upload_id(upload)
        .multipart_upload(
            CompletedMultipartUpload::builder()
                .set_parts(Some(parts))
                .build(),
        )
        .send()
        .await
        .map_err(failed)?;
    Ok(true)
}

/// A name of any letters for a header (RFC 8187).
fn encoded(name: &str) -> String {
    name.bytes()
        .map(|byte| match byte {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'.' | b'-' | b'_' => {
                char::from(byte).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

/// A signed link to the file; with `name` the browser saves it under that name instead of showing it.
pub async fn link(client: &Client, key: &str, name: Option<&str>) -> R<String> {
    link_at(client, key, name, SystemTime::now()).await
}

async fn link_at(client: &Client, key: &str, name: Option<&str>, now: SystemTime) -> R<String> {
    let disposition = name.map(|name| format!("attachment; filename*=UTF-8''{}", encoded(name)));
    // A file never changes under its key. Saved files need no copy in the cache.
    let lifetime = LINK_LIFETIME + LINK_WINDOW;
    let cache = name
        .is_none()
        .then(|| format!("private, max-age={}, immutable", lifetime.as_secs()));
    let since_epoch = now.duration_since(UNIX_EPOCH).map_err(failed)?.as_secs();
    let window = since_epoch - since_epoch % LINK_WINDOW.as_secs();
    let config = PresigningConfig::builder()
        .start_time(UNIX_EPOCH + Duration::from_secs(window))
        .expires_in(lifetime)
        .build()
        .map_err(failed)?;
    let request = client
        .get_object()
        .bucket(BUCKET.as_str())
        .key(key)
        .set_response_content_disposition(disposition)
        .set_response_cache_control(cache)
        .presigned(config)
        .await
        .map_err(failed)?;
    Ok(request.uri().to_owned())
}

/// Removes the file together with its upload, if that was not complete. What is gone already is no failure.
async fn remove(client: &Client, key: &str, upload: Option<&str>) -> R<()> {
    if let Some(upload) = upload {
        let aborted = client
            .abort_multipart_upload()
            .bucket(BUCKET.as_str())
            .key(key)
            .upload_id(upload)
            .send()
            .await;
        if let Err(error) = aborted
            && !error
                .as_service_error()
                .is_some_and(|e| e.is_no_such_upload())
        {
            return Err(failed(error));
        }
    }
    client
        .delete_object()
        .bucket(BUCKET.as_str())
        .key(key)
        .send()
        .await
        .map_err(failed)?;
    Ok(())
}

/// Removes the files whose rows are gone from the database (`migrations/0008_attachments.sql`), and with them the files
/// sent for issues that were never created. One that the storage did not remove stays on the list for the next time.
pub async fn sweep(app: App) {
    let Some(s3) = &app.s3 else { return };
    if let Err(error) = remove_listed(&app.pool, s3).await {
        tracing::error!(%error, "removing files");
    }
}

async fn remove_listed(pool: &PgPool, s3: &Client) -> sqlx::Result<()> {
    sqlx::query(
        "DELETE FROM attachments WHERE workspace_id IS NOT NULL AND created_at < now() - interval '2 days'",
    )
    .execute(pool)
    .await?;
    // Uploads given up: their links are dead by now, and they would take room in the plan.
    for table in [
        "attachments",
        "video_versions",
        "video_stage_files",
        "knowledge",
    ] {
        sqlx::query(&format!(
            "DELETE FROM {table} WHERE upload_id IS NOT NULL AND created_at < now() - interval '13 hours'"
        ))
        .execute(pool)
        .await?;
    }
    let files: Vec<(String, Option<String>)> =
        sqlx::query_as("SELECT key, upload_id FROM removed_files")
            .fetch_all(pool)
            .await?;
    for (key, upload) in files {
        if remove(s3, &key, upload.as_deref()).await.is_ok() {
            sqlx::query("DELETE FROM removed_files WHERE key = $1")
                .bind(&key)
                .execute(pool)
                .await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn links_stay_the_same_within_a_window() {
        let s3 = client("http://localhost:9000", "key", "secret");
        let at = |hours: u64, name| {
            let now = UNIX_EPOCH + Duration::from_secs(hours * 60 * 60);
            let s3 = &s3;
            async move { link_at(s3, "attachments/a", name, now).await.ok().unwrap() }
        };
        let shown = at(6, None).await;
        assert_eq!(shown, at(11, None).await);
        assert_ne!(shown, at(12, None).await);
        // Signed at the end of a window, a link still works for 12 hours.
        assert!(shown.contains("X-Amz-Date=19700101T060000Z"), "{shown}");
        assert!(shown.contains("X-Amz-Expires=64800"), "{shown}");
        assert!(shown.contains("response-cache-control=private"), "{shown}");
        assert!(!at(6, Some("a.png")).await.contains("cache-control"));
    }

    #[test]
    fn names_of_files_fit_a_header() {
        assert_eq!(encoded("FLM-1-v1.mp4"), "FLM-1-v1.mp4");
        assert_eq!(encoded("я \"1\".log"), "%D1%8F%20%221%22.log");
    }
}
