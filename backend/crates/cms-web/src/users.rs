//! GET /api/users: the paged people list, projected through the caller's own permissions and
//! ordered by the sort key the request names.

use std::collections::BTreeMap;

use postgres::{Client, GenericClient};

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, db, json};

const DEFAULT_PER_PAGE: f64 = 20.0;
const MAX_PER_PAGE: f64 = 100.0;
const SORT_KEYS: [&str; 8] = [
    "name",
    "username",
    "email",
    "id",
    "status",
    "organization",
    "country",
    "contests",
];

const SEARCH_WHERE: &str = "first_name ILIKE $1 OR last_name ILIKE $1 OR username ILIKE $1 \
     OR email ILIKE $1 \
     OR EXISTS (SELECT 1 FROM participations sp JOIN teams t ON t.id = sp.team_id \
                WHERE sp.user_id = users.id AND (t.code ILIKE $1 OR t.name ILIKE $1))";

const PROJECTION: &str = "id, username, first_name, last_name, email, timezone, \
     preferred_languages, status, organization, country, \
     (SELECT count(*) FROM participations p WHERE p.user_id = users.id) AS participation_count";

pub fn list(request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("user:list") {
        return answer;
    }
    let query = request.query();
    let page = wanted(query.get("page").as_deref(), 1.0).max(1.0);
    let per_page = wanted(query.get("perPage").as_deref(), DEFAULT_PER_PAGE)
        .max(1.0)
        .min(MAX_PER_PAGE);
    if page.fract() != 0.0 || per_page.fract() != 0.0 {
        return db::failure();
    }
    let search = query.get("search").unwrap_or_default().trim().to_owned();
    let sort = read_sort(query.get("sort").as_deref(), query.get("dir").as_deref());
    let claim = db::admin_claim(session.admin_id);
    let limit = per_page as i64;
    let offset = ((page - 1.0) * per_page) as i64;
    match page_with(&mut client, &claim, &search, sort, limit, offset, &gate) {
        Ok((rows, total)) => Answer::json(
            "200 OK",
            format!(
                "{{\"success\":true,\"users\":[{}],\"total\":{},\"totalPages\":{},\"currentPage\":{},\"perPage\":{},\"search\":{},\"sort\":{}}}",
                rows.join(","),
                total,
                json::number((total as f64 / per_page).ceil().max(1.0)),
                json::number(page),
                json::number(per_page),
                json::string(&search),
                sort_json(sort)
            ),
        ),
        Err(answer) => answer,
    }
}

/// `Number(value) || fallback`: an absent, blank or unparseable value takes the fallback.
fn wanted(raw: Option<&str>, fallback: f64) -> f64 {
    let value = json::js_number(raw);
    if value == 0.0 || value.is_nan() {
        return fallback;
    }
    value
}

fn sort_json(sort: Option<(&'static str, &'static str)>) -> String {
    match sort {
        None => "null".to_owned(),
        Some((key, direction)) => format!(
            "{{\"key\":{},\"direction\":{}}}",
            json::string(key),
            json::string(direction)
        ),
    }
}

fn order_by(key: &str, direction: &str) -> String {
    match key {
        "name" => format!("first_name {direction}, last_name {direction}"),
        "contests" => format!(
            "(SELECT count(*) FROM participations p WHERE p.user_id = users.id) {direction}"
        ),
        other => format!("{other} {direction}"),
    }
}

fn read_sort(sort: Option<&str>, dir: Option<&str>) -> Option<(&'static str, &'static str)> {
    let key = sort.map(str::trim).filter(|key| !key.is_empty())?;
    let direction = if dir == Some("desc") { "desc" } else { "asc" };
    let known = SORT_KEYS.into_iter().find(|candidate| *candidate == key)?;
    Some((known, direction))
}

fn page_with(
    client: &mut Client,
    claim: &str,
    search: &str,
    sort: Option<(&'static str, &'static str)>,
    limit: i64,
    offset: i64,
    gate: &access::Permissions,
) -> Result<(Vec<String>, i64), Answer> {
    let order = match sort {
        Some((key, direction)) => order_by(key, direction),
        None => "id asc".to_owned(),
    };
    let where_sql = if search.is_empty() {
        ""
    } else {
        &format!(" WHERE {SEARCH_WHERE}")
    };
    let pattern = format!("%{search}%");
    let count_sql = format!("SELECT count(*) FROM users{where_sql}");
    let row_sql = if search.is_empty() {
        format!("SELECT {PROJECTION} FROM users ORDER BY {order} LIMIT $1 OFFSET $2")
    } else {
        format!("SELECT {PROJECTION} FROM users{where_sql} ORDER BY {order} LIMIT $2 OFFSET $3")
    };
    let mut transaction = db::as_actor(client, claim).map_err(|_| db::failure())?;
    let total: i64 = if search.is_empty() {
        transaction.query_one(&count_sql, &[])
    } else {
        transaction.query_one(&count_sql, &[&pattern])
    }
    .map(|row| row.get(0))
    .map_err(|_| db::failure())?;
    let rows = if search.is_empty() {
        transaction.query(&row_sql, &[&limit, &offset])
    } else {
        transaction.query(&row_sql, &[&pattern, &limit, &offset])
    }
    .map_err(|_| db::failure())?;
    let readable = gate.has("user:read");
    let nested = gate.has("participation:list");
    let ids: Vec<i32> = rows.iter().map(|row| row.get("id")).collect();
    let teams = if nested {
        participation_rows(&mut transaction, &ids).map_err(|_| db::failure())?
    } else {
        BTreeMap::new()
    };
    let out: Vec<String> = rows
        .iter()
        .map(|row| row_json(row, readable, nested, &teams))
        .collect();
    transaction.commit().map_err(|_| db::failure())?;
    Ok((out, total))
}

fn row_json(
    row: &postgres::Row,
    readable: bool,
    nested: bool,
    teams: &BTreeMap<i32, Vec<String>>,
) -> String {
    if !readable {
        return "{}".to_owned();
    }
    let languages: Vec<String> = row
        .get::<_, Vec<String>>("preferred_languages")
        .iter()
        .map(|language| json::string(language))
        .collect();
    let mut body = format!(
        "{{\"id\":{},\"username\":{},\"first_name\":{},\"last_name\":{},\"email\":{},\"timezone\":{},\"preferred_languages\":{},\"status\":{},\"organization\":{},\"country\":{}",
        row.get::<_, i32>("id"),
        json::string(&row.get::<_, String>("username")),
        json::string(&row.get::<_, String>("first_name")),
        json::string(&row.get::<_, String>("last_name")),
        json::optional_string(row.get::<_, Option<String>>("email").as_deref()),
        json::optional_string(row.get::<_, Option<String>>("timezone").as_deref()),
        json::array(&languages),
        json::optional_string(row.get::<_, Option<String>>("status").as_deref()),
        json::optional_string(row.get::<_, Option<String>>("organization").as_deref()),
        json::optional_string(row.get::<_, Option<String>>("country").as_deref()),
    );
    if nested {
        let user_id: i32 = row.get("id");
        let entries = teams
            .get(&user_id)
            .map(|rows| rows.join(","))
            .unwrap_or_default();
        body.push_str(&format!(
            ",\"_count\":{{\"participations\":{}}},\"participations\":[{}]",
            row.get::<_, i64>("participation_count"),
            entries
        ));
    }
    body.push('}');
    body
}

/// `participations: { select: { teams: { select: { code, name } } } }`; `teams` is null when the
/// participation names no team.
fn participation_rows(
    client: &mut impl GenericClient,
    user_ids: &[i32],
) -> Result<BTreeMap<i32, Vec<String>>, postgres::Error> {
    let ids: Vec<i32> = user_ids.to_vec();
    let rows = client.query(
        "SELECT p.user_id, t.code, t.name FROM participations p \
           LEFT JOIN teams t ON t.id = p.team_id \
         WHERE p.user_id = ANY($1) ORDER BY p.id",
        &[&ids],
    )?;
    let mut grouped: BTreeMap<i32, Vec<String>> = BTreeMap::new();
    for row in &rows {
        let user_id: i32 = row.get(0);
        let code: Option<String> = row.get(1);
        let name: Option<String> = row.get(2);
        let teams = match (code, name) {
            (Some(code), Some(name)) => format!(
                "{{\"code\":{},\"name\":{}}}",
                json::string(&code),
                json::string(&name)
            ),
            _ => "null".to_owned(),
        };
        grouped
            .entry(user_id)
            .or_default()
            .push(format!("{{\"teams\":{teams}}}"));
    }
    Ok(grouped)
}

const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";
const DELETED: &str = "{\"success\":true,\"message\":\"User deleted successfully\"}";

/// `DELETE /api/users/[id]`: gated by `user:delete`; the audit entry carries the person's name, so a
/// deleted row is still identifiable in the chain.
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
    if let Err(answer) = gate.require("user:delete") {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let Some(before) = before_values(&mut client, &claim, id) else {
        return db::failure();
    };
    if !delete_row(&mut client, &claim, id) {
        return db::failure();
    }
    let entry = crate::audit::Entry {
        verb: "user:delete",
        entity: "user",
        entity_id: Some(id.to_string()),
        before: Some(before),
        after: None,
    };
    if let Err(answer) = crate::audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", DELETED.to_owned())
}

fn before_values(client: &mut Client, claim: &str, id: i32) -> Option<serde_json::Value> {
    let mut transaction = db::as_actor(client, claim).ok()?;
    let rows = transaction
        .query(
            "SELECT username, first_name, last_name FROM users WHERE id = $1",
            &[&id],
        )
        .ok()?;
    transaction.commit().ok()?;
    let row = rows.first()?;
    let username: String = row.get(0);
    let first_name: String = row.get(1);
    let last_name: String = row.get(2);
    Some(serde_json::json!({
        "username": username,
        "first_name": first_name,
        "last_name": last_name,
    }))
}

fn delete_row(client: &mut Client, claim: &str, id: i32) -> bool {
    let Ok(mut transaction) = db::as_actor(client, claim) else {
        return false;
    };
    if transaction
        .execute("DELETE FROM users WHERE id = $1", &[&id])
        .is_err()
    {
        return false;
    }
    transaction.commit().is_ok()
}

const INVALID_TOKEN: &str = "{\"success\":false,\"error\":\"Invalid token\"}";
const NOT_FOUND: &str = "{\"success\":false,\"error\":\"Not found\"}";

/// `GET /api/users/credentials/[token]`: the batch the panel wrote to a temp file, served once. The token
/// is the file name, so it is checked as a shape before it is joined to a path.
pub fn credentials(session: &Session, url: &str, token: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("password:reveal") {
        return answer;
    }
    if !is_credential_token(token) {
        return Answer::json("404 Not Found", INVALID_TOKEN.to_owned());
    }
    let directory = std::env::temp_dir();
    let source = directory.join(format!("cms-creds-{token}.csv"));
    let used = directory.join(format!("cms-creds-{token}.csv.used"));
    if std::fs::rename(&source, &used).is_err() {
        return Answer::json("404 Not Found", NOT_FOUND.to_owned());
    }
    let content = std::fs::read(&used).unwrap_or_default();
    let _ = std::fs::remove_file(&used);
    let claim = db::admin_claim(session.admin_id);
    let entry = crate::audit::Entry {
        verb: "password:reveal",
        entity: "user",
        entity_id: None,
        before: None,
        after: Some(serde_json::json!({ "credentialBatchConsumed": true })),
    };
    if let Err(answer) = crate::audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0);
    Answer::body(
        "200 OK",
        "text/csv; charset=utf-8",
        vec![(
            "Content-Disposition",
            format!("attachment; filename=\"credentials-{stamp}.csv\""),
        )],
        content,
    )
}

fn is_credential_token(token: &str) -> bool {
    token.len() == 48 && token.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}
