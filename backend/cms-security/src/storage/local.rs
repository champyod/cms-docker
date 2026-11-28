//! The process-local store behind a login-security deployment without Redis.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Instant;

use tokio::sync::Mutex;

use super::{checked_span, Clock};
use crate::{SecurityError, MAX_BUCKETS};

struct Bucket {
    count: u64,
    expires_at: f64,
}

/// Counters in a map owned by this process, lost on restart.
#[derive(Clone)]
pub struct LocalBackend {
    buckets: Arc<Mutex<BTreeMap<String, Bucket>>>,
    clock: Clock,
}

impl Default for LocalBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl LocalBackend {
    /// Build a store on a monotonic clock.
    pub fn new() -> Self {
        let start = Instant::now();
        Self::with_clock(Arc::new(move || start.elapsed().as_secs_f64()))
    }

    /// Build a store on an injected clock, for tests that lapse a window.
    pub fn with_clock(clock: Clock) -> Self {
        Self {
            buckets: Arc::new(Mutex::new(BTreeMap::new())),
            clock,
        }
    }

    /// Read the count and seconds left, dropping a lapsed bucket.
    pub async fn read(&self, key: &str) -> Result<Option<(u64, f64)>, SecurityError> {
        let now = self.now()?;
        let mut buckets = self.buckets.lock().await;
        let live = match buckets.get(key) {
            Some(bucket) if now < bucket.expires_at => bucket,
            _ => {
                buckets.remove(key);
                return Ok(None);
            }
        };
        Ok(Some((live.count, live.expires_at - now)))
    }

    /// Store *count* under *key* for the next *expires_in* seconds.
    pub async fn write(&self, key: &str, count: u64, expires_in: f64) -> Result<(), SecurityError> {
        let span = checked_span(expires_in)?;
        let now = self.now()?;
        let expires_at = now + span.max(0.0);
        let mut buckets = self.buckets.lock().await;
        buckets.insert(key.to_owned(), Bucket { count, expires_at });
        Ok(())
    }

    /// Add one failure, slide its window and bound the map.
    pub async fn increment(
        &self,
        key: &str,
        window: f64,
        ban_threshold: u64,
    ) -> Result<u64, SecurityError> {
        let span = checked_span(window)?;
        let now = self.now()?;
        let mut buckets = self.buckets.lock().await;
        let previous = match buckets.get(key) {
            Some(bucket) if now < bucket.expires_at => bucket.count,
            _ => 0,
        };
        let count = previous.checked_add(1).ok_or(SecurityError::Overflow)?;
        buckets.insert(
            key.to_owned(),
            Bucket {
                count,
                expires_at: self.now()? + span.max(0.0),
            },
        );
        self.evict_if_full(&mut buckets, ban_threshold, now);
        Ok(count)
    }

    /// Forget the named buckets.
    pub async fn delete(&self, keys: &[&str]) -> Result<(), SecurityError> {
        let mut buckets = self.buckets.lock().await;
        for key in keys {
            buckets.remove(*key);
        }
        Ok(())
    }

    /// Return tracked keys in a stable order.
    pub async fn keys(&self) -> Result<Vec<String>, SecurityError> {
        let buckets = self.buckets.lock().await;
        Ok(buckets.keys().cloned().collect())
    }

    /// Forget every bucket.
    pub async fn clear(&self) -> Result<(), SecurityError> {
        self.buckets.lock().await.clear();
        Ok(())
    }

    fn now(&self) -> Result<f64, SecurityError> {
        let reading = (self.clock)();
        if reading.is_finite() {
            Ok(reading)
        } else {
            Err(SecurityError::Clock)
        }
    }

    fn evict_if_full(&self, buckets: &mut BTreeMap<String, Bucket>, ban_threshold: u64, now: f64) {
        if buckets.len() <= MAX_BUCKETS {
            return;
        }
        if let Some(victim) = self.disposable(buckets, ban_threshold, now) {
            buckets.remove(&victim);
        }
    }

    fn disposable(
        &self,
        buckets: &BTreeMap<String, Bucket>,
        ban_threshold: u64,
        now: f64,
    ) -> Option<String> {
        let mut fallback: Option<(&str, f64)> = None;
        for (key, bucket) in buckets.iter() {
            if bucket.count < ban_threshold {
                return Some(key.clone());
            }
            let left = bucket.expires_at - now;
            if fallback.is_none_or(|(_, shortest)| left < shortest) {
                fallback = Some((key, left));
            }
        }
        fallback.map(|(key, _)| key.to_owned())
    }
}
