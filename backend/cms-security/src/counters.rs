//! Failure counters, the lockout decision and the crossing report.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use tokio::sync::Mutex;

use crate::{
    attempt_entry, is_loopback, CounterStorage, FailureReport, LoginAttemptContext, SecurityError,
    FAILURE_WINDOW,
};

/// Failure counters for the adaptive captcha and the login lockout.
pub struct LoginFailureCounters {
    storage: CounterStorage,
    degraded: bool,
    lock: Mutex<()>,
    ban_threshold: AtomicU64,
}

impl LoginFailureCounters {
    /// Build counters over a store, recording whether that store is degraded.
    pub fn new(storage: CounterStorage, degraded: bool) -> Self {
        Self {
            storage,
            degraded,
            lock: Mutex::new(()),
            ban_threshold: AtomicU64::new(5),
        }
    }

    /// Return whether the shared store is unreachable.
    pub fn degraded(&self) -> bool {
        self.degraded
    }

    /// Set the failure count at which the account or address is refused.
    pub fn set_ban_threshold(&self, value: u64) {
        self.ban_threshold.store(value.max(1), Ordering::SeqCst);
    }

    /// Return the failure count currently stored as the ban threshold.
    pub fn ban_threshold(&self) -> u64 {
        self.ban_threshold.load(Ordering::SeqCst)
    }

    /// Forget every recorded failure in this namespace.
    pub async fn clear(&self) -> Result<(), SecurityError> {
        let _guard = self.lock.lock().await;
        self.storage.clear().await
    }

    /// Forget the failures recorded against one account and address.
    pub async fn clear_for(&self, username: &str, ip: &str) -> Result<(), SecurityError> {
        let _guard = self.lock.lock().await;
        self.storage
            .delete(&[&Self::account_key(username, ip), &Self::ip_key(ip)])
            .await
    }

    /// Forget the failures behind an account and address after a login.
    pub async fn record_success(&self, username: &str, ip: &str) -> Result<(), SecurityError> {
        self.clear_for(username, ip).await
    }

    /// Return the failures recorded for this account and address.
    pub async fn count(&self, username: &str, ip: &str) -> Result<u64, SecurityError> {
        let _guard = self.lock.lock().await;
        self.count_unlocked(username, ip).await
    }

    /// Return every tracked key in this namespace, in a stable order.
    pub async fn keys(&self) -> Result<Vec<String>, SecurityError> {
        let _guard = self.lock.lock().await;
        self.storage.keys().await
    }

    /// Return whether this account and address are locked out.
    pub async fn is_limited(&self, username: &str, ip: &str) -> Result<bool, SecurityError> {
        let threshold = self.ban_threshold.load(Ordering::SeqCst);
        Ok(self.count(username, ip).await? >= threshold)
    }

    /// Return the seconds left before the recorded failures lapse.
    pub async fn retry_after(&self, username: &str, ip: &str) -> Result<f64, SecurityError> {
        let _guard = self.lock.lock().await;
        let account = self.storage.read(&Self::account_key(username, ip)).await?;
        let address = self.storage.read(&Self::ip_key(ip)).await?;
        Ok([account, address]
            .into_iter()
            .flatten()
            .map(|(_, ttl)| ttl)
            .fold(0.0, f64::max))
    }

    /// Count one failure and report the one crossing of the threshold.
    pub async fn record_failure(
        &self,
        username: &str,
        ip: &str,
        context: Option<&LoginAttemptContext>,
    ) -> Result<Option<FailureReport>, SecurityError> {
        let threshold = self.ban_threshold.load(Ordering::SeqCst);
        let crossing = {
            let _guard = self.lock.lock().await;
            let was_limited = self.count_unlocked(username, ip).await? >= threshold;
            self.increment(&Self::account_key(username, ip), threshold)
                .await?;
            if !is_loopback(ip) {
                self.increment(&Self::ip_key(ip), threshold).await?;
            }
            self.count_unlocked(username, ip).await? >= threshold && !was_limited
        };
        if let Some(context) = context {
            self.record_attempt(username, ip, context).await?;
        }
        Ok(crossing.then(|| FailureReport {
            username: username.to_owned(),
            ip: ip.to_owned(),
            window_seconds: FAILURE_WINDOW,
            crossed_threshold: true,
        }))
    }

    async fn count_unlocked(&self, username: &str, ip: &str) -> Result<u64, SecurityError> {
        let account = self.storage.read(&Self::account_key(username, ip)).await?;
        let address = self.storage.read(&Self::ip_key(ip)).await?;
        Ok(account
            .map_or(0, |(count, _)| count)
            .max(address.map_or(0, |(count, _)| count)))
    }

    async fn increment(&self, key: &str, threshold: u64) -> Result<(), SecurityError> {
        self.storage
            .increment(key, FAILURE_WINDOW as f64, threshold)
            .await?;
        Ok(())
    }

    async fn record_attempt(
        &self,
        username: &str,
        ip: &str,
        context: &LoginAttemptContext,
    ) -> Result<(), SecurityError> {
        if !self.storage.has_attempts() {
            return Ok(());
        }
        let now_ms = attempt_time_ms()?;
        let entry = attempt_entry(ip, context, now_ms);
        self.storage
            .record_attempt(
                &Self::account_key(username, ip),
                &entry,
                FAILURE_WINDOW as f64,
            )
            .await?;
        if !is_loopback(ip) {
            self.storage
                .record_attempt(&Self::ip_key(ip), &entry, FAILURE_WINDOW as f64)
                .await?;
        }
        Ok(())
    }

    fn account_key(username: &str, ip: &str) -> String {
        format!("{username}|{ip}")
    }

    fn ip_key(ip: &str) -> String {
        format!("ip#{ip}")
    }
}

fn attempt_time_ms() -> Result<i64, SecurityError> {
    let elapsed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| SecurityError::Clock)?;
    i64::try_from(elapsed.as_millis()).map_err(|_| SecurityError::Clock)
}
