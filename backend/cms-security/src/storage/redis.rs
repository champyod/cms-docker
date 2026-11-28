//! The shared Redis store behind a deployment that enables it.

use std::collections::BTreeSet;
use std::time::Duration;

use redis::aio::ConnectionManager;
use redis::{
    cmd, pipe, Client, Cmd, ConnectionAddr, ConnectionInfo, FromRedisValue, Pipeline,
    RedisConnectionInfo,
};
use tokio::time::timeout;

use super::checked_span;
use crate::{SecurityError, ATTEMPTS_NAMESPACE, ATTEMPT_LIMIT, COUNTER_NAMESPACE};

const COMMAND_TIMEOUT: Duration = Duration::from_secs(1);
const SCAN_COUNT: usize = 100;

/// Counters in a shared Redis, incremented in one transaction.
#[derive(Clone)]
pub struct RedisBackend {
    connection: ConnectionManager,
}

impl RedisBackend {
    /// Open a connection, prove it with PING, and keep it reconnecting.
    pub async fn connect(host: &str, port: u16, db: u8) -> Result<Self, SecurityError> {
        let info = ConnectionInfo {
            addr: ConnectionAddr::Tcp(host.to_owned(), port),
            redis: RedisConnectionInfo {
                db: i64::from(db),
                username: None,
                password: None,
                protocol: redis::ProtocolVersion::RESP2,
            },
        };
        let client = Client::open(info).map_err(connection_error)?;
        let manager = timeout(COMMAND_TIMEOUT, ConnectionManager::new(client))
            .await
            .map_err(|_| SecurityError::Unreachable)?
            .map_err(connection_error)?;
        let backend = Self {
            connection: manager,
        };
        let mut ping = cmd("PING");
        let _: String = backend.run(&mut ping).await?;
        Ok(backend)
    }

    /// Read a counter and the seconds left in its window.
    pub async fn read(&self, key: &str) -> Result<Option<(u64, f64)>, SecurityError> {
        let name = Self::counter_key(key);
        let mut request = pipe();
        request.cmd("GET").arg(&name).cmd("TTL").arg(&name);
        let (raw, ttl): (Option<String>, i64) = self.run_pipe(&mut request).await?;
        bucket_from_response(raw, ttl)
    }

    /// Store a known count with a window; Python uses SET plus EXPIRE here.
    pub async fn write(&self, key: &str, count: u64, expires_in: f64) -> Result<(), SecurityError> {
        let span = checked_span(expires_in)?;
        let mut request = cmd("SETEX");
        request
            .arg(Self::counter_key(key))
            .arg(expiry_seconds(span))
            .arg(count);
        self.run::<()>(&mut request).await
    }

    /// Add one failure and slide its window in one transaction.
    pub async fn increment(
        &self,
        key: &str,
        window: f64,
        _ban_threshold: u64,
    ) -> Result<u64, SecurityError> {
        let span = checked_span(window)?;
        let name = Self::counter_key(key);
        let mut request = pipe();
        request
            .atomic()
            .cmd("INCR")
            .arg(&name)
            .cmd("EXPIRE")
            .arg(&name)
            .arg(expiry_seconds(span));
        let (count, _): (u64, i64) = self.run_pipe(&mut request).await?;
        Ok(count)
    }

    /// Append one attempt and trim the list in one transaction.
    pub async fn record_attempt(
        &self,
        key: &str,
        entry: &str,
        window: f64,
    ) -> Result<(), SecurityError> {
        let span = checked_span(window)?;
        let name = Self::attempt_key(key);
        let mut request = pipe();
        request
            .atomic()
            .cmd("RPUSH")
            .arg(&name)
            .arg(entry)
            .cmd("EXPIRE")
            .arg(&name)
            .arg(expiry_seconds(span))
            .cmd("LTRIM")
            .arg(&name)
            .arg(-(ATTEMPT_LIMIT as i64))
            .arg(-1);
        self.run_pipe::<()>(&mut request).await
    }

    /// Return the newest attempts, oldest first.
    pub async fn attempts(&self, key: &str) -> Result<Vec<String>, SecurityError> {
        let mut request = cmd("LRANGE");
        request.arg(Self::attempt_key(key)).arg(0).arg(-1);
        self.run::<Vec<String>>(&mut request).await
    }

    /// Forget counters and their attempt lists together.
    pub async fn delete(&self, keys: &[&str]) -> Result<(), SecurityError> {
        if keys.is_empty() {
            return Ok(());
        }
        let names: Vec<String> = keys
            .iter()
            .flat_map(|key| [Self::counter_key(key), Self::attempt_key(key)])
            .collect();
        let mut request = cmd("DEL");
        request.arg(names);
        self.run::<usize>(&mut request).await?;
        Ok(())
    }

    /// Return this namespace's counter keys, stripped and sorted.
    pub async fn keys(&self) -> Result<Vec<String>, SecurityError> {
        let mut cursor = String::from("0");
        let mut found = BTreeSet::new();
        loop {
            let mut request = cmd("SCAN");
            request
                .arg(&cursor)
                .arg("MATCH")
                .arg(format!("{COUNTER_NAMESPACE}*"))
                .arg("COUNT")
                .arg(SCAN_COUNT);
            let (next, batch): (String, Vec<String>) = self.run(&mut request).await?;
            for key in batch {
                if let Some(stripped) = key.strip_prefix(COUNTER_NAMESPACE) {
                    found.insert(stripped.to_owned());
                }
            }
            cursor = next;
            if cursor == "0" {
                return Ok(found.into_iter().collect());
            }
        }
    }

    /// Forget every counter and attempt list in this namespace.
    pub async fn clear(&self) -> Result<(), SecurityError> {
        let keys = self.keys().await?;
        let names: Vec<&str> = keys.iter().map(String::as_str).collect();
        self.delete(&names).await
    }

    async fn run<T: FromRedisValue>(&self, request: &mut Cmd) -> Result<T, SecurityError> {
        let mut connection = self.connection.clone();
        timeout(COMMAND_TIMEOUT, request.query_async::<T>(&mut connection))
            .await
            .map_err(|_| SecurityError::Unreachable)?
            .map_err(command_error)
    }

    async fn run_pipe<T: FromRedisValue>(
        &self,
        request: &mut Pipeline,
    ) -> Result<T, SecurityError> {
        let mut connection = self.connection.clone();
        timeout(COMMAND_TIMEOUT, request.query_async::<T>(&mut connection))
            .await
            .map_err(|_| SecurityError::Unreachable)?
            .map_err(command_error)
    }

    fn counter_key(key: &str) -> String {
        format!("{COUNTER_NAMESPACE}{key}")
    }

    fn attempt_key(key: &str) -> String {
        format!("{ATTEMPTS_NAMESPACE}{key}")
    }
}

fn connection_error(error: redis::RedisError) -> SecurityError {
    use redis::ErrorKind;
    match error.kind() {
        ErrorKind::IoError
        | ErrorKind::AuthenticationFailed
        | ErrorKind::InvalidClientConfig
        | ErrorKind::BusyLoadingError
        | ErrorKind::ClusterDown
        | ErrorKind::ClusterConnectionNotFound
        | ErrorKind::MasterDown
        | ErrorKind::MasterNameNotFoundBySentinel
        | ErrorKind::NoValidReplicasFoundBySentinel => SecurityError::Unreachable,
        _ => SecurityError::Command,
    }
}

fn command_error(error: redis::RedisError) -> SecurityError {
    if error.is_io_error() || connection_error(error) == SecurityError::Unreachable {
        SecurityError::Unreachable
    } else {
        SecurityError::Command
    }
}

fn bucket_from_response(
    raw: Option<String>,
    ttl: i64,
) -> Result<Option<(u64, f64)>, SecurityError> {
    match (raw, ttl) {
        (Some(value), ttl) if ttl >= 0 => {
            let count = value.parse().map_err(|_| SecurityError::MalformedValue)?;
            Ok(Some((count, ttl as f64)))
        }
        _ => Ok(None),
    }
}

fn expiry_seconds(span: f64) -> u64 {
    (span as u64).max(1)
}

#[cfg(test)]
mod tests {
    use super::{bucket_from_response, command_error};
    use crate::SecurityError;

    #[test]
    fn a_zero_second_ttl_is_a_live_zero_second_bucket() {
        assert_eq!(
            bucket_from_response(Some("7".to_owned()), 0),
            Ok(Some((7, 0.0)))
        );
    }

    #[test]
    fn negative_ttls_read_absent() {
        assert_eq!(bucket_from_response(Some("7".to_owned()), -1), Ok(None));
        assert_eq!(bucket_from_response(Some("7".to_owned()), -2), Ok(None));
        assert_eq!(bucket_from_response(None, 900), Ok(None));
    }

    #[test]
    fn an_io_failure_maps_to_unreachable_not_a_command_failure() {
        let error: redis::RedisError = std::io::Error::other("refused").into();
        assert_eq!(command_error(error), SecurityError::Unreachable);
    }

    #[test]
    fn a_malformed_count_is_a_named_error() {
        assert_eq!(
            bucket_from_response(Some("seven".to_owned()), 900),
            Err(SecurityError::MalformedValue)
        );
    }
}
