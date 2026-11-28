//! Counter decisions transcribed from `login_counters.py`.

use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
};

use cms_security::{local_backend_with_clock, LoginAttemptContext, LoginFailureCounters};

fn clock_at(start: u64) -> (Arc<AtomicU64>, Arc<dyn Fn() -> f64 + Send + Sync>) {
    let now = Arc::new(AtomicU64::new(start));
    let reader = now.clone();
    (now, Arc::new(move || reader.load(Ordering::SeqCst) as f64))
}

fn context() -> LoginAttemptContext {
    LoginAttemptContext::new("panel", "/login", Some("ua".to_owned()))
}

#[tokio::test]
async fn counts_climb_past_the_threshold_and_the_crossing_fires_once() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    let counters = LoginFailureCounters::new(storage, false);
    counters.set_ban_threshold(3);
    let mut crossings = Vec::new();
    for index in 1..=5 {
        let crossing = counters
            .record_failure("alice", "192.0.2.10", Some(&context()))
            .await
            .expect("record");
        if let Some(report) = crossing {
            crossings.push((
                report.username,
                report.ip,
                report.window_seconds,
                report.crossed_threshold,
            ));
        }
        assert_eq!(
            counters.count("alice", "192.0.2.10").await.expect("count"),
            index
        );
        assert_eq!(
            counters
                .is_limited("alice", "192.0.2.10")
                .await
                .expect("limited"),
            index >= 3
        );
    }
    assert_eq!(
        crossings,
        vec![("alice".to_owned(), "192.0.2.10".to_owned(), 900, true)]
    );
}

#[tokio::test]
async fn a_loopback_ip_skips_only_the_ip_bucket_and_a_malformed_ip_does_not() {
    let (_, clock) = clock_at(0);
    let storage = local_backend_with_clock(clock);
    let counters = LoginFailureCounters::new(storage, false);
    counters
        .record_failure("bob", "127.0.0.1", Some(&context()))
        .await
        .expect("record");
    counters
        .record_failure("bob", "not-an-ip", Some(&context()))
        .await
        .expect("record");
    assert_eq!(counters.count("bob", "127.0.0.1").await.expect("count"), 1);
    let mut keys = counters.keys().await.expect("keys");
    keys.sort();
    assert_eq!(keys, vec!["bob|127.0.0.1", "bob|not-an-ip", "ip#not-an-ip"]);
}

#[tokio::test]
async fn clear_for_and_record_success_forget_both_buckets() {
    let (_, clock) = clock_at(0);
    let counters = LoginFailureCounters::new(local_backend_with_clock(clock), false);
    for _ in 0..2 {
        counters
            .record_failure("alice", "192.0.2.10", None)
            .await
            .expect("record");
    }
    counters
        .clear_for("alice", "192.0.2.10")
        .await
        .expect("clear_for");
    assert_eq!(
        counters.count("alice", "192.0.2.10").await.expect("count"),
        0
    );
    counters
        .record_failure("alice", "192.0.2.10", None)
        .await
        .expect("record");
    counters
        .record_success("alice", "192.0.2.10")
        .await
        .expect("success");
    assert_eq!(
        counters.count("alice", "192.0.2.10").await.expect("count"),
        0
    );
}

#[tokio::test]
async fn retry_after_returns_the_longest_live_span() {
    let (now, clock) = clock_at(0);
    let counters = LoginFailureCounters::new(local_backend_with_clock(clock), false);
    counters
        .record_failure("alice", "192.0.2.10", None)
        .await
        .expect("record");
    assert_eq!(
        counters
            .retry_after("alice", "192.0.2.10")
            .await
            .expect("retry"),
        900.0
    );
    now.store(301, Ordering::SeqCst);
    assert_eq!(
        counters
            .retry_after("alice", "192.0.2.10")
            .await
            .expect("retry"),
        599.0
    );
    now.store(1201, Ordering::SeqCst);
    assert_eq!(
        counters
            .retry_after("alice", "192.0.2.10")
            .await
            .expect("retry"),
        0.0
    );
}

#[tokio::test]
async fn an_invalid_ban_threshold_clamps_to_one() {
    let (_, clock) = clock_at(0);
    let counters = LoginFailureCounters::new(local_backend_with_clock(clock), false);
    counters.set_ban_threshold(0);
    assert_eq!(counters.ban_threshold(), 1);
    let crossing = counters
        .record_failure("alice", "ip", None)
        .await
        .expect("record");
    assert!(crossing.is_some());
    assert!(counters.is_limited("alice", "ip").await.expect("limited"));
}

#[tokio::test]
async fn degraded_is_reported_but_counting_still_works() {
    let (_, clock) = clock_at(0);
    let counters = LoginFailureCounters::new(local_backend_with_clock(clock), true);
    assert!(counters.degraded());
    counters
        .record_failure("alice", "ip", None)
        .await
        .expect("record");
    assert_eq!(counters.count("alice", "ip").await.expect("count"), 1);
}

#[tokio::test]
async fn concurrent_failures_are_not_lost_or_counted_twice() {
    let (_, clock) = clock_at(0);
    let counters = Arc::new(LoginFailureCounters::new(
        local_backend_with_clock(clock),
        false,
    ));
    let mut tasks = Vec::new();
    for _ in 0..8 {
        let counters = counters.clone();
        tasks.push(tokio::spawn(async move {
            counters
                .record_failure("alice", "192.0.2.10", Some(&context()))
                .await
        }));
    }
    let mut crossings = 0;
    for task in tasks {
        if task.await.expect("join").expect("record").is_some() {
            crossings += 1;
        }
    }
    assert_eq!(
        counters.count("alice", "192.0.2.10").await.expect("count"),
        8
    );
    assert_eq!(crossings, 1);
}
