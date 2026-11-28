//! Where the counters live: this process or a shared Redis.

mod local;
mod redis;

pub use local::LocalBackend;
pub use redis::RedisBackend;

use std::sync::Arc;

use crate::SecurityError;

/// An injectable monotonic clock, in seconds.
pub type Clock = Arc<dyn Fn() -> f64 + Send + Sync>;

/// Configuration for the shared store; no credential is carried here.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SecurityConfig {
    /// Whether a shared Redis was configured.
    pub redis_enabled: bool,
    /// Host of the shared Redis.
    pub redis_host: String,
    /// Port of the shared Redis.
    pub redis_port: u16,
    /// Numbered database of the shared Redis.
    pub redis_db: u8,
}

impl Default for SecurityConfig {
    fn default() -> Self {
        Self {
            redis_enabled: false,
            redis_host: String::from("127.0.0.1"),
            redis_port: 6379,
            redis_db: 0,
        }
    }
}

/// The store behind one set of login counters.
#[derive(Clone)]
pub enum CounterStorage {
    /// Counters kept in this process.
    Local(LocalBackend),
    /// Counters kept in a shared Redis.
    Redis(RedisBackend),
}

/// Build a process-local store that reads *clock* instead of wall time.
pub fn local_backend_with_clock(clock: Clock) -> CounterStorage {
    CounterStorage::Local(LocalBackend::with_clock(clock))
}

/// Parse a URL that names a disposable loopback Redis database.
///
/// No credential is accepted: neither the URL nor its password can reach an
/// error message or a log line.
pub fn disposable_redis_config(
    url: &str,
    expected_db: u8,
) -> Result<SecurityConfig, SecurityError> {
    let invalid = Err(SecurityError::InvalidTestUrl);
    let rest = url
        .strip_prefix("redis://")
        .ok_or(SecurityError::InvalidTestUrl)?;
    if rest.contains('@') || rest.contains('?') || rest.contains('#') {
        return invalid;
    }
    let (authority, database) = rest.split_once('/').ok_or(SecurityError::InvalidTestUrl)?;
    if database.contains('/') || database.parse::<u8>() != Ok(expected_db) || expected_db == 0 {
        return invalid;
    }
    let (host, port) = authority
        .rsplit_once(':')
        .ok_or(SecurityError::InvalidTestUrl)?;
    let host = host.trim_start_matches('[').trim_end_matches(']');
    if !matches!(host, "localhost" | "127.0.0.1" | "::1") {
        return invalid;
    }
    let port = port
        .parse::<u16>()
        .map_err(|_| SecurityError::InvalidTestUrl)?;
    Ok(SecurityConfig {
        redis_enabled: true,
        redis_host: host.to_owned(),
        redis_port: port,
        redis_db: expected_db,
    })
}

/// Return the local store when Redis is off, or on failure a local store
/// marked degraded, so a Redis outage does not refuse every login.
pub async fn build_backend(config: &SecurityConfig, _window: u64) -> (CounterStorage, bool) {
    if !config.redis_enabled {
        return (CounterStorage::local(), false);
    }
    match RedisBackend::connect(&config.redis_host, config.redis_port, config.redis_db).await {
        Ok(backend) => (CounterStorage::Redis(backend), false),
        Err(_) => (CounterStorage::local(), true),
    }
}

impl CounterStorage {
    /// Build a process-local store using a monotonic clock.
    pub fn local() -> Self {
        Self::Local(LocalBackend::new())
    }

    /// Return whether this store can keep a shared attempt ledger.
    pub fn has_attempts(&self) -> bool {
        match self {
            Self::Local(_) => false,
            Self::Redis(_) => true,
        }
    }

    /// Read a bucket as its count and seconds left, or none when lapsed.
    pub async fn read(&self, key: &str) -> Result<Option<(u64, f64)>, SecurityError> {
        match self {
            Self::Local(backend) => backend.read(key).await,
            Self::Redis(backend) => backend.read(key).await,
        }
    }

    /// Store a count for the next *expires_in* seconds.
    pub async fn write(&self, key: &str, count: u64, expires_in: f64) -> Result<(), SecurityError> {
        match self {
            Self::Local(backend) => backend.write(key, count, expires_in).await,
            Self::Redis(backend) => backend.write(key, count, expires_in).await,
        }
    }

    /// Add one failure and return the running count.
    pub async fn increment(
        &self,
        key: &str,
        window: f64,
        ban_threshold: u64,
    ) -> Result<u64, SecurityError> {
        match self {
            Self::Local(backend) => backend.increment(key, window, ban_threshold).await,
            Self::Redis(backend) => backend.increment(key, window, ban_threshold).await,
        }
    }

    /// Forget the named buckets and their attempt lists.
    pub async fn delete(&self, keys: &[&str]) -> Result<(), SecurityError> {
        match self {
            Self::Local(backend) => backend.delete(keys).await,
            Self::Redis(backend) => backend.delete(keys).await,
        }
    }

    /// Return every tracked bucket key in a stable order.
    pub async fn keys(&self) -> Result<Vec<String>, SecurityError> {
        match self {
            Self::Local(backend) => backend.keys().await,
            Self::Redis(backend) => backend.keys().await,
        }
    }

    /// Forget every bucket in this namespace.
    pub async fn clear(&self) -> Result<(), SecurityError> {
        match self {
            Self::Local(backend) => backend.clear().await,
            Self::Redis(backend) => backend.clear().await,
        }
    }

    /// Append one attempt where the store supports a shared ledger.
    pub async fn record_attempt(
        &self,
        key: &str,
        entry: &str,
        window: f64,
    ) -> Result<(), SecurityError> {
        match self {
            Self::Local(_) => Ok(()),
            Self::Redis(backend) => backend.record_attempt(key, entry, window).await,
        }
    }

    /// Return the newest attempts for a key, where one is kept.
    pub async fn attempts(&self, key: &str) -> Result<Vec<String>, SecurityError> {
        match self {
            Self::Local(_) => Ok(Vec::new()),
            Self::Redis(backend) => backend.attempts(key).await,
        }
    }
}
