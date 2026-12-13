//! GET /api/contestant-groups and GET /api/contest-usernames: the people screens' two reads.

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, db, json};

/// The group list counts members with one grouped join, which is why the panel runs it as SQL
/// rather than through a relation.
const GROUPS_SQL: &str = "SELECT g.id, g.name, g.description, COUNT(m.user_id)::int AS member_count \
     FROM contestant_groups g \
     LEFT JOIN contestant_group_memberships m ON m.group_id = g.id \
     GROUP BY g.id ORDER BY g.name";

pub fn groups(_request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("contestant_group:list") {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let mut transaction = match db::as_actor(&mut client, &claim) {
        Ok(transaction) => transaction,
        Err(_) => return db::failure(),
    };
    let rows = match transaction.query(GROUPS_SQL, &[]) {
        Ok(rows) => rows,
        Err(_) => return db::failure(),
    };
    let entries: Vec<String> = rows
        .iter()
        .map(|row| {
            format!(
                "{{\"id\":{},\"name\":{},\"description\":{},\"member_count\":{}}}",
                row.get::<_, i32>(0),
                json::string(&row.get::<_, String>(1)),
                json::optional_string(row.get::<_, Option<String>>(2).as_deref()),
                row.get::<_, i32>(3)
            )
        })
        .collect();
    if transaction.commit().is_err() {
        return db::failure();
    }
    Answer::json(
        "200 OK",
        format!("{{\"success\":true,\"groups\":[{}]}}", entries.join(",")),
    )
}
pub fn contest_username(request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("user:read") {
        return answer;
    }
    let query = request.query();
    let (Some(contest_id), Some(user_id)) = (
        whole_number(query.get("contest_id").as_deref()),
        whole_number(query.get("user_id").as_deref()),
    ) else {
        return Answer::json(
            "400 Bad Request",
            "{\"success\":false,\"error\":\"contest_id and user_id are required\"}".to_owned(),
        );
    };
    let claim = db::admin_claim(session.admin_id);
    let mut transaction = match db::as_actor(&mut client, &claim) {
        Ok(transaction) => transaction,
        Err(_) => return db::failure(),
    };
    let username = match transaction.query(
        "SELECT username FROM contest_usernames WHERE contest_id = $1 AND user_id = $2",
        &[&contest_id, &user_id],
    ) {
        Ok(rows) => rows.first().map(|row| row.get::<_, String>(0)),
        Err(_) => return db::failure(),
    };
    if transaction.commit().is_err() {
        return db::failure();
    }
    Answer::json(
        "200 OK",
        format!(
            "{{\"success\":true,\"username\":{}}}",
            json::optional_string(username.as_deref())
        ),
    )
}

/// `Number(value)` where an integer is required: absent is 0, and a non-numeric value is refused.
fn whole_number(raw: Option<&str>) -> Option<i32> {
    let value = json::js_number(raw);
    if !value.is_finite() || value.fract() != 0.0 {
        return None;
    }
    i32::try_from(value as i64).ok()
}
