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
    pub redis_db: i64,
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

/// Return a finite expiry span, or a named error before any store is touched.
pub(crate) fn checked_span(span: f64) -> Result<f64, SecurityError> {
    if span.is_finite() {
        Ok(span)
    } else {
        Err(SecurityError::InvalidSpan)
    }
}

/// Parse a URL that names a disposable loopback Redis database.
///
/// No credential is accepted: neither the URL nor its password can reach an
/// error message or a log line.
pub fn disposable_redis_config(url: &str) -> Result<SecurityConfig, SecurityError> {
    let invalid = Err(SecurityError::InvalidTestUrl);
    let rest = url
        .strip_prefix("redis://")
        .ok_or(SecurityError::InvalidTestUrl)?;
    if rest.contains('@') || rest.contains('?') || rest.contains('#') {
        return invalid;
    }
    let (authority, database) = rest.split_once('/').ok_or(SecurityError::InvalidTestUrl)?;
    if database.contains('/') || !database.bytes().all(|byte| byte.is_ascii_digit()) {
        return invalid;
    }
    let redis_db = database
        .parse::<i64>()
        .map_err(|_| SecurityError::InvalidTestUrl)?;
    if redis_db <= 0 {
        return invalid;
    }
    let (host, port) = split_authority(authority)?;
    let port = port
        .parse::<u16>()
        .map_err(|_| SecurityError::InvalidTestUrl)?;
    Ok(SecurityConfig {
        redis_enabled: true,
        redis_host: host.to_owned(),
        redis_port: port,
        redis_db,
    })
}

fn split_authority(authority: &str) -> Result<(&str, &str), SecurityError> {
    let (raw_host, port) = authority
        .rsplit_once(':')
        .ok_or(SecurityError::InvalidTestUrl)?;
    let host = if raw_host.starts_with('[') {
        raw_host
            .strip_suffix(']')
            .ok_or(SecurityError::InvalidTestUrl)?
            .trim_start_matches('[')
    } else {
        if raw_host.contains(':') {
            return Err(SecurityError::InvalidTestUrl);
        }
        raw_host
    };
    if !matches!(host, "localhost" | "127.0.0.1" | "::1") {
        return Err(SecurityError::InvalidTestUrl);
    }
    Ok((host, port))
}

/// The store chosen for a login-security deployment and why.
pub struct BackendSelection {
    /// The store the counters will use.
    pub storage: CounterStorage,
    /// Whether a configured shared store could not be reached.
    pub degraded: bool,
    /// The exact fallback error, absent when Redis is off or healthy.
    pub error: Option<SecurityError>,
}

impl std::fmt::Debug for BackendSelection {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("BackendSelection")
            .field("degraded", &self.degraded)
            .field("error", &self.error)
            .finish_non_exhaustive()
    }
}

/// Return the local store when Redis is off, or on failure a local store
/// marked degraded with the named error, so a Redis outage does not refuse
/// every login and the caller can still diagnose it.
pub async fn build_backend(config: &SecurityConfig) -> BackendSelection {
    if !config.redis_enabled {
        return BackendSelection {
            storage: CounterStorage::local(),
            degraded: false,
            error: None,
        };
    }
    match RedisBackend::connect(&config.redis_host, config.redis_port, config.redis_db).await {
        Ok(backend) => BackendSelection {
            storage: CounterStorage::Redis(backend),
            degraded: false,
            error: None,
        },
        Err(error) => BackendSelection {
            storage: CounterStorage::local(),
            degraded: true,
            error: Some(error),
        },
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
            Self::Local(_) => checked_span(window).map(|_| ()),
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
