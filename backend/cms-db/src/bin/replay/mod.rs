//! Scenario replay shared by the Rust oracle: parsing, projection and URL guard.

use chrono::NaiveDateTime;
use cms_db::SecurityBlock;
use serde_json::{json, Value};
use sqlx::postgres::PgConnection;

mod steps;

/// The environment variable that must name the scratch Rust database.
pub const URL_ENV: &str = "CMS_DB_TEST_URL";

/// One machine-readable scenario shared with the TypeScript oracle.
pub struct Scenario {
    steps: Vec<Value>,
}

impl Scenario {
    /// Parse a scenario without trusting any field beyond its declared shape.
    pub fn parse(raw: &str) -> Result<Self, String> {
        let document: Value = raw
            .parse()
            .map_err(|_| "scenario is not valid JSON".to_owned())?;
        let steps = document
            .get("steps")
            .and_then(Value::as_array)
            .ok_or_else(|| "scenario carries no steps array".to_owned())?
            .clone();
        Ok(Self { steps })
    }

    /// Run every step and return the canonical result document.
    pub async fn run(&self, connection: &mut PgConnection) -> Result<Value, String> {
        let mut results = Vec::with_capacity(self.steps.len());
        for step in &self.steps {
            let op = steps::text(step, "op")?.to_owned();
            let result = match steps::run_step(step, connection).await {
                Ok(value) => value,
                Err(message) => json!({ "error": message }),
            };
            results.push(json!({ "op": op, "result": result }));
        }
        Ok(json!({ "steps": results }))
    }
}

/// Accept only a loopback PostgreSQL URL naming a scratch database.
pub fn validate_url(raw: &str) -> Result<(), String> {
    let (scheme, rest) = raw
        .split_once("://")
        .ok_or_else(|| "the scratch URL has no scheme".to_owned())?;
    if scheme != "postgres" && scheme != "postgresql" {
        return Err("the scratch URL must be a PostgreSQL URL".to_owned());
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
        return Err("the scratch URL must use a loopback host".to_owned());
    }
    let name = rest
        .split('/')
        .nth(1)
        .unwrap_or("")
        .split('?')
        .next()
        .unwrap_or("");
    if !name.contains("test") {
        return Err("the scratch URL must name a database with test in it".to_owned());
    }
    Ok(())
}

/// Parse a millisecond-aligned scenario timestamp into a timestamp(3) value.
pub fn timestamp(text: &str) -> Result<NaiveDateTime, String> {
    NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.3fZ")
        .map_err(|_| "a scenario timestamp is not millisecond aligned".to_owned())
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
