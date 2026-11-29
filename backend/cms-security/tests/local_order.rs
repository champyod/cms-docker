//! Production InProcessBackend order and eviction oracle.
//!
//! External values were printed by `cms-parity:local` (Python 3.12.3) from
//! `src/cms/server/login_counter_backend.py` and
//! `src/cms/server/login_counters.py`.

use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
};

use cms_security::{local_backend_with_clock, CounterStorage, LoginFailureCounters, SecurityError};

fn clock_at(start: u64) -> (Arc<AtomicU64>, Arc<dyn Fn() -> f64 + Send + Sync>) {
    let now = Arc::new(AtomicU64::new(start));
    let reader = now.clone();
    (now, Arc::new(move || reader.load(Ordering::SeqCst) as f64))
}

#[tokio::test]
async fn keys_report_insertion_order_not_lexical_order() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    for key in ["z", "a", "m"] {
        storage.write(key, 1, 900.0).await.expect("write");
    }
    assert_eq!(storage.keys().await.expect("keys"), vec!["z", "a", "m"]);
}

#[tokio::test]
async fn rewriting_an_existing_key_keeps_its_position() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    for key in ["z", "a", "m"] {
        storage.write(key, 1, 900.0).await.expect("write");
    }
    storage.write("z", 2, 900.0).await.expect("rewrite");
    assert_eq!(storage.keys().await.expect("keys"), vec!["z", "a", "m"]);
}

#[tokio::test]
async fn reinserting_after_expiry_moves_the_key_to_the_end() {
    let (now, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    storage.write("z", 1, 900.0).await.expect("write z");
    storage.write("a", 1, 900.0).await.expect("write a");
    storage.write("m", 1, 900.0).await.expect("write m");
    now.store(901, Ordering::SeqCst);
    assert!(storage.read("z").await.expect("read").is_none());
    storage.write("z", 1, 900.0).await.expect("reinsert");
    assert_eq!(storage.keys().await.expect("keys"), vec!["a", "m", "z"]);
}

#[tokio::test]
async fn reverse_lexical_failures_evict_the_first_inserted_bucket() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    let counters = LoginFailureCounters::new(storage, false);
    counters.set_ban_threshold(5);
    for index in (0..=1000).rev() {
        counters
            .record_failure(&format!("key-{index:04}"), "127.0.0.1", None)
            .await
            .expect("failure");
    }
    counters
        .record_failure("new", "127.0.0.1", None)
        .await
        .expect("new failure");
    let keys = counters.keys().await.expect("keys");
    assert_eq!(keys.len(), 1000);
    assert_eq!(
        &keys[..3],
        [
            "key-0998|127.0.0.1",
            "key-0997|127.0.0.1",
            "key-0996|127.0.0.1"
        ]
    );
    assert_eq!(
        &keys[keys.len() - 3..],
        ["key-0001|127.0.0.1", "key-0000|127.0.0.1", "new|127.0.0.1"]
    );
    assert!(!keys.iter().any(|key| key == "key-1000|127.0.0.1"));
    assert!(!keys.iter().any(|key| key == "key-0999|127.0.0.1"));
    assert!(keys.iter().any(|key| key == "key-0000|127.0.0.1"));
}

#[tokio::test]
async fn equal_expiry_lockout_fallback_evicts_the_first_inserted_bucket() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    storage.write("z-first", 5, 900.0).await.expect("write z");
    storage.write("a-second", 5, 900.0).await.expect("write a");
    for index in 0..999 {
        storage
            .write(&format!("key-{index:04}"), 5, 900.0)
            .await
            .expect("write");
    }
    storage
        .write("new|127.0.0.1", 4, 900.0)
        .await
        .expect("write new");
    let counters = LoginFailureCounters::new(storage, false);
    counters.set_ban_threshold(5);
    counters
        .record_failure("new", "127.0.0.1", None)
        .await
        .expect("failure");
    let keys = counters.keys().await.expect("keys");
    assert_eq!(keys.len(), 1001);
    assert_eq!(&keys[..4], ["a-second", "key-0000", "key-0001", "key-0002"]);
    assert!(!keys.iter().any(|key| key == "z-first"));
    assert!(keys.iter().any(|key| key == "a-second"));
    assert!(keys.iter().any(|key| key == "new|127.0.0.1"));
}

#[tokio::test]
async fn clear_restarts_insertion_order_for_later_keys() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    storage.write("z", 1, 900.0).await.expect("write z");
    storage.write("a", 1, 900.0).await.expect("write a");
    storage.clear().await.expect("clear");
    storage.write("m", 1, 900.0).await.expect("write m");
    storage.write("b", 1, 900.0).await.expect("write b");
    assert_eq!(storage.keys().await.expect("keys"), vec!["m", "b"]);
}

#[tokio::test]
async fn a_non_finite_computed_expiry_leaves_the_map_unchanged() {
    let clock: Arc<dyn Fn() -> f64 + Send + Sync> = Arc::new(|| f64::MAX);
    let storage: CounterStorage = local_backend_with_clock(clock);
    assert_eq!(
        storage.write("key", 1, f64::MAX).await,
        Err(SecurityError::InvalidSpan)
    );
    assert_eq!(
        storage.increment("key", f64::MAX, 5).await,
        Err(SecurityError::InvalidSpan)
    );
    assert!(storage.keys().await.expect("keys").is_empty());
}
