//! The three dataset routes whose ported answers are the panel's checks before it writes anything:
//! `POST /api/datasets`, `POST /api/datasets/[id]/managers` and `POST /api/datasets/[id]/clone`.

use serde_json::Value;

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::validation::parse_int_prefix;
use crate::{access, db, json};

const TASK_REQUIRED: &str = "Valid task identifier is required";
const DESCRIPTION_REQUIRED: &str = "Dataset description is required";
const DESCRIPTION_LIMIT: &str = "Description must be at most 500 characters";
const MISSING_FILE: &str = "Missing filename or fileData";
const DATASET_NOT_FOUND: &str = "Dataset not found";
const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";

/// `POST /api/datasets`: the gate, the body, then the task id and the description. The limits and the
/// task-type rules behind those are not ported, so a body that passes falls through.
pub fn create(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "dataset:create", access::Wording::Route) {
        return Some(answer);
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let task_id = data.get("taskId").and_then(Value::as_i64);
    if !matches!(task_id, Some(id) if id > 0) {
        return Some(Answer::refused(TASK_REQUIRED));
    }
    let description = db::text_field(&data, "description");
    if description.is_empty() {
        return Some(Answer::refused(DESCRIPTION_REQUIRED));
    }
    if description.encode_utf16().count() > 500 {
        return Some(Answer::refused(DESCRIPTION_LIMIT));
    }
    None
}

/// `POST /api/datasets/[id]/managers`: the id is `parseInt`ed before the body, then both fields are
/// required before anything is stored.
pub fn add_manager(
    request: &Request,
    session: &Session,
    url: &str,
    raw_id: &str,
) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "manager:create", access::Wording::Route) {
        return Some(answer);
    }
    if parse_int_prefix(raw_id).is_none() {
        return Some(Answer::json("400 Bad Request", INVALID_ID.to_owned()));
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let absent = |key: &str| match data.get(key).and_then(Value::as_str) {
        Some(text) => text.is_empty(),
        None => true,
    };
    if absent("filename") || absent("fileData") {
        return Some(Answer::refused(MISSING_FILE));
    }
    None
}

/// `POST /api/datasets/[id]/clone`: the body is parsed before the row is looked up, so a bodyless call is
/// the caught-parse 500 and a dataset that is not there is the panel's 404 rather than a clone.
pub fn clone(request: &Request, session: &Session, url: &str, raw_id: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "dataset:create", access::Wording::Route) {
        return Some(answer);
    }
    let Some(id) = parse_int_prefix(raw_id) else {
        return Some(Answer::json("400 Bad Request", INVALID_ID.to_owned()));
    };
    let Some(Value::Object(_)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return Some(db::failure()),
    };
    let claim = db::admin_claim(session.admin_id);
    match exists(&mut client, &claim, id) {
        Ok(true) => None,
        Ok(false) => Some(Answer::json(
            "404 Not Found",
            format!(
                "{{\"success\":false,\"error\":{}}}",
                json::string(DATASET_NOT_FOUND)
            ),
        )),
        Err(_) => Some(db::failure()),
    }
}

fn exists(client: &mut postgres::Client, claim: &str, id: i64) -> Result<bool, ()> {
    let mut transaction = db::as_actor(client, claim).map_err(|_| ())?;
    let rows = transaction
        .query("SELECT 1 FROM datasets WHERE id = $1", &[&(id as i32)])
        .map_err(|_| ())?;
    transaction.commit().map_err(|_| ())?;
    Ok(!rows.is_empty())
}
