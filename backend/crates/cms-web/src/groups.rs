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

const NO_USER_IDS: &str = "{\"success\":false,\"error\":\"No user ids provided\"}";

/// `DELETE /api/contestant-groups/[id]/members`: the panel parses the body first, so a bodyless request is
/// the caught-parse 500, a body without integer ids is a 400, and only then is the group looked up.
pub fn remove_members(request: &Request, session: &Session, url: &str, raw_id: &str) -> Answer {
    let Ok(group_id) = raw_id.parse::<i32>() else {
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
    if let Err(answer) = gate.require("contestant_group:update") {
        return answer;
    }
    let Some(serde_json::Value::Object(data)) = db::parsed_body(request) else {
        return db::failure();
    };
    let user_ids: Vec<i32> = data
        .get("user_ids")
        .and_then(|value| value.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_i64())
                .map(|id| id as i32)
                .collect()
        })
        .unwrap_or_default();
    if user_ids.is_empty() {
        return Answer::json("400 Bad Request", NO_USER_IDS.to_owned());
    }
    let claim = db::admin_claim(session.admin_id);
    let group_name = match read_group_name(&mut client, &claim, group_id) {
        Ok(Some(name)) => name,
        Ok(None) => return Answer::json("404 Not Found", GROUP_NOT_FOUND.to_owned()),
        Err(_) => return db::failure(),
    };
    let removed = match remove_memberships(&mut client, &claim, group_id, &user_ids) {
        Ok(count) => count,
        Err(_) => return db::failure(),
    };
    let entry = crate::audit::Entry {
        verb: "contestant_group:update",
        entity: "contestant_group",
        entity_id: Some(group_id.to_string()),
        before: None,
        after: Some(serde_json::json!({ "removedUserIds": user_ids })),
    };
    let _ = group_name;
    if let Err(answer) = crate::audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json(
        "200 OK",
        format!("{{\"success\":true,\"removed\":{removed}}}"),
    )
}

/// The prefix both member routes share: permission, body, integer ids, and the group's name. The panel
/// parses the body before it looks anything up, so a bodyless call can never reach the 404.
fn member_request(
    request: &Request,
    session: &Session,
    url: &str,
    raw_id: &str,
) -> Result<(i32, Vec<i32>, String), Answer> {
    let Ok(group_id) = raw_id.parse::<i32>() else {
        return Err(Answer::json("400 Bad Request", INVALID_ID.to_owned()));
    };
    let mut client = db::connect(url).map_err(|_| db::failure())?;
    let gate = access::load(&mut client, session.admin_id)?;
    gate.require("contestant_group:update")?;
    let Some(serde_json::Value::Object(data)) = db::parsed_body(request) else {
        return Err(db::failure());
    };
    let user_ids: Vec<i32> = data
        .get("user_ids")
        .and_then(|value| value.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_i64())
                .map(|id| id as i32)
                .collect()
        })
        .unwrap_or_default();
    if user_ids.is_empty() {
        return Err(Answer::json("400 Bad Request", NO_USER_IDS.to_owned()));
    }
    let claim = db::admin_claim(session.admin_id);
    let name = read_group_name(&mut client, &claim, group_id)
        .map_err(|_| db::failure())?
        .ok_or_else(|| Answer::json("404 Not Found", GROUP_NOT_FOUND.to_owned()))?;
    Ok((group_id, user_ids, name))
}

fn read_group_name(client: &mut postgres::Client, claim: &str, group_id: i32) -> Result<Option<String>, ()> {
    let mut transaction = db::as_actor(client, claim).map_err(|_| ())?;
    let rows = transaction
        .query("SELECT name FROM contestant_groups WHERE id = $1", &[&group_id])
        .map_err(|_| ())?;
    transaction.commit().map_err(|_| ())?;
    Ok(rows.first().map(|row| row.get::<_, String>(0)))
}

fn remove_memberships(
    client: &mut postgres::Client,
    claim: &str,
    group_id: i32,
    user_ids: &[i32],
) -> Result<i64, ()> {
    let mut transaction = db::as_actor(client, claim).map_err(|_| ())?;
    let removed = transaction
        .execute(
            "DELETE FROM contestant_group_memberships WHERE group_id = $1 AND user_id = ANY($2)",
            &[&group_id, &user_ids],
        )
        .map_err(|_| ())?;
    transaction.commit().map_err(|_| ())?;
    Ok(removed as i64)
}

/// `GET /api/contestant-groups/[id]`: the panel answers the whole row plus every member, ordered by username;
/// reading before refusing keeps an unknown group a 404 rather than an empty envelope.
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
    if let Err(answer) = gate.require("contestant_group:read") {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let group = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        // Postgres renders the fractional seconds itself: the panel's JSON is prisma's `.toISOString()`
        // shape, and a hand-rolled formatter would have to match it byte for byte anyway.
        let rows = transaction.query(
            "SELECT id, name, description, to_char(created_at, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') \
               FROM contestant_groups WHERE id = $1",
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
                let group_id: i32 = row.get(0);
                let name: String = row.get(1);
                let description: Option<String> = row.get(2);
                let created_at: String = row.get(3);
                format!(
                    "{{\"id\":{group_id},\"name\":{},\"description\":{},\"created_at\":{}}}",
                    crate::json::string(&name),
                    crate::json::optional_string(description.as_deref()),
                    crate::json::string(&created_at)
                )
            }
            Err(_) => return db::failure(),
        }
    };
    let members = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let rows = transaction.query(
            "SELECT u.id, u.username, u.first_name, u.last_name FROM users u \
               JOIN contestant_group_memberships m ON m.user_id = u.id \
             WHERE m.group_id = $1 ORDER BY u.username",
            &[&id],
        );
        if transaction.commit().is_err() {
            return db::failure();
        }
        match rows {
            Ok(rows) => rows
                .iter()
                .map(|row| {
                    format!(
                        "{{\"id\":{},\"username\":{},\"first_name\":{},\"last_name\":{}}}",
                        row.get::<_, i32>(0),
                        crate::json::string(&row.get::<_, String>(1)),
                        crate::json::string(&row.get::<_, String>(2)),
                        crate::json::string(&row.get::<_, String>(3))
                    )
                })
                .collect::<Vec<_>>()
                .join(","),
            Err(_) => return db::failure(),
        }
    };
    Answer::json(
        "200 OK",
        format!("{{\"success\":true,\"group\":{group},\"members\":[{members}]}}"),
    )
}

/// `POST /api/contestant-groups/[id]/members`: the same prefix, then an insert that skips the pairs that are
/// already there.
pub fn add_members(request: &Request, session: &Session, url: &str, raw_id: &str) -> Answer {
    let (group_id, user_ids, _) = match member_request(request, session, url, raw_id) {
        Ok(parts) => parts,
        Err(answer) => return answer,
    };
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let claim = db::admin_claim(session.admin_id);
    let added = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let affected = transaction.execute(
            "INSERT INTO contestant_group_memberships (group_id, user_id) \
               SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING",
            &[&group_id, &user_ids],
        );
        if affected.is_err() || transaction.commit().is_err() {
            return db::failure();
        }
        affected.unwrap_or(0)
    };
    let entry = crate::audit::Entry {
        verb: "contestant_group:update",
        entity: "contestant_group",
        entity_id: Some(group_id.to_string()),
        before: None,
        after: Some(serde_json::json!({ "addedUserIds": user_ids })),
    };
    if let Err(answer) = crate::audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", format!("{{\"success\":true,\"added\":{added}}}"))
}

const GROUP_NAME_REQUIRED: &str = "Group name is required";
const GROUP_NAME_LIMIT: &str = "Group name must be at most 191 characters";

/// `POST /api/contestant-groups`: permission, body, then the name rules. The 191 limit is the column's
/// own width, and the row comes back in prisma's model order with the create's own `created_at`.
pub fn create(request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("contestant_group:create") {
        return answer;
    }
    let Some(serde_json::Value::Object(data)) = db::parsed_body(request) else {
        return db::failure();
    };
    let name = db::text_field(&data, "name");
    let description = db::text_field(&data, "description");
    if let Err(answer) = name_checked(&name) {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let (id, created_at) = match insert(&mut client, &claim, &name, &description) {
        Ok(row) => row,
        Err(error) if db::is_duplicate(&error) => {
            return Answer::refused("Group name already exists")
        }
        Err(_) => return db::failure(),
    };
    let entry = crate::audit::Entry {
        verb: "contestant_group:create",
        entity: "contestant_group",
        entity_id: Some(id.to_string()),
        before: None,
        after: Some(serde_json::json!({
            "name": name,
            "description": if description.is_empty() { None } else { Some(&description) },
        })),
    };
    if let Err(answer) = crate::audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", render(id, &name, &description, &created_at))
}

fn name_checked(name: &str) -> Result<(), Answer> {
    if name.is_empty() {
        return Err(Answer::refused(GROUP_NAME_REQUIRED));
    }
    if name.encode_utf16().count() > 191 {
        return Err(Answer::refused(GROUP_NAME_LIMIT));
    }
    Ok(())
}

fn render(id: i32, name: &str, description: &str, created_at: &str) -> String {
    let described = if description.is_empty() {
        "null".to_owned()
    } else {
        json::string(description)
    };
    format!(
        "{{\"success\":true,\"group\":{{\"id\":{id},\"name\":{},\"description\":{described},\
         \"created_at\":{}}}}}",
        json::string(name),
        json::string(created_at)
    )
}

fn insert(
    client: &mut postgres::Client,
    claim: &str,
    name: &str,
    description: &str,
) -> Result<(i32, String), postgres::Error> {
    let mut transaction = db::as_actor(client, claim)?;
    let described = if description.is_empty() {
        None
    } else {
        Some(description)
    };
    let row = transaction
        .query_one(
            "INSERT INTO contestant_groups (name, description) VALUES ($1, $2) \
             RETURNING id, to_char(created_at, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')",
            &[&name, &described],
        )?;
    transaction.commit()?;
    Ok((row.get(0), row.get(1)))
}

#[cfg(test)]
mod create_tests {
    use super::*;

    #[test]
    fn refuses_an_empty_name_and_one_over_the_column_width() {
        assert_eq!(
            name_checked("").unwrap_err().body,
            b"{\"success\":false,\"error\":\"Group name is required\"}"
        );
        assert!(name_checked(&"a".repeat(191)).is_ok());
        assert_eq!(
            name_checked(&"a".repeat(192)).unwrap_err().body,
            b"{\"success\":false,\"error\":\"Group name must be at most 191 characters\"}"
        );
    }

    #[test]
    fn renders_the_row_in_prisma_order_with_a_null_description() {
        assert_eq!(
            render(1, "Beginners", "", "2026-01-02T03:04:05.000Z"),
            "{\"success\":true,\"group\":{\"id\":1,\"name\":\"Beginners\",\"description\":null,\
             \"created_at\":\"2026-01-02T03:04:05.000Z\"}}"
        );
    }
}
