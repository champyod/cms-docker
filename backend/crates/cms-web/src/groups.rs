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

const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";
const GROUP_NOT_FOUND: &str = "{\"success\":false,\"error\":\"Group not found\"}";
const DELETED: &str = "{\"success\":true,\"message\":\"Group deleted\"}";

/// `DELETE /api/contestant-groups/[id]`: unlike the single-row deletes, this route looks before it deletes,
/// so an absent group is a 404 with its own words rather than the panel's caught-prisma 500.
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
    if let Err(answer) = gate.require("contestant_group:delete") {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let before = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let rows = transaction.query(
            "SELECT name, description FROM contestant_groups WHERE id = $1",
            &[&id],
        );
        if transaction.commit().is_err() {
            return db::failure();
        }
        match rows {
            Ok(rows) if rows.is_empty() => {
                return Answer::json("404 Not Found", GROUP_NOT_FOUND.to_owned());
            }
            Ok(rows) => {
                let row = &rows[0];
                let name: String = row.get(0);
                let description: Option<String> = row.get(1);
                serde_json::json!({ "name": name, "description": description })
            }
            Err(_) => return db::failure(),
        }
    };
    {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        if transaction
            .execute("DELETE FROM contestant_groups WHERE id = $1", &[&id])
            .is_err()
            || transaction.commit().is_err()
        {
            return db::failure();
        }
    }
    let entry = crate::audit::Entry {
        verb: "contestant_group:delete",
        entity: "contestant_group",
        entity_id: Some(id.to_string()),
        before: Some(before),
        after: None,
    };
    if let Err(answer) = crate::audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", DELETED.to_owned())
}
