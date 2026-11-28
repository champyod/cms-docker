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
    sequence: u64,
}

struct LocalState {
    buckets: BTreeMap<String, Bucket>,
    next_sequence: u64,
}

/// Counters in a map owned by this process, lost on restart.
#[derive(Clone)]
pub struct LocalBackend {
    state: Arc<Mutex<LocalState>>,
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
            state: Arc::new(Mutex::new(LocalState {
                buckets: BTreeMap::new(),
                next_sequence: 0,
            })),
            clock,
        }
    }

    /// Read the count and seconds left, dropping a lapsed bucket.
    pub async fn read(&self, key: &str) -> Result<Option<(u64, f64)>, SecurityError> {
        let now = self.now()?;
        let mut state = self.state.lock().await;
        let live = match state.buckets.get(key) {
            Some(bucket) if now < bucket.expires_at => bucket,
            _ => {
                state.buckets.remove(key);
                return Ok(None);
            }
        };
        Ok(Some((live.count, live.expires_at - now)))
    }

    /// Store *count* under *key* for the next *expires_in* seconds.
    pub async fn write(&self, key: &str, count: u64, expires_in: f64) -> Result<(), SecurityError> {
        let span = checked_span(expires_in)?;
        let expires_at = finite_expiry(self.now()?, span)?;
        let mut state = self.state.lock().await;
        if let Some(bucket) = state.buckets.get_mut(key) {
            bucket.count = count;
            bucket.expires_at = expires_at;
            return Ok(());
        }
        Self::insert_new(&mut state, key, count, expires_at)?;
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
        let expires_at = finite_expiry(now, span)?;
        let mut state = self.state.lock().await;
        let live = state
            .buckets
            .get(key)
            .filter(|bucket| now < bucket.expires_at)
            .map(|bucket| bucket.count);
        let count = live
            .unwrap_or(0)
            .checked_add(1)
            .ok_or(SecurityError::Overflow)?;
        if live.is_some() {
            let bucket = state
                .buckets
                .get_mut(key)
                .expect("the live bucket is present");
            bucket.count = count;
            bucket.expires_at = expires_at;
        } else {
            Self::insert_new(&mut state, key, count, expires_at)?;
        }
        self.evict_if_full(&mut state, ban_threshold, now);
        Ok(count)
    }

    /// Forget the named buckets.
    pub async fn delete(&self, keys: &[&str]) -> Result<(), SecurityError> {
        let mut state = self.state.lock().await;
        for key in keys {
            state.buckets.remove(*key);
        }
        Ok(())
    }

    /// Return tracked keys in insertion order, as Python's dict does.
    pub async fn keys(&self) -> Result<Vec<String>, SecurityError> {
        let state = self.state.lock().await;
        let mut ordered: Vec<(u64, &String)> = state
            .buckets
            .iter()
            .map(|(key, bucket)| (bucket.sequence, key))
            .collect();
        ordered.sort_by_key(|(sequence, _)| *sequence);
        Ok(ordered.into_iter().map(|(_, key)| key.clone()).collect())
    }

    /// Forget every bucket.
    pub async fn clear(&self) -> Result<(), SecurityError> {
        self.state.lock().await.buckets.clear();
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

    fn evict_if_full(&self, state: &mut LocalState, ban_threshold: u64, now: f64) {
        if state.buckets.len() <= MAX_BUCKETS {
            return;
        }
        if let Some(victim) = Self::disposable(state, ban_threshold, now) {
            state.buckets.remove(&victim);
        }
    }

    fn disposable(state: &LocalState, ban_threshold: u64, now: f64) -> Option<String> {
        let mut below: Option<(u64, &str)> = None;
        let mut fallback: Option<(f64, u64, &str)> = None;
        for (key, bucket) in &state.buckets {
            if bucket.count < ban_threshold {
                if below.is_none_or(|(sequence, _)| bucket.sequence < sequence) {
                    below = Some((bucket.sequence, key));
                }
                continue;
            }
            let rank = (bucket.expires_at - now, bucket.sequence);
            let best = fallback.map_or((f64::INFINITY, u64::MAX), |(left, sequence, _)| {
                (left, sequence)
            });
            if rank < best {
                fallback = Some((rank.0, rank.1, key));
            }
        }
        below
            .map(|(_, key)| key.to_owned())
            .or_else(|| fallback.map(|(_, _, key)| key.to_owned()))
    }

    fn insert_new(
        state: &mut LocalState,
        key: &str,
        count: u64,
        expires_at: f64,
    ) -> Result<(), SecurityError> {
        state.buckets.remove(key);
        let sequence = allocate(state)?;
        state.buckets.insert(
            key.to_owned(),
            Bucket {
                count,
                expires_at,
                sequence,
            },
        );
        Ok(())
    }
}

fn allocate(state: &mut LocalState) -> Result<u64, SecurityError> {
    let sequence = state
        .next_sequence
        .checked_add(1)
        .ok_or(SecurityError::Overflow)?;
    state.next_sequence = sequence;
    Ok(sequence)
}

fn finite_expiry(now: f64, span: f64) -> Result<f64, SecurityError> {
    let expires_at = now + span.max(0.0);
    if expires_at.is_finite() {
        Ok(expires_at)
    } else {
        Err(SecurityError::InvalidSpan)
    }
}
