//! `validateContestData` and the constraint catalogue: the checks the panel runs before the write
//! and the field each refused constraint names.

use serde_json::{Map, Value};

use crate::contest_fields;
use crate::{civil, json};

pub(crate) fn error_entry(field: &str, message: &str, code: &str) -> String {
    format!(
        "{{\"field\":{},\"message\":{},\"code\":{}}}",
        json::string(field),
        json::string(message),
        json::string(code)
    )
}

/// `validateContestData`, in the order the panel applies the checks.
pub(crate) fn validation_errors(data: &Map<String, Value>) -> Option<String> {
    let mut errors: Vec<String> = Vec::new();
    if let Some(value) = data.get("name") {
        if !value.is_string() || !is_contest_name(value.as_str().unwrap_or_default()) {
            errors.push(error_entry(
                "name",
                crate::contests::NAME_MESSAGE,
                "invalid_name",
            ));
        }
    }
    for (from, to, field, code) in [
        ("start", "stop", "stop", "contests_check"),
        (
            "stop",
            "analysis_start",
            "analysis_start",
            "contests_check1",
        ),
        (
            "analysis_start",
            "analysis_stop",
            "analysis_stop",
            "contests_check2",
        ),
    ] {
        let (Some(from), Some(to)) = (data.get(from), data.get(to)) else {
            continue;
        };
        let (Some(from), Some(to)) = (instant(from), instant(to)) else {
            continue;
        };
        if from > to {
            errors.push(error_entry(field, constraint_message(code), code));
        }
    }
    for (field, code, positive, negative_message) in [
        (
            "score_precision",
            "contests_score_precision_check",
            false,
            None,
        ),
        (
            "token_gen_initial",
            "contests_token_gen_initial_check",
            false,
            None,
        ),
        (
            "token_gen_number",
            "contests_token_gen_number_check",
            false,
            None,
        ),
        (
            "token_min_interval",
            "contests_token_min_interval_check",
            false,
            Some("Minimum token interval cannot be negative"),
        ),
    ] {
        if let Some(message) = numeric_refusal(data, field, code, positive, negative_message) {
            errors.push(message);
        }
    }
    if data.get("token_mode").and_then(Value::as_str) == Some("finite") {
        if let Some(message) = numeric_refusal(
            data,
            "token_gen_interval",
            "contests_token_gen_interval_check",
            true,
            None,
        ) {
            errors.push(message);
        }
    }
    let (Some(initial), Some(cap)) = (
        whole(data, "token_gen_initial"),
        whole(data, "token_gen_max"),
    ) else {
        return finish(errors);
    };
    if initial > cap {
        errors.push(error_entry(
            "token_gen_max",
            constraint_message("contests_check3"),
            "contests_check3",
        ));
    }
    for (field, code) in [
        ("per_user_time", "contests_per_user_time_check"),
        (
            "min_submission_interval_grace_period",
            "contests_min_submission_interval_grace_period_check",
        ),
    ] {
        if let Some(message) = numeric_refusal(data, field, code, false, None) {
            errors.push(message);
        }
    }
    finish(errors)
}

fn finish(errors: Vec<String>) -> Option<String> {
    (!errors.is_empty()).then(|| errors.join(","))
}

fn numeric_refusal(
    data: &Map<String, Value>,
    field: &str,
    code: &str,
    positive: bool,
    message: Option<&str>,
) -> Option<String> {
    let value = data.get(field)?;
    if value.is_null() {
        return None;
    }
    let number = contest_fields::number_value(value);
    let violated = if positive {
        number <= 0.0
    } else {
        number < 0.0
    };
    violated.then(|| error_entry(field, message.unwrap_or(constraint_message(code)), code))
}

fn whole(data: &Map<String, Value>, field: &str) -> Option<i64> {
    let value = data.get(field)?;
    if value.is_null() {
        return None;
    }
    Some(contest_fields::number_value(value) as i64)
}

fn instant(value: &Value) -> Option<i64> {
    value.as_str().and_then(civil::parse_instant)
}

fn is_contest_name(name: &str) -> bool {
    !name.is_empty()
        && name.chars().all(|character| {
            character.is_ascii_alphanumeric() || character == '_' || character == '-'
        })
}

pub(crate) fn constraint_field(constraint: &str) -> Option<&'static str> {
    let field = match constraint {
        "contests_check" => "stop",
        "contests_check1" => "analysis_start",
        "contests_check2" => "analysis_stop",
        "contests_check3" => "token_gen_max",
        "contests_max_submission_number_check" => "max_submission_number",
        "contests_max_user_test_number_check" => "max_user_test_number",
        "contests_min_submission_interval_check" => "min_submission_interval",
        "contests_min_user_test_interval_check" => "min_user_test_interval",
        "contests_per_user_time_check" => "per_user_time",
        "contests_score_precision_check" => "score_precision",
        "contests_token_gen_initial_check" => "token_gen_initial",
        "contests_token_gen_interval_check" => "token_gen_interval",
        "contests_token_gen_max_check" => "token_gen_max",
        "contests_token_gen_number_check" => "token_gen_number",
        "contests_token_max_number_check" => "token_max_number",
        "contests_min_submission_interval_grace_period_check" => {
            "min_submission_interval_grace_period"
        }
        _ => return None,
    };
    Some(field)
}

pub(crate) fn constraint_message(constraint: &str) -> &'static str {
    match constraint {
        "contests_check" => "Start time must be before or equal to stop time",
        "contests_check1" => "Analysis start must be after contest ends",
        "contests_check2" => "Analysis start must be before analysis stop",
        "contests_check3" => "Initial tokens cannot exceed max tokens cap",
        "contests_max_submission_number_check" => "Max submission number must be greater than 0",
        "contests_max_user_test_number_check" => "Max user test number must be greater than 0",
        "contests_min_submission_interval_check" => {
            "Minimum submission interval must be greater than 0"
        }
        "contests_min_user_test_interval_check" => {
            "Minimum user test interval must be greater than 0"
        }
        "contests_per_user_time_check" => "Per-user time cannot be negative",
        "contests_score_precision_check" => "Score precision cannot be negative",
        "contests_token_gen_initial_check" => "Initial tokens cannot be negative",
        "contests_token_gen_interval_check" => "Token generation interval must be greater than 0",
        "contests_token_gen_max_check" => "Token generation max cap must be greater than 0",
        "contests_token_gen_number_check" => "Token generation number cannot be negative",
        "contests_token_max_number_check" => "Token max number must be greater than 0",
        "contests_min_submission_interval_grace_period_check" => {
            "Min submission interval grace period cannot be negative"
        }
        _ => "Validation constraint failed",
    }
}
