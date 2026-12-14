//! The routes whose ported answer is the panel's first field rule: the gate, the body, then one check.
//! A body that passes falls through — the work behind it is not ported, so no answer is invented.

use serde_json::Value;

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, db};

const MISSING_IDS: &str = "contest_id and user_id are required";
const USERNAME_SHAPE: &str = "Username must contain only letters, numbers, hyphens and underscores";
const GROUP_NAME_REQUIRED: &str = "Group name is required";
const GROUP_NAME_LIMIT: &str = "Group name must be at most 191 characters";
const INVALID_ID: &str = "Invalid ID";
const INVALID_ACTION: &str = "Invalid action";

/// `PUT /api/contest-usernames`: the helper the panel calls parses the body first, so a bodyless call is
/// the caught-parse 500 and a pair of ids that is not integral is the 400 naming both.
pub fn contest_usernames(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "username:set", access::Wording::Route) {
        return Some(answer);
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let contest = js_number(data.get("contest_id"));
    let user = js_number(data.get("user_id"));
    if !is_integral(contest) || !is_integral(user) {
        return Some(Answer::refused(MISSING_IDS));
    }
    let username = db::text_field(&data, "username");
    if username.is_empty() || username_ok(&username) {
        return None;
    }
    Some(Answer::refused(USERNAME_SHAPE))
}

/// `PUT /api/contestant-groups/[id]`: the id is `parseInt`ed before the body, so a segment with no digits
/// at all is the 400 that names it, and the name rules follow.
pub fn contestant_group_update(
    request: &Request,
    session: &Session,
    url: &str,
    raw_id: &str,
) -> Option<Answer> {
    if let Err(answer) = access::gate(
        session,
        url,
        "contestant_group:update",
        access::Wording::Route,
    ) {
        return Some(answer);
    }
    if parse_int_prefix(raw_id).is_none() {
        return Some(Answer::refused(INVALID_ID));
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let name = db::text_field(&data, "name");
    if name.is_empty() {
        return Some(Answer::refused(GROUP_NAME_REQUIRED));
    }
    if name.encode_utf16().count() > 191 {
        return Some(Answer::refused(GROUP_NAME_LIMIT));
    }
    None
}

/// `POST /api/contests/batch`: the action is looked up in the panel's two names before anything else.
pub fn contests_batch(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "contest:update", access::Wording::Route) {
        return Some(answer);
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    match data.get("action").and_then(Value::as_str) {
        Some("update-window") | Some("update-limits") => None,
        _ => Some(Answer::refused(INVALID_ACTION)),
    }
}

/// JavaScript's `Number(value)`: a null is zero, a boolean is one or zero, a blank string is zero and
/// anything unparseable is not a number at all.
fn js_number(value: Option<&Value>) -> Option<f64> {
    match value? {
        Value::Null => Some(0.0),
        Value::Bool(flag) => Some(if *flag { 1.0 } else { 0.0 }),
        Value::Number(number) => number.as_f64(),
        Value::String(text) if text.trim().is_empty() => Some(0.0),
        Value::String(text) => text.trim().parse::<f64>().ok(),
        _ => None,
    }
}

fn is_integral(value: Option<f64>) -> bool {
    value.is_some_and(|number| number.is_finite() && number.fract() == 0.0)
}

/// `parseInt(segment, 10)`: the digits the segment starts with, or nothing when it starts with none —
/// so `/api/contestant-groups/4x` is the id 4 the panel would use, not an invalid id.
pub fn parse_int_prefix(segment: &str) -> Option<i64> {
    let digits: String = segment
        .chars()
        .take_while(|character| character.is_ascii_digit())
        .collect();
    digits.parse::<i64>().ok()
}

fn username_ok(name: &str) -> bool {
    name.chars()
        .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn number_follows_javascript_including_null_and_blank() {
        assert_eq!(js_number(Some(&Value::Null)), Some(0.0));
        assert_eq!(js_number(Some(&Value::Bool(true))), Some(1.0));
        assert_eq!(js_number(Some(&Value::String(String::new()))), Some(0.0));
        assert_eq!(
            js_number(Some(&Value::String(" 12 ".to_owned()))),
            Some(12.0)
        );
        assert_eq!(js_number(Some(&Value::String("abc".to_owned()))), None);
        assert_eq!(js_number(None), None);
        assert!(is_integral(Some(12.0)));
        assert!(!is_integral(Some(1.5)));
        assert!(!is_integral(None));
    }

    #[test]
    fn a_segment_is_read_the_way_parse_int_reads_it() {
        assert_eq!(parse_int_prefix("12"), Some(12));
        assert_eq!(parse_int_prefix("4x"), Some(4));
        assert_eq!(parse_int_prefix("x4"), None);
    }

    #[test]
    fn the_username_pattern_is_the_panels() {
        assert!(username_ok("ada_1.2-x"));
        assert!(!username_ok("ada 1"));
    }
}
