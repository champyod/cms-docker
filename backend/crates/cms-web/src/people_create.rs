//! The three people writes whose ported answers are the panel's checks: the create's username rule, the
//! bulk route's row list, and the dispatcher's action name.

use serde_json::Value;

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, audit, creds, db};

const NO_ROWS: &str = "No rows provided";
const INVALID_ACTION: &str = "Invalid action";

const BATCH_ACTIONS: [&str; 7] = [
    "regenerate",
    "contest",
    "team",
    "participation",
    "profile",
    "apply-credentials",
    "export-current",
];

/// `POST /api/users`: the body is parsed inside the route's try, so an unparseable one is the generic 500.
/// A body with no username is refused *and recorded*: the panel files a `failure` audit row before it
/// answers, and its own failure is swallowed. The rules after the username are read from the handler but
/// not measured, so a body that passes them falls through.
pub fn create_user(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "user:create", access::Wording::Route) {
        return Some(answer);
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let username = db::text_field(&data, "username");
    if username.is_empty() {
        let reason = "Username is required";
        record_refusal(session, url, &data, reason);
        return Some(Answer::refused(reason));
    }
    None
}

/// `POST /api/users/bulk`: the credential cleanup runs before the body is read, and a body that carries no
/// row is the panel's 400.
pub fn bulk_users(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "user:create", access::Wording::Route) {
        return Some(answer);
    }
    creds::cleanup_expired_creds();
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let rows = data
        .get("rows")
        .and_then(Value::as_array)
        .map_or(0, |items| items.len());
    if rows == 0 {
        return Some(Answer::refused(NO_ROWS));
    }
    None
}

/// `POST /api/users/batch`: a dispatcher — any signed-in caller reaches it and each action checks its own
/// permission — so an action that is not one of its seven names is the panel's 400.
pub fn batch_users(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::authenticated(session, url) {
        return Some(answer);
    }
    creds::cleanup_expired_creds();
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let named = data
        .get("action")
        .and_then(Value::as_str)
        .is_some_and(|action| BATCH_ACTIONS.contains(&action));
    if !named {
        return Some(Answer::refused(INVALID_ACTION));
    }
    None
}

/// `recordRefusal`'s row: the values the caller attempted, with an empty field left out the way
/// `JSON.stringify` drops an `undefined`.
fn record_refusal(session: &Session, url: &str, data: &serde_json::Map<String, Value>, reason: &str) {
    let mut attempted = serde_json::Map::new();
    for key in ["username", "first_name", "last_name"] {
        let value = db::text_field(data, key);
        if !value.is_empty() {
            attempted.insert(key.to_owned(), Value::String(value));
        }
    }
    let Ok(mut client) = db::connect(url) else {
        return;
    };
    let claim = db::admin_claim(session.admin_id);
    let entry = audit::Entry {
        verb: "user:create",
        entity: "user",
        entity_id: None,
        before: None,
        after: Some(Value::Object(attempted)),
    };
    audit::record_refusal(&mut client, &claim, session, &entry, reason);
}
