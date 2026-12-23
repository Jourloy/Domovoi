//! Runs only against an empty local MinIO: set MINIO_ENDPOINT_TEST, its keys are minioadmin/minioadmin.

use domovoi::storage::{BUCKET, client, ensure_bucket};

#[tokio::test]
async fn creates_a_missing_bucket_that_is_private() {
    let Ok(endpoint) = std::env::var("MINIO_ENDPOINT_TEST") else {
        return;
    };
    let s3 = client(&endpoint, "minioadmin", "minioadmin");
    assert!(
        s3.head_bucket()
            .bucket(BUCKET.as_str())
            .send()
            .await
            .is_err()
    );

    ensure_bucket(&s3).await.unwrap();
    s3.put_object()
        .bucket(BUCKET.as_str())
        .key("private.txt")
        .body(b"secret".to_vec().into())
        .send()
        .await
        .unwrap();
    for path in ["/private.txt", ""] {
        let url = format!("{endpoint}/{}{path}", *BUCKET);
        assert_eq!(reqwest::get(&url).await.unwrap().status(), 403, "{url}");
    }
    // An existing bucket is left as it is.
    ensure_bucket(&s3).await.unwrap();

    let stranger = client(&endpoint, "minioadmin", "wrong");
    assert!(ensure_bucket(&stranger).await.is_err());
}
