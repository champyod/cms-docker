//! Four routes whose ported answer is the check the panel runs before it does any work: the testcase
//! upload's content type, the backup export's table list, the deploy status's operation id, and the
//! submission action's name.

use serde_json::Value;

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::validation::parse_int_prefix;
use crate::{access, db};

const EXPECTED_MULTIPART: &str = "Expected multipart/form-data request body";
const MISSING_TABLE_SELECTION: &str = "Name the tables to export with ?tables=a,b,c.";
const INVALID_OPERATION: &str = "{\"error\":\"Invalid operation identifier\"}";
const INVALID_ID: &str = "Invalid ID";
const INVALID_ACTION: &str = "Invalid action";

/// `POST /api/testcases`: the panel hands the body to `formData()`, which throws for anything that is
/// not multipart, so both a bodyless call and a JSON one are that 400. A multipart body passes and the
/// upload itself is not ported.
pub fn testcase_create(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "testcase:create", access::Wording::Route) {
        return Some(answer);
    }
    let multipart = request
        .header("content-type")
        .is_some_and(|value| value.to_ascii_lowercase().contains("multipart/form-data"));
    if multipart {
        return None;
    }
    Some(Answer::refused(EXPECTED_MULTIPART))
}

/// `GET /api/backups/export`: the table list is read from the query before the dump is opened, so a
/// request that names no table is the 400 that says how to name them.
pub fn backups_export(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "backup:create", access::Wording::Route) {
        return Some(answer);
    }
    let selection = request.query().get("tables").unwrap_or_default();
    if selection.split(',').any(|name| !name.trim().is_empty()) {
        return None;
    }
    Some(Answer::refused(MISSING_TABLE_SELECTION))
}

/// `GET /api/deploy/status/[operationId]`: the id is matched against the deploy store's own shape
/// before the stream opens, and that route's refusal is the one answer in the panel without the
/// `success` envelope.
pub fn deploy_status(session: &Session, url: &str, operation: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "deployment:read", access::Wording::Route) {
        return Some(answer);
    }
    if operation_id_ok(operation) {
        return None;
    }
    Some(Answer::json("400 Bad Request", INVALID_OPERATION.to_owned()))
}

/// `PUT /api/submissions/[id]`: the id is `parseInt`ed, then the body is awaited *outside* the route's
/// try — a body it cannot parse is an uncaught error, which Next answers with an empty 500 rather than
/// the API envelope. The action names are then checked before any work.
pub fn submission_update(
    request: &Request,
    session: &Session,
    url: &str,
    raw_id: &str,
) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "submission:update", access::Wording::Route) {
        return Some(answer);
    }
    if parse_int_prefix(raw_id).is_none() {
        return Some(Answer::refused(INVALID_ID));
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(Answer::empty("500 Internal Server Error"));
    };
    match data.get("action").and_then(Value::as_str) {
        Some("comment") | Some("toggle-official") | Some("recalculate") => None,
        _ => Some(Answer::refused(INVALID_ACTION)),
    }
}

fn operation_id_ok(text: &str) -> bool {
    text.len() == 16
        && text
            .chars()
            .all(|character| character.is_ascii_digit() || ('a'..='f').contains(&character))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_operation_id_is_sixteen_lowercase_hex_digits() {
        assert!(operation_id_ok("0123456789abcdef"));
        assert!(!operation_id_ok("0123456789ABCDEF"));
        assert!(!operation_id_ok("1"));
        assert!(!operation_id_ok("0123456789abcde"));
    }
}
