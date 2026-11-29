//! Scenario replay shared by the Rust oracle: errors, parsing and projection.

use chrono::NaiveDateTime;
use cms_db::SecurityBlock;
use serde_json::{json, Value};
use sqlx::postgres::PgConnection;

mod steps;

/// The environment variable that must name the scratch Rust database.
pub const URL_ENV: &str = "CMS_DB_TEST_URL";

/// A named replay failure, with driver and parser sources kept intact.
#[derive(Debug, thiserror::Error)]
pub enum ReplayError {
    /// A missing argument, path or unreadable scenario file.
    #[error("environment: {0}")]
    Env(String),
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
    /// A step or domain error carrying its exact panel text.
    #[error("{0}")]
    Step(String),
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

/// Accept only a loopback PostgreSQL URL naming a scratch database.
pub fn validate_url(raw: &str) -> Result<(), ReplayError> {
    let (scheme, rest) = raw
        .split_once("://")
        .ok_or_else(|| ReplayError::Url("the scratch URL has no scheme".to_owned()))?;
    if scheme != "postgres" && scheme != "postgresql" {
        return Err(ReplayError::Url(
            "the scratch URL must be a PostgreSQL URL".to_owned(),
        ));
    }
    let authority = rest.split('/').next().unwrap_or("");
    let host = authority
        .rsplit('@')
        .next()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("");
    if !matches!(host, "127.0.0.1" | "localhost" | "::1") {
        return Err(ReplayError::Url(
            "the scratch URL must use a loopback host".to_owned(),
        ));
    }
    let name = rest
        .split('/')
        .nth(1)
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("");
    if !name.contains("test") {
        return Err(ReplayError::Url(
            "the scratch URL must name a database with test in it".to_owned(),
        ));
    }
    Ok(())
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
