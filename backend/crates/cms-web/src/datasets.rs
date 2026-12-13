//! GET /api/datasets/[id]/managers: the manager files of one dataset, ordered by filename.

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::{access, db, json};

pub fn managers(request: &Request, session: &Session, url: &str) -> Answer {
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return db::failure(),
    };
    let gate = match access::load(&mut client, session.admin_id) {
        Ok(gate) => gate,
        Err(answer) => return answer,
    };
    if let Err(answer) = gate.require("manager:read") {
        return answer;
    }
    if let Err(answer) = gate.require("manager:list") {
        return answer;
    }
    let Some(dataset_id) = dataset_id(request) else {
        return Answer::json(
            "400 Bad Request",
            "{\"success\":false,\"error\":\"Invalid ID\"}".to_owned(),
        );
    };
    let claim = db::admin_claim(session.admin_id);
    let mut transaction = match db::as_actor(&mut client, &claim) {
        Ok(transaction) => transaction,
        Err(_) => return db::failure(),
    };
    let rows = match transaction.query(
        "SELECT id, filename, digest FROM managers WHERE dataset_id = $1 ORDER BY filename asc",
        &[&dataset_id],
    ) {
        Ok(rows) => rows,
        Err(_) => return db::failure(),
    };
    let entries: Vec<String> = rows
        .iter()
        .map(|row| {
            format!(
                "{{\"id\":{},\"filename\":{},\"digest\":{}}}",
                row.get::<_, i32>(0),
                json::string(&row.get::<_, String>(1)),
                json::string(&row.get::<_, String>(2))
            )
        })
        .collect();
    if transaction.commit().is_err() {
        return db::failure();
    }
    Answer::json(
        "200 OK",
        format!("{{\"success\":true,\"data\":[{}]}}", entries.join(",")),
    )
}

/// `parseInt(id, 10)`: the leading digits of the path segment, or a refusal when there are none.
fn dataset_id(request: &Request) -> Option<i32> {
    let parts: Vec<&str> = request
        .path()
        .split('/')
        .filter(|part| !part.is_empty())
        .collect();
    let segment = parts.get(2)?;
    let digits: String = segment
        .trim_start()
        .chars()
        .take_while(|character| character.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        return None;
    }
    digits.parse::<i32>().ok()
}
