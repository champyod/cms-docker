//! The contest columns a patch names, converted the way the panel's repository converts them:
//! "absent" keeps a column, an explicit null clears one, and the limit family's 0 is "no limit".

use serde_json::{Map, Value};

use crate::json;

/// Every column the write names, with the value the panel's own conversion produces. A `None`
/// value is SQL NULL: for the COALESCE columns the caller skipped the field, for the rest it is a
/// real clear.
pub(crate) fn assignments_of(
    data: &Map<String, Value>,
) -> Vec<(&'static str, &'static str, Option<String>)> {
    let mut out = Vec::new();
    let mut keep = |column: &'static str, cast: &'static str, value: Option<String>| {
        out.push((column, cast, value));
    };
    for (column, cast) in [
        ("name", "::varchar"),
        ("description", "::varchar"),
        ("timezone", "::varchar"),
        ("token_mode", "::token_mode"),
        ("start", "::timestamp"),
        ("stop", "::timestamp"),
        ("analysis_start", "::timestamp"),
        ("analysis_stop", "::timestamp"),
        ("evaluation_final_open_at", "::timestamp"),
    ] {
        if let Some(value) = data.get(column) {
            if !value.is_null() {
                keep(column, cast, scalar(value));
            }
        }
    }
    for (column, cast) in [
        ("allowed_localizations", "::text[]"),
        ("languages", "::text[]"),
    ] {
        if let Some(Value::Array(items)) = data.get(column) {
            keep(column, cast, Some(array_literal(items)));
        }
    }
    for column in [
        "submissions_download_allowed",
        "allow_questions",
        "allow_user_tests",
        "allow_unofficial_submission_before_analysis_mode",
        "block_hidden_participations",
        "allow_password_authentication",
        "allow_registration",
        "ip_restriction",
        "ip_autologin",
        "analysis_enabled",
        "is_active",
    ] {
        if let Some(value) = data.get(column) {
            if !value.is_null() {
                keep(column, "::boolean", Some(truthy(value).to_string()));
            }
        }
    }
    for column in ["score_precision", "token_gen_initial", "token_gen_number"] {
        if let Some(value) = data.get(column) {
            if !value.is_null() {
                keep(column, "::integer", Some(number_value(value).to_string()));
            }
        }
    }
    if let Some(value) = data.get("queue_fairness_penalty_seconds") {
        if !value.is_null() {
            keep(
                "queue_fairness_penalty_seconds",
                "::integer",
                Some(format!("{}", number_value(value).max(0.0))),
            );
        }
    }
    for column in [
        "token_max_number",
        "max_submission_number",
        "max_user_test_number",
        "token_gen_max",
    ] {
        if let Some(value) = data.get(column) {
            keep(column, "::integer", limit_value(value));
        }
    }
    for (column, unit) in [
        ("min_submission_interval", "seconds"),
        ("min_user_test_interval", "seconds"),
        ("per_user_time", "seconds"),
        ("min_submission_interval_grace_period", "seconds"),
    ] {
        if let Some(value) = data.get(column) {
            keep(column, "::interval", interval_value(value, unit));
        }
    }
    for (column, unit) in [
        ("token_min_interval", "seconds"),
        ("token_gen_interval", "minutes"),
    ] {
        if let Some(value) = data.get(column) {
            let seconds = number_value(value);
            let seconds = if seconds.is_nan() { 0.0 } else { seconds };
            keep(
                column,
                "::interval",
                Some(format!("{} {unit}", seconds as i64)),
            );
        }
    }
    for column in [
        "evaluation_throttle_delay_s",
        "evaluation_throttle_window_s",
        "evaluation_throttle_max",
    ] {
        if let Some(value) = data.get(column) {
            let number = number_value(value);
            let whole = if number.is_nan() || number < 0.0 || number.fract() != 0.0 {
                0.0
            } else {
                number
            };
            keep(column, "::integer", Some(format!("{}", whole as i64)));
        }
    }
    if data.contains_key("evaluation_final_open") {
        let flag = data
            .get("evaluation_final_open")
            .map(truthy)
            .unwrap_or(false);
        keep("evaluation_final_open", "::boolean", Some(flag.to_string()));
    }
    out
}

fn scalar(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        Value::Bool(flag) => Some(flag.to_string()),
        other => other.as_str().map(str::to_owned),
    }
}

fn truthy(value: &Value) -> bool {
    match value {
        Value::Bool(flag) => *flag,
        Value::Null => false,
        Value::Number(number) => number.as_f64().is_some_and(|number| number != 0.0),
        Value::String(text) => !text.is_empty(),
        Value::Array(items) => !items.is_empty(),
        Value::Object(map) => !map.is_empty(),
    }
}

/// `normalizeLimitValue`: a positive whole number is a limit, and everything else is "no limit".
fn limit_value(value: &Value) -> Option<String> {
    let number = number_value(value);
    if !number.is_finite() || number.fract() != 0.0 || number <= 0.0 {
        return None;
    }
    Some(format!("{}", number as i64))
}

fn interval_value(value: &Value, unit: &str) -> Option<String> {
    limit_value(value).map(|seconds| format!("{seconds} {unit}"))
}

/// A Postgres array literal for the text[] columns, quoted so a value with a comma or brace stays
/// one element.
fn array_literal(items: &[Value]) -> String {
    let elements: Vec<String> = items
        .iter()
        .map(|item| {
            let text = scalar(item).unwrap_or_default();
            format!("\"{}\"", text.replace('\\', "\\\\").replace('"', "\\\""))
        })
        .collect();
    format!("{{{}}}", elements.join(","))
}

pub(crate) fn number_value(value: &Value) -> f64 {
    match value {
        Value::Number(number) => number.as_f64().unwrap_or(f64::NAN),
        Value::String(text) => json::js_number(Some(text)),
        Value::Bool(flag) => {
            if *flag {
                1.0
            } else {
                0.0
            }
        }
        Value::Null => 0.0,
        _ => f64::NAN,
    }
}
