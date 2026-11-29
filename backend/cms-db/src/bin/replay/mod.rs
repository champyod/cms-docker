//! Scenario replay shared by the Rust oracle: errors, parsing and projection.

use chrono::NaiveDateTime;
use cms_db::{SecurityBlock, SecurityBlockError};
use serde_json::{json, Value};
use sqlx::postgres::PgConnection;

mod steps;

/// The environment variable that must name the scratch Rust database.
pub const URL_ENV: &str = "CMS_DB_TEST_URL";

/// A named replay failure, with driver and parser sources kept intact.
#[derive(Debug, thiserror::Error)]
pub enum ReplayError {
    /// A missing argument or scenario path.
    #[error("environment: {0}")]
    Env(String),
    /// A file or runtime I/O failure with its source intact.
    #[error("I/O: {0}")]
    Io(#[from] std::io::Error),
    /// A URL that is not an explicit scratch PostgreSQL URL.
    #[error("URL: {0}")]
    Url(String),
    /// JSON that could not be parsed.
    #[error("scenario: {0}")]
    Scenario(#[from] serde_json::Error),
    /// A scenario document of the wrong shape.
    #[error("scenario: {0}")]
    Shape(String),
    /// A timestamp that is not millisecond aligned.
    #[error("timestamp: {0}")]
    Timestamp(#[from] chrono::ParseError),
    /// A refused connection; the URL stays out of the message.
    #[error("the scratch database refused a connection")]
    Connect(#[source] sqlx::Error),
    /// A refused statement with its driver source intact.
    #[error("database: {0}")]
    Database(#[from] sqlx::Error),
    /// A ledger domain error; Display is the exact panel text.
    #[error("{0}")]
    Step(#[from] SecurityBlockError),
    /// A malformed field in the scenario, not a domain error.
    #[error("{0}")]
    StepMessage(String),
}

/// One machine-readable scenario shared with the TypeScript oracle.
pub struct Scenario {
    steps: Vec<Value>,
}

impl Scenario {
    /// Parse a scenario without trusting any field beyond its declared shape.
    pub fn parse(raw: &str) -> Result<Self, ReplayError> {
        let document: Value = raw.parse()?;
        let steps = document
            .get("steps")
            .and_then(Value::as_array)
            .ok_or_else(|| ReplayError::Shape("scenario carries no steps array".to_owned()))?
            .clone();
        Ok(Self { steps })
    }

    /// Run every step; a step error becomes its exact domain text in the report.
    pub async fn run(&self, connection: &mut PgConnection) -> Result<Value, ReplayError> {
        let mut results = Vec::with_capacity(self.steps.len());
        for step in &self.steps {
            let op = steps::text(step, "op")?.to_owned();
            let result = match steps::run_step(step, connection).await {
                Ok(value) => value,
                Err(error) => json!({ "error": error.to_string() }),
            };
            results.push(json!({ "op": op, "result": result }));
        }
        Ok(json!({ "steps": results }))
    }
}

fn loopback_host(authority: &str) -> Result<&str, ReplayError> {
    let hostport = authority.rsplit('@').next().unwrap_or("");
    if let Some(bracketed) = hostport.strip_prefix('[') {
        return bracketed
            .split_once(']')
            .map(|(host, _)| host)
            .ok_or_else(|| ReplayError::Url("the scratch URL has an unclosed host".to_owned()));
    }
    Ok(hostport.split(':').next().unwrap_or(""))
}

fn scratch_name(path: &str) -> Result<&str, ReplayError> {
    let name = path;
    if name.is_empty() || name.contains('/') {
        return Err(ReplayError::Url(
            "the scratch URL must name one database".to_owned(),
        ));
    }
    if !name.contains("test") {
        return Err(ReplayError::Url(
            "the scratch URL must name a database with test in it".to_owned(),
        ));
    }
    Ok(name)
}

/// Accept only a loopback PostgreSQL URL naming a scratch database.
pub fn validate_url(raw: &str) -> Result<(), ReplayError> {
    if raw.contains('?') || raw.contains('#') {
        return Err(ReplayError::Url(
            "the scratch URL must not carry a query or fragment".to_owned(),
        ));
    }
    let (scheme, rest) = raw
        .split_once("://")
        .ok_or_else(|| ReplayError::Url("the scratch URL has no scheme".to_owned()))?;
    if scheme != "postgres" && scheme != "postgresql" {
        return Err(ReplayError::Url(
            "the scratch URL must be a PostgreSQL URL".to_owned(),
        ));
    }
    let (authority, path) = rest
        .split_once('/')
        .ok_or_else(|| ReplayError::Url("the scratch URL names no database".to_owned()))?;
    let host = loopback_host(authority)?;
    if !matches!(host, "127.0.0.1" | "localhost" | "::1") {
        return Err(ReplayError::Url(
            "the scratch URL must use a loopback host".to_owned(),
        ));
    }
    scratch_name(path).map(|_| ())
}

/// Parse a millisecond-aligned scenario timestamp into a timestamp(3) value.
pub fn timestamp(text: &str) -> Result<NaiveDateTime, ReplayError> {
    Ok(NaiveDateTime::parse_from_str(
        text,
        "%Y-%m-%dT%H:%M:%S%.3fZ",
    )?)
}

/// The panel's projection: no `surface_id`, `ended_at`, `ended_by` or `created_at`.
pub fn project(block: &SecurityBlock) -> Value {
    json!({
        "id": block.id.to_string(),
        "kind": block.kind.as_str(),
        "source": block.source.as_str(),
        "ip": block.ip,
        "subject": block.subject,
        "detail": block.detail.as_ref().map(|value| value.0.clone()),
        "startedAt": block.started_at.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string(),
        "expiresAt": block.expires_at.map(|at| at.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string()),
        "active": block.active,
    })
}

#[cfg(test)]
mod tests {
    use super::validate_url;

    #[test]
    fn bracketed_ipv6_loopback_is_accepted() {
        let raw = "postgresql://u:p@[::1]:5432/cms_test_v6";
        assert!(validate_url(raw).is_ok());
    }

    #[test]
    fn non_loopback_and_multi_segment_urls_are_refused() {
        for raw in [
            "postgresql://u:p@203.0.113.10:5432/cms_test_x",
            "postgresql://u:p@127.0.0.1:5432/cms_test_x/extra",
        ] {
            assert!(validate_url(raw).is_err(), "URL {raw} was accepted");
        }
    }

    #[test]
    fn query_and_fragment_are_refused() {
        for suffix in ["?sslmode=disable", "#fragment"] {
            let raw = format!("postgresql://u:p@127.0.0.1:5432/cms_test_x{suffix}");
            assert!(validate_url(&raw).is_err(), "suffix {suffix} was accepted");
        }
    }
}
