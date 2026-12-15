//! `GET` and `PUT /api/username-policies`: the effective display-name policy and its write.

use serde_json::Value;

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, db};

const MISSING_IDS: &str = "contest_id and user_id are required";
const INVALID_POLICY: &str = "Invalid policy";

/// The panel's own statement, copied so the same schema answers the same way — including the enum-to-text
/// comparison in its `CASE`, which is why this route answers a 500 rather than a policy.
const EFFECTIVE_POLICY_SQL: &str = "SELECT policy FROM ( \
      SELECT 1 AS prio, policy FROM username_policies WHERE scope = 'contest' AND scope_id = $1 \
      UNION ALL \
      SELECT 2, policy FROM username_policies WHERE scope = 'user' AND scope_id = $2 \
      UNION ALL \
      SELECT 3, CASE WHEN BOOL_OR(policy = 'deny') THEN 'deny' ELSE 'allow' END \
      FROM username_policies \
      WHERE scope = 'group' AND scope_id IN \
        (SELECT group_id FROM contestant_group_memberships WHERE user_id = $2) \
      HAVING COUNT(*) > 0 \
    ) t ORDER BY prio LIMIT 1";

/// `GET /api/username-policies`: a missing parameter is `Number(null)`, which is zero and therefore an
/// integer, so the panel's own "required" answer needs a caller that sends something unparseable. With
/// integers it runs the statement above and reports what the database says — a failure is the generic 500.
pub fn policies(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "username:policy:read", access::Wording::Route) {
        return Some(answer);
    }
    let contest = js_id(request.query().get("contest_id"));
    let user = js_id(request.query().get("user_id"));
    let (Some(contest), Some(user)) = (contest, user) else {
        return Some(Answer::refused(MISSING_IDS));
    };
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return Some(db::failure()),
    };
    let claim = db::admin_claim(session.admin_id);
    let mut transaction = match db::as_actor(&mut client, &claim) {
        Ok(transaction) => transaction,
        Err(_) => return Some(db::failure()),
    };
    let rows = match transaction.query(EFFECTIVE_POLICY_SQL, &[&contest, &user]) {
        Ok(rows) => rows,
        Err(_) => return Some(db::failure()),
    };
    let allowed = rows
        .first()
        .is_some_and(|row| row.get::<_, String>(0) == "allow");
    Some(Answer::json(
        "200 OK",
        format!("{{\"success\":true,\"allowed\":{allowed}}}"),
    ))
}

/// `PUT /api/username-policies`: the body is parsed inside the route's try — an unparseable one is the
/// generic 500 — and a body whose scope, policy or id is not one of the panel's names is `Invalid policy`.
pub fn put_policy(request: &Request, session: &Session, url: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(
        session,
        url,
        "username:policy:update",
        access::Wording::Route,
    ) {
        return Some(answer);
    }
    let Some(Value::Object(data)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    if !policy_input_ok(&data) {
        return Some(Answer::refused(INVALID_POLICY));
    }
    None
}

/// `Number(value)` for a query parameter: absent reads as zero, and a value that is not a number reads as
/// nothing at all.
fn js_id(value: Option<String>) -> Option<i64> {
    let text = value.unwrap_or_default();
    Some(match text.trim() {
        "" => 0,
        other => other.parse::<f64>().ok().filter(|n| n.fract() == 0.0)? as i64,
    })
}

fn policy_input_ok(data: &serde_json::Map<String, Value>) -> bool {
    let scope = data.get("scope").and_then(Value::as_str);
    let policy = data.get("policy").and_then(Value::as_str);
    let scope_id = data.get("scope_id").and_then(Value::as_f64);
    let named_scope = matches!(scope, Some("contest" | "user" | "group"));
    let named_policy = matches!(policy, Some("allow" | "deny"));
    named_scope && named_policy && scope_id.is_some_and(|id| id.fract() == 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_query_parameter_reads_as_zero_and_a_word_reads_as_nothing() {
        assert_eq!(js_id(None), Some(0));
        assert_eq!(js_id(Some(String::new())), Some(0));
        assert_eq!(js_id(Some(" 7 ".to_owned())), Some(7));
        assert_eq!(js_id(Some("seven".to_owned())), None);
        assert_eq!(js_id(Some("1.5".to_owned())), None);
    }

    #[test]
    fn a_policy_body_names_its_scope_and_policy() {
        let body: Value = serde_json::json!({"scope":"user","scope_id":1,"policy":"deny"});
        let map = match body {
            Value::Object(map) => map,
            _ => unreachable!(),
        };
        assert!(policy_input_ok(&map));
        let none: Value = serde_json::json!({"probe":true});
        let map = match none {
            Value::Object(map) => map,
            _ => unreachable!(),
        };
        assert!(!policy_input_ok(&map));
    }
}
