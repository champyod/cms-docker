//! The two file-store creates, `POST /api/attachments` and `POST /api/statements`: the gate, the body,
//! then the field rules the panel applies before it stores anything. The stored file itself is not
//! ported, so a body that passes the rules falls through instead of answering.

use serde_json::{Map, Value};

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, db};

const TASK_REQUIRED: &str = "Valid task identifier is required";
const FILENAME_REQUIRED: &str = "Filename is required";
const FILENAME_SEPARATORS: &str = "Filename must not contain path separators";
const FILENAME_LIMIT: &str = "Filename must be at most 255 characters";
const FILE_REQUIRED: &str = "File data is required";
const LANGUAGE_REQUIRED: &str = "Language is required";

pub fn create_attachment(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "attachment:create", access::Wording::Route) {
        return Some(answer);
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    match attachment_checked(&data) {
        Err(answer) => Some(answer),
        Ok(()) => None,
    }
}

pub fn create_statement(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "statement:create", access::Wording::Route) {
        return Some(answer);
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    if db::text_field(&data, "language").is_empty() {
        return Some(Answer::refused(LANGUAGE_REQUIRED));
    }
    None
}

/// The panel's own order: the task id, then the name's presence, its separators, its length, then the
/// data. A name that fails is refused before the file is read.
fn attachment_checked(data: &Map<String, Value>) -> Result<(), Answer> {
    let task_id = data.get("taskId").and_then(Value::as_i64);
    if !matches!(task_id, Some(id) if id > 0) {
        return Err(Answer::refused(TASK_REQUIRED));
    }
    let name = db::text_field(data, "filename");
    if name.is_empty() {
        return Err(Answer::refused(FILENAME_REQUIRED));
    }
    if name.contains('/') || name.contains('\\') || name.contains("..") {
        return Err(Answer::refused(FILENAME_SEPARATORS));
    }
    if name.encode_utf16().count() > 255 {
        return Err(Answer::refused(FILENAME_LIMIT));
    }
    match data.get("fileData").and_then(Value::as_str) {
        Some(text) if !text.is_empty() => Ok(()),
        _ => Err(Answer::refused(FILE_REQUIRED)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body(text: &str) -> Map<String, Value> {
        match serde_json::from_str(text).unwrap() {
            Value::Object(map) => map,
            _ => panic!("not an object"),
        }
    }

    #[test]
    fn refuses_the_first_rule_that_fails_in_the_panels_order() {
        assert_eq!(
            attachment_checked(&body("{\"probe\":true}")).unwrap_err().body,
            b"{\"success\":false,\"error\":\"Valid task identifier is required\"}"
        );
        assert_eq!(
            attachment_checked(&body("{\"taskId\":1}")).unwrap_err().body,
            b"{\"success\":false,\"error\":\"Filename is required\"}"
        );
        assert_eq!(
            attachment_checked(&body("{\"taskId\":1,\"filename\":\"../etc\"}"))
                .unwrap_err()
                .body,
            b"{\"success\":false,\"error\":\"Filename must not contain path separators\"}"
        );
        assert_eq!(
            attachment_checked(&body("{\"taskId\":1,\"filename\":\"a.txt\"}"))
                .unwrap_err()
                .body,
            b"{\"success\":false,\"error\":\"File data is required\"}"
        );
        assert!(attachment_checked(&body("{\"taskId\":1,\"filename\":\"a.txt\",\"fileData\":\"AA==\"}")).is_ok());
    }

    #[test]
    fn a_fractional_task_id_is_not_an_integer() {
        assert!(attachment_checked(&body("{\"taskId\":1.5}")).is_err());
        assert!(attachment_checked(&body("{\"taskId\":0}")).is_err());
    }
}
