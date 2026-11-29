//! One scenario step dispatched to the public cms-db ledger API.

use cms_db::{
    count_active_by_kind, end_active_blocks, end_block, expire_stale_blocks,
    find_active_login_exemption, list_active_login_exemptions, list_blocks, record_block,
    BlockEventInput, BlockIdentity, BlockKind, BlockQuery, BlockSource,
};
use serde_json::Value;
use sqlx::postgres::PgConnection;
use sqlx::AssertSqlSafe;

use super::{project, timestamp};

/// Read a required string from a step without echoing it.
pub fn text<'a>(step: &'a Value, key: &str) -> Result<&'a str, String> {
    step.get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("a {key} string is required"))
}

fn optional_text(step: &Value, key: &str) -> Option<String> {
    step.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn optional_kind(step: &Value) -> Result<Option<BlockKind>, String> {
    match step.get("kind").and_then(Value::as_str) {
        None => Ok(None),
        Some(value) => BlockKind::parse(value).map(Some).map_err(|e| e.to_string()),
    }
}

/// Execute one step; ledger errors become result objects, as in the oracle.
pub async fn run_step(step: &Value, connection: &mut PgConnection) -> Result<Value, String> {
    match text(step, "op")? {
        "record" => record(step, connection).await,
        "end" => end(step, connection).await,
        "endActive" => end_active(step, connection).await,
        "list" => list(step, connection).await,
        "findExemption" => find(step, connection).await,
        "listExemptions" => Ok(list_active_login_exemptions(connection)
            .await
            .map_err(|e| e.to_string())?
            .iter()
            .map(project)
            .collect()),
        "expire" => {
            let now = timestamp(text(step, "now")?)?;
            expire_stale_blocks(connection, now)
                .await
                .map(Value::from)
                .map_err(|e| e.to_string())
        }
        "count" => counts(connection).await,
        "raw" => {
            let sql = text(step, "sql")?.to_owned();
            sqlx::raw_sql(AssertSqlSafe(sql))
                .execute(connection)
                .await
                .map_err(|_| "the raw scenario statement was refused".to_owned())?;
            Ok(Value::Null)
        }
        other => Err(format!("unknown scenario operation: {other}")),
    }
}

async fn record(step: &Value, connection: &mut PgConnection) -> Result<Value, String> {
    let source = BlockSource::parse(text(step, "source")?).map_err(|e| e.to_string())?;
    let input = BlockEventInput {
        kind: optional_kind(step)?.ok_or_else(|| "a kind is required".to_owned())?,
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
        .map_err(|e| e.to_string())?;
    Ok(project(&block))
}

async fn end(step: &Value, connection: &mut PgConnection) -> Result<Value, String> {
    let Ok(id) = text(step, "id")?.parse::<i64>() else {
        return Ok(Value::Null);
    };
    let admin_id = step
        .get("adminId")
        .and_then(Value::as_i64)
        .ok_or_else(|| "an adminId is required".to_owned())? as i32;
    let now = timestamp(text(step, "now")?)?;
    let closed = end_block(connection, id, admin_id, now)
        .await
        .map_err(|e| e.to_string())?;
    Ok(closed.as_ref().map(project).unwrap_or(Value::Null))
}

async fn end_active(step: &Value, connection: &mut PgConnection) -> Result<Value, String> {
    let identity = BlockIdentity {
        kind: optional_kind(step)?.ok_or_else(|| "a kind is required".to_owned())?,
        ip: optional_text(step, "ip"),
        subject: optional_text(step, "subject"),
    };
    let admin_id = step.get("adminId").and_then(Value::as_i64).unwrap_or(0) as i32;
    let now = timestamp(text(step, "now")?)?;
    let count = end_active_blocks(connection, identity, admin_id, now)
        .await
        .map_err(|e| e.to_string())?;
    Ok(Value::from(count))
}

async fn list(step: &Value, connection: &mut PgConnection) -> Result<Value, String> {
    let query = BlockQuery {
        kind: optional_kind(step)?,
        active: step.get("active").and_then(Value::as_bool),
        limit: step.get("limit").and_then(Value::as_i64),
    };
    let rows = list_blocks(connection, query)
        .await
        .map_err(|e| e.to_string())?;
    Ok(rows.iter().map(project).collect())
}

async fn find(step: &Value, connection: &mut PgConnection) -> Result<Value, String> {
    let found = find_active_login_exemption(connection, text(step, "subject")?, text(step, "ip")?)
        .await
        .map_err(|e| e.to_string())?;
    Ok(found.as_ref().map(project).unwrap_or(Value::Null))
}

async fn counts(connection: &mut PgConnection) -> Result<Value, String> {
    let counts = count_active_by_kind(connection)
        .await
        .map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "waf": counts.waf,
        "fail2ban": counts.fail2ban,
        "login_lockout": counts.login_lockout,
        "login_exemption": counts.login_exemption,
    }))
}
