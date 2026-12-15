//! `POST /api/teams`: the create the people screen files. The panel asks for permission, parses the
//! body, then checks each field in turn, so the first field that fails decides the answer.

use serde_json::Value;

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, audit, db};

const CODE_REQUIRED: &str = "Team code is required";
const CODE_SHAPE: &str = "Team code must contain only letters, numbers, hyphens and underscores";
const NAME_REQUIRED: &str = "Team name is required";
const NAME_LIMIT: &str = "Team name must be at most 200 characters";
/// Not the panel's own `Team code already exists` line: its check looks for a lowercase `unique
/// constraint`, and prisma's message says `Unique constraint failed`, so that branch never fires and the
/// duplicate falls through to `apiError`'s P2002 answer at the default 500.
const DUPLICATE: &str = "{\"success\":false,\"error\":\"A record with these details already exists\"}";
const CREATED: &str = "{\"success\":true,\"message\":\"Team created successfully\"}";

pub fn create(request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("team:create") {
        return answer;
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return db::failure();
    };
    let code = db::text_field(&data, "code");
    let name = db::text_field(&data, "name");
    if let Err(answer) = checked(&code, &name) {
        return answer;
    }
    let registerable = data
        .get("registerable")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let claim = db::admin_claim(session.admin_id);
    let id = match insert(&mut client, &claim, &code, &name, registerable) {
        Ok(id) => id,
        Err(error) if db::is_duplicate(&error) => {
            return Answer::json("500 Internal Server Error", DUPLICATE.to_owned())
        }
        Err(_) => return db::failure(),
    };
    let entry = audit::Entry {
        verb: "team:create",
        entity: "team",
        entity_id: Some(id.to_string()),
        before: None,
        after: Some(serde_json::json!({
            "code": code,
            "name": name,
            "registerable": registerable,
        })),
    };
    if let Err(answer) = audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", CREATED.to_owned())
}

/// The field rules in the panel's order, and each rule's own message. JavaScript's `String.length`
/// counts UTF-16 units, so a name of astral characters is measured the way the panel measures it.
fn checked(code: &str, name: &str) -> Result<(), Answer> {
    if code.is_empty() {
        return Err(Answer::refused(CODE_REQUIRED));
    }
    if !code
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_')
    {
        return Err(Answer::refused(CODE_SHAPE));
    }
    if name.is_empty() {
        return Err(Answer::refused(NAME_REQUIRED));
    }
    if name.encode_utf16().count() > 200 {
        return Err(Answer::refused(NAME_LIMIT));
    }
    Ok(())
}

fn insert(
    client: &mut postgres::Client,
    claim: &str,
    code: &str,
    name: &str,
    registerable: bool,
) -> Result<i32, postgres::Error> {
    let mut transaction = db::as_actor(client, claim)?;
    let row = transaction
        .query_one(
            "INSERT INTO teams (code, name, registerable) VALUES (($1::text)::codename, $2, $3) \
             RETURNING id",
            &[&code, &name, &registerable],
        )?;
    transaction.commit()?;
    Ok(row.get(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_the_first_field_that_fails() {
        assert_eq!(
            checked("", "Ada").unwrap_err().body,
            b"{\"success\":false,\"error\":\"Team code is required\"}"
        );
        assert_eq!(
            checked("two words", "Ada").unwrap_err().body,
            b"{\"success\":false,\"error\":\"Team code must contain only letters, numbers, hyphens and underscores\"}"
        );
        assert_eq!(
            checked("ada", "").unwrap_err().body,
            b"{\"success\":false,\"error\":\"Team name is required\"}"
        );
        assert!(checked("ada", &"a".repeat(200)).is_ok());
        assert_eq!(
            checked("ada", &"a".repeat(201)).unwrap_err().body,
            b"{\"success\":false,\"error\":\"Team name must be at most 200 characters\"}"
        );
    }

    #[test]
    fn measures_a_name_in_utf16_units_like_the_panel() {
        assert!(checked("ada", &"🙂".repeat(100)).is_ok());
        assert!(checked("ada", &"🙂".repeat(101)).is_err());
    }
}
