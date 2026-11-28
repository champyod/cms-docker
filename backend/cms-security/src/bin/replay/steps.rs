//! Counter and store handlers for the shared scenario interpreter.

use cms_security::{CounterStorage, LoginFailureCounters};
use redis::aio::MultiplexedConnection;
use redis::cmd;
use serde_json::{json, Value};

use super::extra::attempt_context;
use super::ReplayError;

pub(super) async fn counter_step(
    counters: &LoginFailureCounters,
    step: &Value,
) -> Result<Value, ReplayError> {
    match text(step, "op")? {
        "keys" => after_clear(counters).await,
        "clear" => {
            counters.clear().await.map_err(|_| ReplayError::Storage)?;
            after_clear(counters).await
        }
        _ => {
            let username = text(step, "username")?;
            let ip = text(step, "ip")?;
            subject_step(counters, step, username, ip).await
        }
    }
}

async fn subject_step(
    counters: &LoginFailureCounters,
    step: &Value,
    username: &str,
    ip: &str,
) -> Result<Value, ReplayError> {
    match text(step, "op")? {
        "record_failure" => {
            let context = attempt_context(step)?;
            let crossing = counters
                .record_failure(username, ip, context.as_ref())
                .await
                .map_err(|_| ReplayError::Storage)?;
            let report = crossing.map(|value| {
                json!({
                    "username": value.username,
                    "ip": value.ip,
                    "window_seconds": value.window_seconds,
                    "crossed_threshold": value.crossed_threshold,
                })
            });
            Ok(json!({
                "crossing": report,
                "count": counters.count(username, ip).await.map_err(|_| ReplayError::Storage)?,
                "limited": counters.is_limited(username, ip).await
                    .map_err(|_| ReplayError::Storage)?,
            }))
        }
        "clear_for" => {
            counters
                .clear_for(username, ip)
                .await
                .map_err(|_| ReplayError::Storage)?;
            after_clear(counters).await
        }
        "record_success" => {
            counters
                .record_success(username, ip)
                .await
                .map_err(|_| ReplayError::Storage)?;
            after_clear(counters).await
        }
        "count" => Ok(json!({
            "value": counters.count(username, ip).await.map_err(|_| ReplayError::Storage)?
        })),
        "is_limited" => Ok(json!({
            "value": counters.is_limited(username, ip).await.map_err(|_| ReplayError::Storage)?
        })),
        _ => Ok(json!({
            "value": retry_category(counters.retry_after(username, ip).await
                .map_err(|_| ReplayError::Storage)?)
        })),
    }
}

async fn after_clear(counters: &LoginFailureCounters) -> Result<Value, ReplayError> {
    let keys = counters.keys().await.map_err(|_| ReplayError::Storage)?;
    Ok(json!({"keys": keys}))
}

pub(super) async fn store_step(
    storage: &CounterStorage,
    step: &Value,
) -> Result<Value, ReplayError> {
    let key = text(step, "key")?;
    match text(step, "op")? {
        "write" => {
            let count = step["count"].as_u64().ok_or(ReplayError::Step)?;
            let span = step["expires_in"].as_f64().ok_or(ReplayError::Step)?;
            storage
                .write(key, count, span)
                .await
                .map_err(|_| ReplayError::Storage)?;
            Ok(json!({"ok": true}))
        }
        "read" => match storage.read(key).await.map_err(|_| ReplayError::Storage)? {
            Some((count, ttl)) => Ok(json!({
                "value": {"count": count, "ttl": ttl_category(ttl)}
            })),
            None => Ok(json!({"value": null})),
        },
        _ => {
            let entries = storage
                .attempts(key)
                .await
                .map_err(|_| ReplayError::Storage)?;
            let mut normalized = Vec::new();
            for entry in entries {
                let mut value: Value =
                    serde_json::from_str(&entry).map_err(|_| ReplayError::Storage)?;
                value["at"] = json!("<epoch-ms>");
                normalized.push(value);
            }
            Ok(json!({"value": normalized}))
        }
    }
}

pub(super) async fn raw_step(
    connection: &mut MultiplexedConnection,
    step: &Value,
) -> Result<Value, ReplayError> {
    match text(step, "op")? {
        "seed_foreign" => {
            cmd("SET")
                .arg("cms:other:keep")
                .arg("1")
                .query_async::<()>(connection)
                .await
                .map_err(|_| ReplayError::Redis)?;
            cmd("SET")
                .arg("cms:login-attempts:keep")
                .arg("[]")
                .query_async::<()>(connection)
                .await
                .map_err(|_| ReplayError::Redis)?;
            Ok(json!({"ok": true}))
        }
        "seed_no_expiry" => seed(connection, text(step, "key")?, "3").await,
        "seed_ttl_zero" => {
            cmd("PSETEX")
                .arg(text(step, "key")?)
                .arg(100)
                .arg("7")
                .query_async::<()>(connection)
                .await
                .map_err(|_| ReplayError::Redis)?;
            Ok(json!({"ok": true}))
        }
        _ => {
            let value: Option<String> = cmd("GET")
                .arg(text(step, "key")?)
                .query_async(connection)
                .await
                .map_err(|_| ReplayError::Redis)?;
            Ok(json!({"value": value}))
        }
    }
}

async fn seed(
    connection: &mut MultiplexedConnection,
    key: &str,
    value: &str,
) -> Result<Value, ReplayError> {
    cmd("SET")
        .arg(key)
        .arg(value)
        .query_async::<()>(connection)
        .await
        .map_err(|_| ReplayError::Redis)?;
    Ok(json!({"ok": true}))
}

pub(super) fn text<'a>(value: &'a Value, key: &str) -> Result<&'a str, ReplayError> {
    value[key].as_str().ok_or(ReplayError::Step)
}

fn retry_category(seconds: f64) -> &'static str {
    if seconds <= 0.0 {
        "absent"
    } else if seconds <= 900.0 {
        "positive-within-window"
    } else {
        "out-of-window"
    }
}

fn ttl_category(seconds: f64) -> &'static str {
    if seconds == 0.0 {
        "zero"
    } else if seconds > 0.0 && seconds <= 900.0 {
        "positive-within-window"
    } else {
        "absent"
    }
}
