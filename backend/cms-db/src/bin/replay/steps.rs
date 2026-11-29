//! One scenario step dispatched to the public cms-db ledger API.

use cms_db::{
    count_active_by_kind, end_active_blocks, end_block, expire_stale_blocks,
    find_active_login_exemption, list_active_login_exemptions, list_blocks, record_block,
    BlockEventInput, BlockIdentity, BlockKind, BlockQuery, BlockSource,
};
use serde_json::Value;
use sqlx::postgres::PgConnection;
use sqlx::AssertSqlSafe;

use super::{project, timestamp, ReplayError};

fn step_error(message: impl Into<String>) -> ReplayError {
    ReplayError::Step(message.into())
}

/// Read a required string from a step without echoing it.
pub fn text<'a>(step: &'a Value, key: &str) -> Result<&'a str, ReplayError> {
    step.get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| step_error(format!("a {key} string is required")))
}

fn optional_text(step: &Value, key: &str) -> Option<String> {
    step.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn optional_kind(step: &Value) -> Result<Option<BlockKind>, ReplayError> {
    match step.get("kind").and_then(Value::as_str) {
        None => Ok(None),
        Some(value) => BlockKind::parse(value)
            .map(Some)
            .map_err(|error| step_error(error.to_string())),
    }
}

fn admin_id(step: &Value) -> Result<i32, ReplayError> {
    let raw = step
        .get("adminId")
        .and_then(Value::as_i64)
        .ok_or_else(|| step_error("an adminId is required"))?;
    i32::try_from(raw).map_err(|_| step_error("an adminId does not fit in i32"))
}

/// Execute one step; ledger errors become result objects, as in the oracle.
pub async fn run_step(step: &Value, connection: &mut PgConnection) -> Result<Value, ReplayError> {
    match text(step, "op")? {
        "record" => record(step, connection).await,
        "end" => end(step, connection).await,
        "endActive" => end_active(step, connection).await,
        "list" => list(step, connection).await,
        "findExemption" => find(step, connection).await,
        "listExemptions" => Ok(list_active_login_exemptions(connection)
            .await
            .map_err(|error| step_error(error.to_string()))?
            .iter()
            .map(project)
            .collect()),
        "expire" => {
            let now = timestamp(text(step, "now")?)?;
            Ok(Value::from(
                expire_stale_blocks(connection, now)
                    .await
                    .map_err(|error| step_error(error.to_string()))?,
            ))
        }
        "count" => counts(connection).await,
        "raw" => {
            let sql = text(step, "sql")?.to_owned();
            sqlx::raw_sql(AssertSqlSafe(sql))
                .execute(connection)
                .await?;
            Ok(Value::Null)
        }
        other => Err(step_error(format!("unknown scenario operation: {other}"))),
    }
}

async fn record(step: &Value, connection: &mut PgConnection) -> Result<Value, ReplayError> {
    let source =
        BlockSource::parse(text(step, "source")?).map_err(|error| step_error(error.to_string()))?;
    let input = BlockEventInput {
        kind: optional_kind(step)?.ok_or_else(|| step_error("a kind is required"))?,
        source,
        ip: optional_text(step, "ip"),
        subject: optional_text(step, "subject"),
        detail: step.get("detail").cloned(),
        started_at: timestamp(text(step, "startedAt")?)?,
        expires_at: step
            .get("expiresAt")
            .and_then(Value::as_str)
            .map(timestamp)
            .transpose()?,
    };
    let block = record_block(connection, input)
        .await
        .map_err(|error| step_error(error.to_string()))?;
    Ok(project(&block))
}

async fn end(step: &Value, connection: &mut PgConnection) -> Result<Value, ReplayError> {
    let Ok(id) = text(step, "id")?.parse::<i64>() else {
        return Ok(Value::Null);
    };
    let now = timestamp(text(step, "now")?)?;
    let closed = end_block(connection, id, admin_id(step)?, now)
        .await
        .map_err(|error| step_error(error.to_string()))?;
    Ok(closed.as_ref().map(project).unwrap_or(Value::Null))
}

async fn end_active(step: &Value, connection: &mut PgConnection) -> Result<Value, ReplayError> {
    let identity = BlockIdentity {
        kind: optional_kind(step)?.ok_or_else(|| step_error("a kind is required"))?,
        ip: optional_text(step, "ip"),
        subject: optional_text(step, "subject"),
    };
    let now = timestamp(text(step, "now")?)?;
    let count = end_active_blocks(connection, identity, admin_id(step)?, now)
        .await
        .map_err(|error| step_error(error.to_string()))?;
    Ok(Value::from(count))
}

async fn list(step: &Value, connection: &mut PgConnection) -> Result<Value, ReplayError> {
    let query = BlockQuery {
        kind: optional_kind(step)?,
        active: step.get("active").and_then(Value::as_bool),
        limit: step.get("limit").and_then(Value::as_i64),
    };
    let rows = list_blocks(connection, query)
        .await
        .map_err(|error| step_error(error.to_string()))?;
    Ok(rows.iter().map(project).collect())
}

async fn find(step: &Value, connection: &mut PgConnection) -> Result<Value, ReplayError> {
    let found = find_active_login_exemption(connection, text(step, "subject")?, text(step, "ip")?)
        .await
        .map_err(|error| step_error(error.to_string()))?;
    Ok(found.as_ref().map(project).unwrap_or(Value::Null))
}

async fn counts(connection: &mut PgConnection) -> Result<Value, ReplayError> {
    let counts = count_active_by_kind(connection)
        .await
        .map_err(|error| step_error(error.to_string()))?;
    Ok(serde_json::json!({
        "waf": counts.waf,
        "fail2ban": counts.fail2ban,
        "login_lockout": counts.login_lockout,
        "login_exemption": counts.login_exemption,
    }))
}
