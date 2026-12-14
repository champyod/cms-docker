//! PUT /api/contests/[id]: the contest patch, gated by `contest:update`, validated before the
//! write, and refused the way the panel refuses a refused constraint.

use serde_json::{Map, Value};

use crate::auth::Session;
use crate::contest_fields;
use crate::contest_validation::{
    constraint_field, constraint_message, error_entry, validation_errors,
};
use crate::http::{Answer, Request};
use crate::{access, audit, db, json};

pub(crate) const NAME_MESSAGE: &str =
    "Contest name must contain only letters, numbers, hyphens and underscores";
const SUCCESS_BODY: &str = "{\"success\":true,\"message\":\"Contest updated successfully\"}";
const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";

/// The columns the panel's `stripDisallowedFields` admits for `contest:update`.
const UPDATABLE: [&str; 38] = [
    "name",
    "description",
    "allowed_localizations",
    "languages",
    "submissions_download_allowed",
    "allow_questions",
    "allow_user_tests",
    "allow_unofficial_submission_before_analysis_mode",
    "block_hidden_participations",
    "allow_password_authentication",
    "allow_registration",
    "ip_restriction",
    "ip_autologin",
    "token_mode",
    "token_max_number",
    "token_min_interval",
    "token_gen_initial",
    "token_gen_number",
    "token_gen_interval",
    "token_gen_max",
    "max_submission_number",
    "max_user_test_number",
    "min_submission_interval",
    "min_submission_interval_grace_period",
    "min_user_test_interval",
    "queue_fairness_penalty_seconds",
    "evaluation_throttle_delay_s",
    "evaluation_throttle_window_s",
    "evaluation_throttle_max",
    "evaluation_final_open",
    "evaluation_final_open_at",
    "score_precision",
    "start",
    "stop",
    "timezone",
    "per_user_time",
    "analysis_enabled",
    "analysis_start",
];

pub fn update(request: &Request, session: &Session, url: &str) -> Answer {
    let Some(id) = contest_id(request) else {
        return Answer::json("400 Bad Request", INVALID_ID.to_owned());
    };
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return db::failure();
    };
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("contest:update") {
        return answer;
    }
    let allowed = strip(&data, gate.has("contest:switch"));
    if let Some(errors) = validation_errors(&allowed) {
        return Answer::json(
            "400 Bad Request",
            format!("{{\"success\":false,\"error\":\"Validation failed\",\"errors\":[{errors}]}}"),
        );
    }
    let claim = db::admin_claim(session.admin_id);
    if let Err(error) = write(&mut client, &claim, id, &allowed) {
        return refused(&error);
    }
    let entry = audit::Entry {
        verb: "contest:update",
        entity: "contest",
        entity_id: Some(id.to_string()),
        before: None,
        after: Some(Value::Object(allowed)),
    };
    if let Err(answer) = audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", SUCCESS_BODY.to_owned())
}

fn strip(data: &Map<String, Value>, can_switch: bool) -> Map<String, Value> {
    let mut allowed = Map::new();
    for key in UPDATABLE {
        if let Some(value) = data.get(key) {
            allowed.insert(key.to_owned(), value.clone());
        }
    }
    if can_switch {
        if let Some(value) = data.get("is_active") {
            allowed.insert("is_active".to_owned(), value.clone());
        }
    }
    allowed
}

fn contest_id(request: &Request) -> Option<i32> {
    let parts: Vec<&str> = request
        .path()
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    let digits: String = parts
        .get(2)?
        .trim_start()
        .chars()
        .take_while(|character| character.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        return None;
    }
    digits.parse::<i32>().ok()
}

/// `mapContestDbError`: a named check constraint becomes its field and message, and anything else
/// is reported as the database worded it, both under a 400 the route builds.
fn refused(error: &postgres::Error) -> Answer {
    let Some(db_error) = error.as_db_error() else {
        return db::failure();
    };
    let message = db_error
        .constraint()
        .map(constraint_message)
        .unwrap_or_else(|| {
            let text = db_error.message();
            if text.contains("unique constraint") {
                "Contest name already exists"
            } else {
                text
            }
        });
    let Some(constraint) = db_error.constraint() else {
        return contested(message);
    };
    let Some(field) = constraint_field(constraint) else {
        return contested(message);
    };
    Answer::json(
        "400 Bad Request",
        format!(
            "{{\"success\":false,\"error\":{},\"errors\":[{}]}}",
            json::string(message),
            error_entry(field, message, constraint)
        ),
    )
}

fn contested(message: &str) -> Answer {
    Answer::json(
        "400 Bad Request",
        format!("{{\"success\":false,\"error\":{}}}", json::string(message)),
    )
}

fn write(
    client: &mut postgres::Client,
    claim: &str,
    id: i32,
    data: &Map<String, Value>,
) -> Result<(), postgres::Error> {
    let mut transaction = db::as_actor(client, claim)?;
    let mut assignments: Vec<String> = Vec::new();
    let mut values: Vec<Option<String>> = Vec::new();
    for (index, (column, cast, value)) in
        contest_fields::assignments_of(data).into_iter().enumerate()
    {
        let slot = index + 1;
        assignments.push(format!("{column} = ${slot}::text{cast}"));
        values.push(value);
    }
    let id_slot = values.len() + 1;
    values.push(Some(id.to_string()));
    if !assignments.is_empty() {
        let sql = format!(
            "UPDATE contests SET {} WHERE id = ${id_slot}::text::integer",
            assignments.join(", ")
        );
        let params: Vec<&(dyn postgres::types::ToSql + Sync)> = values
            .iter()
            .map(|value| value as &(dyn postgres::types::ToSql + Sync))
            .collect();
        transaction.execute(&sql, &params)?;
    }
    transaction.commit()
}

const MISSING_DELETE: &str = "{\"success\":false,\"error\":\"Unauthorized: Missing contest:delete permission\"}";
const RECORD_NOT_FOUND: &str = "{\"success\":false,\"error\":\"Record not found\"}";
const DELETED: &str = "{\"success\":true,\"message\":\"Contest deleted successfully\"}";

/// `DELETE /api/contests/[id]`: the panel enforces `contest:delete` inside its service, so the refusal is
/// worded by the permission engine ("Unauthorized: …") rather than by the route helper ("Forbidden: …").
pub fn delete(session: &Session, url: &str, raw_id: &str) -> Answer {
    let Ok(id) = raw_id.parse::<i32>() else {
        return Answer::json("400 Bad Request", INVALID_ID.to_owned());
    };
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if !gate.has("contest:delete") {
        return Answer::json("403 Forbidden", MISSING_DELETE.to_owned());
    }
    let claim = db::admin_claim(session.admin_id);
    let before = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let rows = transaction.query("SELECT name FROM contests WHERE id = $1", &[&id]);
        if transaction.commit().is_err() {
            return db::failure();
        }
        match rows {
            Ok(rows) => rows
                .first()
                .map(|row| serde_json::json!({ "name": row.get::<_, String>(0) })),
            Err(_) => return db::failure(),
        }
    };
    {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let affected = transaction.execute("DELETE FROM contests WHERE id = $1", &[&id]);
        if affected.is_err() || transaction.commit().is_err() {
            return db::failure();
        }
        // A delete that matched no row is the panel's caught-prisma failure, not a success for a row that
        // was never there.
        if affected.ok() == Some(0) {
            return Answer::json("500 Internal Server Error", RECORD_NOT_FOUND.to_owned());
        }
    }
    let entry = audit::Entry {
        verb: "contest:delete",
        entity: "contest",
        entity_id: Some(id.to_string()),
        before,
        after: None,
    };
    if let Err(answer) = audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", DELETED.to_owned())
}

const NOT_FOUND: &str = "{\"success\":false,\"error\":\"Contest not found\"}";

/// `GET /api/contests/[id]`: prisma's row object, which is the table minus the interval columns it cannot
/// represent, in the model's own order, with timestamps in `toISOString` shape and arrays as JSON.
pub fn one(session: &Session, url: &str, raw_id: &str) -> Answer {
    let Ok(id) = raw_id.parse::<i32>() else {
        return Answer::json("400 Bad Request", INVALID_ID.to_owned());
    };
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("contest:read") {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let body = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let select = format!(
            "SELECT {} FROM contests WHERE id = $1",
            CONTEST_FIELDS
                .iter()
                // `to_json` of a NULL column is SQL NULL, not the JSON `null` prisma emits, so every
                // expression is coalesced to the literal.
                .map(|(_, expression)| format!("coalesce({expression}, 'null')"))
                .collect::<Vec<_>>()
                .join(", ")
        );
        let rows = transaction.query(&select, &[&id]);
        if transaction.commit().is_err() {
            return db::failure();
        }
        match rows {
            Ok(rows) if rows.is_empty() => {
                return Answer::json("404 Not Found", NOT_FOUND.to_owned());
            }
            Ok(rows) => {
                let row = &rows[0];
                let mut parts = Vec::new();
                for (index, (name, _)) in CONTEST_FIELDS.iter().enumerate() {
                    parts.push(format!("\"{name}\":{}", row.get::<_, String>(index)));
                }
                format!("{{{}}}", parts.join(","))
            }
            Err(_) => return db::failure(),
        }
    };
    Answer::json(
        "200 OK",
        format!("{{\"success\":true,\"contest\":{body}}}"),
    )
}
const CONTEST_FIELDS: [(&str, &str); 35] = [
    ("id", "to_json(id)::text"),
    ("name", "to_json(name)::text"),
    ("description", "to_json(description)::text"),
    ("allowed_localizations", "to_json(allowed_localizations)::text"),
    ("languages", "to_json(languages)::text"),
    ("submissions_download_allowed", "to_json(submissions_download_allowed)::text"),
    ("allow_questions", "to_json(allow_questions)::text"),
    ("allow_user_tests", "to_json(allow_user_tests)::text"),
    ("allow_unofficial_submission_before_analysis_mode", "to_json(allow_unofficial_submission_before_analysis_mode)::text"),
    ("block_hidden_participations", "to_json(block_hidden_participations)::text"),
    ("allow_password_authentication", "to_json(allow_password_authentication)::text"),
    ("allow_registration", "to_json(allow_registration)::text"),
    ("ip_restriction", "to_json(ip_restriction)::text"),
    ("ip_autologin", "to_json(ip_autologin)::text"),
    ("token_mode", "to_json(token_mode::text)::text"),
    ("token_max_number", "to_json(token_max_number)::text"),
    ("token_gen_initial", "to_json(token_gen_initial)::text"),
    ("token_gen_number", "to_json(token_gen_number)::text"),
    ("token_gen_max", "to_json(token_gen_max)::text"),
    ("start", "to_json(to_char(start, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))::text"),
    ("stop", "to_json(to_char(stop, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))::text"),
    ("analysis_enabled", "to_json(analysis_enabled)::text"),
    ("analysis_start", "to_json(to_char(analysis_start, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))::text"),
    ("analysis_stop", "to_json(to_char(analysis_stop, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))::text"),
    ("timezone", "to_json(timezone)::text"),
    ("max_submission_number", "to_json(max_submission_number)::text"),
    ("max_user_test_number", "to_json(max_user_test_number)::text"),
    ("queue_fairness_penalty_seconds", "to_json(queue_fairness_penalty_seconds)::text"),
    ("evaluation_throttle_delay_s", "to_json(evaluation_throttle_delay_s)::text"),
    ("evaluation_throttle_window_s", "to_json(evaluation_throttle_window_s)::text"),
    ("evaluation_throttle_max", "to_json(evaluation_throttle_max)::text"),
    ("evaluation_final_open", "to_json(evaluation_final_open)::text"),
    ("evaluation_final_open_at", "to_json(to_char(evaluation_final_open_at, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"'))::text"),
    ("is_active", "to_json(is_active)::text"),
    ("score_precision", "to_json(score_precision)::text"),
];

