//! Degraded construction and refusal handlers for the scenario interpreter.

use cms_security::{
    build_backend, is_loopback, locked_refusal, refusal_for_outcome, registration_refusal,
    CaptchaOutcome, LoginAttemptContext, LoginFailureCounters, SecurityConfig,
};
use serde_json::{json, Value};

use super::steps::text;
use super::ReplayError;

pub(super) async fn degraded_step() -> Result<Value, ReplayError> {
    let local_config = SecurityConfig::default();
    let local_selection = build_backend(&local_config).await;
    let local_has_attempts = local_selection.storage.has_attempts();
    let local_degraded = local_selection.degraded;
    let local = local_selection.storage;
    let unreachable = SecurityConfig {
        redis_enabled: true,
        redis_host: String::from("127.0.0.1"),
        redis_port: 1,
        redis_db: 15,
    };
    let fallback_selection = build_backend(&unreachable).await;
    let fallback_has_attempts = fallback_selection.storage.has_attempts();
    let configured_degraded = fallback_selection.degraded;
    let fallback = fallback_selection.storage;
    let first = LoginFailureCounters::new(local, local_degraded);
    let second = LoginFailureCounters::new(fallback, configured_degraded);
    first
        .record_failure("local", "ip", None)
        .await
        .map_err(|_| ReplayError::Storage)?;
    second
        .record_failure("degraded", "ip", None)
        .await
        .map_err(|_| ReplayError::Storage)?;
    Ok(json!({
        "local_degraded": local_degraded,
        "configured_degraded": configured_degraded,
        "local_has_attempts": local_has_attempts,
        "degraded_has_attempts": fallback_has_attempts,
        "local_count": first.count("local", "ip").await.map_err(|_| ReplayError::Storage)?,
        "degraded_count": second.count("degraded", "ip").await
            .map_err(|_| ReplayError::Storage)?,
    }))
}

pub(super) fn loopback_step(step: &Value) -> Result<Value, ReplayError> {
    let values = step["values"].as_array().ok_or(ReplayError::Step)?;
    let mut result = Vec::new();
    for value in values {
        result.push(Value::Bool(is_loopback(text(value, "ip")?)));
    }
    Ok(json!({"value": result}))
}

pub(super) fn refusal_step(step: &Value) -> Result<Value, ReplayError> {
    let refusal = match text(step, "kind")? {
        "locked" => {
            let span = step["retry_after"].as_f64().ok_or(ReplayError::Step)?;
            Some(locked_refusal(span))
        }
        "constant" => match text(step, "constant")? {
            "credentials" => Some(cms_security::CREDENTIALS),
            "challenge" => Some(cms_security::CHALLENGE_FAILED),
            "unavailable" => Some(cms_security::UNAVAILABLE),
            _ => return Err(ReplayError::Step),
        },
        "login" => refusal_for_outcome(outcome(step)?),
        _ => registration_refusal(outcome(step)?),
    };
    Ok(refusal
        .map(|value| {
            json!({
                "reason": value.reason,
                "message": value.message,
                "status": value.status,
                "body": value.body(),
            })
        })
        .unwrap_or(Value::Null))
}

fn outcome(step: &Value) -> Result<CaptchaOutcome, ReplayError> {
    match text(step, "outcome")? {
        "allowed" => Ok(CaptchaOutcome::ALLOWED),
        "challenge" => Ok(CaptchaOutcome::CHALLENGE_FAILED),
        "unreachable" => Ok(CaptchaOutcome::PROVIDER_UNREACHABLE),
        _ => Err(ReplayError::Step),
    }
}

pub(super) fn attempt_context(step: &Value) -> Result<Option<LoginAttemptContext>, ReplayError> {
    let Some(context) = step.get("context") else {
        return Ok(None);
    };
    if context.is_null() {
        return Ok(None);
    }
    let ua = match &context["ua"] {
        Value::Null => None,
        Value::String(value) => Some(value.clone()),
        _ => return Err(ReplayError::Step),
    };
    Ok(Some(LoginAttemptContext::new(
        text(context, "surface_key")?,
        text(context, "path")?,
        ua,
    )))
}
