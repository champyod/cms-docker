//! The shared Redis store behind a deployment that enables it.

use std::collections::BTreeSet;
use std::time::Duration;

use redis::aio::ConnectionManager;
use redis::{
    cmd, pipe, Client, Cmd, ConnectionAddr, ConnectionInfo, FromRedisValue, Pipeline,
    RedisConnectionInfo,
};
use tokio::time::timeout;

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
        let client = Client::open(info).map_err(|_| SecurityError::Unreachable)?;
        let manager = timeout(COMMAND_TIMEOUT, ConnectionManager::new(client))
            .await
            .map_err(|_| SecurityError::Unreachable)?
            .map_err(|_| SecurityError::Unreachable)?;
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
        match (raw, ttl) {
            (Some(value), ttl) if ttl >= 0 => {
                let count = value.parse().map_err(|_| SecurityError::MalformedValue)?;
                Ok(Some((count, ttl as f64)))
            }
            _ => Ok(None),
        }
    }

    /// Store a known count with a window, as Python's SETEX path does.
    pub async fn write(&self, key: &str, count: u64, expires_in: f64) -> Result<(), SecurityError> {
        let mut request = cmd("SETEX");
        request
            .arg(Self::counter_key(key))
            .arg(expiry_seconds(expires_in))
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
        let name = Self::counter_key(key);
        let mut request = pipe();
        request
            .atomic()
            .cmd("INCR")
            .arg(&name)
            .cmd("EXPIRE")
            .arg(&name)
            .arg(expiry_seconds(window));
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
        let name = Self::attempt_key(key);
        let mut request = pipe();
        request
            .atomic()
            .cmd("RPUSH")
            .arg(&name)
            .arg(entry)
            .cmd("EXPIRE")
            .arg(&name)
            .arg(expiry_seconds(window))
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
            .map_err(|_| SecurityError::Command)
    }

    async fn run_pipe<T: FromRedisValue>(
        &self,
        request: &mut Pipeline,
    ) -> Result<T, SecurityError> {
        let mut connection = self.connection.clone();
        timeout(COMMAND_TIMEOUT, request.query_async::<T>(&mut connection))
            .await
            .map_err(|_| SecurityError::Unreachable)?
            .map_err(|_| SecurityError::Command)
    }

    fn counter_key(key: &str) -> String {
        format!("{COUNTER_NAMESPACE}{key}")
    }

    fn attempt_key(key: &str) -> String {
        format!("{ATTEMPTS_NAMESPACE}{key}")
    }
}

fn expiry_seconds(span: f64) -> u64 {
    (span as u64).max(1)
}
