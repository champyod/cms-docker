//! Live Redis proof for the shared login-security store.
//!
//! `CMS_REDIS_TEST_URL` is mandatory and must name a disposable database;
//! `REDIS_URL` and `DATABASE_URL` are never consulted. No test skips.

use cms_security::{
    build_backend, disposable_redis_config, CounterStorage, LoginAttemptContext,
    LoginFailureCounters, SecurityConfig, SecurityError, ATTEMPTS_NAMESPACE, COUNTER_NAMESPACE,
    FAILURE_WINDOW,
};
use redis::AsyncCommands;
use tokio::sync::Mutex;

static SERIAL: Mutex<()> = Mutex::const_new(());

async fn live() -> (CounterStorage, redis::Client) {
    let url = std::env::var("CMS_REDIS_TEST_URL")
        .expect("CMS_REDIS_TEST_URL is required; no fallback URL is read");
    let config = disposable_redis_config(&url).expect("a disposable loopback Redis URL");
    let client = redis::Client::open(url).expect("the validated URL opens a client");
    let mut connection = client
        .get_multiplexed_async_connection()
        .await
        .expect("connect");
    redis::cmd("FLUSHDB")
        .query_async::<()>(&mut connection)
        .await
        .expect("flush disposable DB");
    let selection = build_backend(&config).await;
    assert!(!selection.degraded, "the disposable Redis is reachable");
    assert_eq!(selection.error, None);
    (selection.storage, client)
}

#[test]
fn bad_schemes_hosts_and_credentials_are_refused() {
    assert_eq!(
        disposable_redis_config(""),
        Err(SecurityError::InvalidTestUrl)
    );
    assert_eq!(
        disposable_redis_config("redis://localhost:6379/0"),
        Err(SecurityError::InvalidTestUrl)
    );
    assert_eq!(
        disposable_redis_config("postgres://localhost/15"),
        Err(SecurityError::InvalidTestUrl)
    );
    assert_eq!(
        disposable_redis_config("redis://example.test:6379/15"),
        Err(SecurityError::InvalidTestUrl)
    );
    assert_eq!(
        disposable_redis_config("redis://user:***@localhost:6379/15"),
        Err(SecurityError::InvalidTestUrl)
    );
    assert_eq!(
        disposable_redis_config("redis://::1:6379/15"),
        Err(SecurityError::InvalidTestUrl)
    );
    assert_eq!(
        disposable_redis_config("redis://localhost:6379/1?x=1"),
        Err(SecurityError::InvalidTestUrl)
    );
}

#[test]
fn only_positive_digit_databases_are_accepted() {
    for database in ["-1", "+15", "0", "1/15", "abc"] {
        let url = format!("redis://localhost:6379/{database}");
        assert_eq!(
            disposable_redis_config(&url),
            Err(SecurityError::InvalidTestUrl)
        );
    }
    assert!(disposable_redis_config("redis://localhost:6379/15").is_ok());
    assert!(disposable_redis_config("redis://[::1]:6379/15").is_ok());
    assert_eq!(
        disposable_redis_config("redis://localhost:6379/7").map(|config| config.redis_db),
        Ok(7)
    );
}

#[tokio::test]
async fn a_selection_names_the_fallback_error_without_a_url() {
    let config = SecurityConfig::default();
    let selection = build_backend(&config).await;
    assert!(!selection.degraded);
    assert_eq!(selection.error, None);
    assert!(!selection.storage.has_attempts());
    let unreachable = SecurityConfig {
        redis_enabled: true,
        redis_host: "127.0.0.1".to_owned(),
        redis_port: 1,
        redis_db: 15,
    };
    let selection = build_backend(&unreachable).await;
    assert!(selection.degraded);
    assert_eq!(selection.error, Some(SecurityError::Unreachable));
    assert!(!format!("{selection:?}").contains("redis://"));
    assert!(!selection.storage.has_attempts());
}

#[tokio::test]
async fn concurrent_increments_are_atomic_and_slide_the_ttl() {
    let _guard = SERIAL.lock().await;
    let (storage, _) = live().await;
    let mut tasks = Vec::new();
    for _ in 0..8 {
        let storage = storage.clone();
        tasks.push(tokio::spawn(async move {
            storage
                .increment("alice|ip", FAILURE_WINDOW as f64, 5)
                .await
                .expect("increment")
        }));
    }
    let mut counts = Vec::new();
    for task in tasks {
        counts.push(task.await.expect("join"));
    }
    counts.sort_unstable();
    assert_eq!(counts, vec![1, 2, 3, 4, 5, 6, 7, 8]);
    let (count, ttl) = storage.read("alice|ip").await.expect("read").expect("live");
    assert_eq!(count, 8);
    assert!(ttl > 0.0 && ttl <= FAILURE_WINDOW as f64);
}

#[tokio::test]
async fn a_key_without_expiry_reads_absent() {
    let _guard = SERIAL.lock().await;
    let (storage, client) = live().await;
    let mut connection = client
        .get_multiplexed_async_connection()
        .await
        .expect("connect");
    connection
        .set::<_, _, ()>(format!("{COUNTER_NAMESPACE}forever"), "3")
        .await
        .expect("seed");
    assert!(storage.read("forever").await.expect("read").is_none());
    assert!(storage.read("never").await.expect("read").is_none());
}

#[tokio::test]
async fn a_non_finite_span_is_refused_by_the_redis_path() {
    let _guard = SERIAL.lock().await;
    let (storage, _) = live().await;
    assert_eq!(
        storage.write("key", 1, f64::NAN).await,
        Err(SecurityError::InvalidSpan)
    );
    assert_eq!(
        storage.increment("key", f64::NEG_INFINITY, 5).await,
        Err(SecurityError::InvalidSpan)
    );
    assert_eq!(
        storage.record_attempt("key", "entry", f64::NAN).await,
        Err(SecurityError::InvalidSpan)
    );
    assert!(storage.keys().await.expect("keys").is_empty());
}

#[tokio::test]
async fn write_delete_and_scan_touch_only_this_namespace() {
    let _guard = SERIAL.lock().await;
    let (storage, client) = live().await;
    let mut connection = client
        .get_multiplexed_async_connection()
        .await
        .expect("connect");
    storage.write("alice|ip", 4, 900.0).await.expect("write");
    storage.write("ip#ip", 2, 900.0).await.expect("write");
    connection
        .set::<_, _, ()>("cms:other:keep", "1")
        .await
        .expect("seed other namespace");
    connection
        .set::<_, _, ()>("cms:login-attempts:keep", "[]")
        .await
        .expect("seed lists");
    assert_eq!(
        storage.keys().await.expect("keys"),
        vec!["alice|ip".to_owned(), "ip#ip".to_owned()]
    );
    storage.delete(&["alice|ip"]).await.expect("delete");
    assert_eq!(
        storage.keys().await.expect("keys"),
        vec!["ip#ip".to_owned()]
    );
    storage.clear().await.expect("clear");
    assert!(storage.keys().await.expect("keys").is_empty());
    let kept: Option<String> = connection.get("cms:other:keep").await.expect("read other");
    assert_eq!(kept.as_deref(), Some("1"));
    let lists: Option<String> = connection
        .get("cms:login-attempts:keep")
        .await
        .expect("read list");
    assert_eq!(lists.as_deref(), Some("[]"));
}

#[tokio::test]
async fn attempt_lists_keep_the_newest_fifty_entries_and_share_the_window() {
    let _guard = SERIAL.lock().await;
    let (storage, client) = live().await;
    let counters = LoginFailureCounters::new(storage.clone(), false);
    for index in 0..60 {
        let context = LoginAttemptContext::new("panel", "/login", Some(format!("ua-{index}")));
        counters
            .record_failure("alice", "192.0.2.10", Some(&context))
            .await
            .expect("record");
    }
    let account = "alice|192.0.2.10";
    let attempts = storage.attempts(account).await.expect("attempts");
    assert_eq!(attempts.len(), 50);
    let last: serde_json::Value =
        serde_json::from_str(attempts.last().expect("last")).expect("an entry is JSON");
    assert_eq!(last["ua"], serde_json::json!("ua-59"));
    let mut connection = client
        .get_multiplexed_async_connection()
        .await
        .expect("connect");
    let ttl: i64 = connection
        .ttl(storage_key(account))
        .await
        .expect("counter ttl");
    assert!(ttl > 0 && ttl <= FAILURE_WINDOW as i64);
    let list_key = format!("{ATTEMPTS_NAMESPACE}alice|192.0.2.10");
    let list_ttl: i64 = connection.ttl(&list_key).await.expect("list ttl");
    assert!(list_ttl > 0 && list_ttl <= FAILURE_WINDOW as i64);
    let ip_attempts = storage
        .attempts("ip#192.0.2.10")
        .await
        .expect("ip attempts");
    assert_eq!(ip_attempts.len(), 50);
}

fn storage_key(key: &str) -> String {
    format!("{COUNTER_NAMESPACE}{key}")
}
