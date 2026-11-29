//! In-process storage behaves like `InProcessBackend` in the Python CMS.

use std::sync::{
    atomic::{AtomicU64, AtomicUsize, Ordering},
    Arc,
};

use cms_security::{local_backend_with_clock, SecurityError, FAILURE_WINDOW};

fn clock_at(start: u64) -> (Arc<AtomicU64>, Arc<dyn Fn() -> f64 + Send + Sync>) {
    let now = Arc::new(AtomicU64::new(start));
    let reader = now.clone();
    (now, Arc::new(move || reader.load(Ordering::SeqCst) as f64))
}

#[tokio::test]
async fn a_local_bucket_expires_lazily_on_read() {
    let (now, clock) = clock_at(1_000);
    let storage = local_backend_with_clock(clock);
    storage
        .write("alice|ip", 3, FAILURE_WINDOW as f64)
        .await
        .expect("write");
    let (count, ttl) = storage
        .read("alice|ip")
        .await
        .expect("read")
        .expect("live bucket");
    assert_eq!(count, 3);
    assert_eq!(ttl, 900.0);
    now.store(1_001, Ordering::SeqCst);
    let (count, ttl) = storage
        .read("alice|ip")
        .await
        .expect("read")
        .expect("live bucket");
    assert_eq!(count, 3);
    assert_eq!(ttl, 899.0);
    now.store(1_901, Ordering::SeqCst);
    assert!(storage.read("alice|ip").await.expect("read").is_none());
    assert!(storage.keys().await.expect("keys").is_empty());
}

#[tokio::test]
async fn a_negative_span_is_stored_as_zero_and_reads_absent() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    storage.write("key", 1, -4.0).await.expect("write");
    assert!(storage.read("key").await.expect("read").is_none());
}

#[tokio::test]
async fn increment_slides_the_window_and_keeps_rising_past_the_threshold() {
    let (now, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    for expected in 1..=7 {
        now.store(expected - 1, Ordering::SeqCst);
        assert_eq!(
            storage.increment("key", 900.0, 5).await.expect("increment"),
            expected
        );
    }
    let (count, ttl) = storage.read("key").await.expect("read").expect("live");
    assert_eq!(count, 7);
    assert_eq!(ttl, 900.0);
}

#[tokio::test]
async fn increment_uses_one_clock_reading_for_expiry_and_prior_check() {
    let readings = Arc::new(vec![0.0, 1.0, 100.0, 101.0]);
    let index = Arc::new(AtomicUsize::new(0));
    let counter = index.clone();
    let clock: Arc<dyn Fn() -> f64 + Send + Sync> = Arc::new(move || {
        let position = counter.fetch_add(1, Ordering::SeqCst);
        readings[position]
    });
    let storage = local_backend_with_clock(clock);
    storage.write("key", 1, 900.0).await.expect("write");
    assert_eq!(
        storage.increment("key", 900.0, 5).await.expect("increment"),
        2
    );
    assert_eq!(
        index.load(Ordering::SeqCst),
        2,
        "increment reads the clock once"
    );
    let (count, ttl) = storage.read("key").await.expect("read").expect("live");
    assert_eq!(count, 2);
    assert_eq!(ttl, 801.0);
}

#[tokio::test]
async fn a_full_map_evicts_one_disposable_bucket_and_keeps_a_lockout() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    for index in 0..1001 {
        storage
            .write(&format!("key-{index:04}"), 1, 900.0)
            .await
            .expect("write");
    }
    storage.write("locked", 5, 900.0).await.expect("write");
    assert_eq!(storage.keys().await.expect("keys").len(), 1002);
    storage.increment("new", 900.0, 5).await.expect("increment");
    let keys = storage.keys().await.expect("keys");
    assert_eq!(keys.len(), 1002);
    assert!(keys.contains(&"locked".to_string()));
    assert!(keys.contains(&"new".to_string()));
    assert!(!keys.contains(&"key-0000".to_string()));
}

#[tokio::test]
async fn with_only_lockout_buckets_the_shortest_window_is_evicted() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    for index in 0..1001 {
        storage
            .write(&format!("key-{index:04}"), 5, 900.0)
            .await
            .expect("write");
    }
    storage.write("short", 5, 10.0).await.expect("write");
    storage.write("new", 5, 900.0).await.expect("write");
    storage.increment("new", 900.0, 5).await.expect("increment");
    let keys = storage.keys().await.expect("keys");
    assert_eq!(keys.len(), 1002);
    assert!(!keys.contains(&"short".to_string()));
    assert!(keys.contains(&"key-0000".to_string()));
}

#[tokio::test]
async fn delete_and_clear_forget_only_the_named_keys() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    storage.write("alice|ip", 1, 900.0).await.expect("write");
    storage.write("ip#ip", 1, 900.0).await.expect("write");
    storage.write("other", 1, 900.0).await.expect("write");
    storage
        .delete(&["alice|ip", "ip#ip"])
        .await
        .expect("delete");
    assert_eq!(storage.keys().await.expect("keys"), vec!["other"]);
    storage.clear().await.expect("clear");
    assert!(storage.keys().await.expect("keys").is_empty());
}

#[tokio::test]
async fn an_increment_at_the_count_ceiling_is_named_and_does_not_wrap() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    storage.write("key", u64::MAX, 900.0).await.expect("write");
    assert_eq!(
        storage.increment("key", 900.0, 5).await,
        Err(SecurityError::Overflow)
    );
    let (count, _) = storage.read("key").await.expect("read").expect("live");
    assert_eq!(count, u64::MAX);
}

#[tokio::test]
async fn a_non_finite_span_is_refused_before_a_bucket_is_written() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    assert_eq!(
        storage.write("key", 1, f64::NAN).await,
        Err(SecurityError::InvalidSpan)
    );
    assert_eq!(
        storage.increment("key", f64::INFINITY, 5).await,
        Err(SecurityError::InvalidSpan)
    );
    assert_eq!(
        storage.record_attempt("key", "entry", f64::NAN).await,
        Err(SecurityError::InvalidSpan)
    );
    assert!(storage.keys().await.expect("keys").is_empty());
}

#[tokio::test]
async fn a_non_finite_clock_reading_is_a_named_error() {
    let clock: Arc<dyn Fn() -> f64 + Send + Sync> = Arc::new(|| f64::NAN);
    let storage = local_backend_with_clock(clock);
    assert_eq!(storage.read("key").await, Err(SecurityError::Clock));
    assert_eq!(
        storage.write("key", 1, 900.0).await,
        Err(SecurityError::Clock)
    );
    assert_eq!(
        storage.increment("key", 900.0, 5).await,
        Err(SecurityError::Clock)
    );
}

#[tokio::test]
async fn the_local_backend_has_no_shared_attempt_ledger() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    assert!(!storage.has_attempts());
    storage
        .record_attempt("key", "entry", 900.0)
        .await
        .expect("no-op");
    assert!(storage.attempts("key").await.expect("attempts").is_empty());
}
