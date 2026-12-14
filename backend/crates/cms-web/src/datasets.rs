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

const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";
const RECORD_NOT_FOUND: &str = "{\"success\":false,\"error\":\"Record not found\"}";
const ACTIVE_DATASET: &str = "{\"success\":false,\"error\":\"Cannot delete the active dataset\"}";
const DELETED: &str = "{\"success\":true,\"message\":\"Dataset deleted successfully\"}";

/// `DELETE /api/datasets/[id]`: a dataset its task still points at is refused before the delete is tried, so
/// the active dataset answers 400 while an absent one answers the panel's caught-prisma 500.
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
    if let Err(answer) = gate.require("dataset:delete") {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let lookup = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let rows = transaction.query(
            "SELECT d.description, t.active_dataset_id FROM datasets d \
               LEFT JOIN tasks t ON t.id = d.task_id WHERE d.id = $1",
            &[&id],
        );
        if transaction.commit().is_err() {
            return db::failure();
        }
        match rows {
            Ok(rows) if rows.is_empty() => {
                return Answer::json("500 Internal Server Error", RECORD_NOT_FOUND.to_owned());
            }
            Ok(rows) => {
                let row = &rows[0];
                let description: Option<String> = row.get(0);
                let active: Option<i32> = row.get(1);
                (description, active)
            }
            Err(_) => return db::failure(),
        }
    };
    if lookup.1 == Some(id) {
        return Answer::json("400 Bad Request", ACTIVE_DATASET.to_owned());
    }
    {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        if transaction
            .execute("DELETE FROM datasets WHERE id = $1", &[&id])
            .is_err()
            || transaction.commit().is_err()
        {
            return db::failure();
        }
    }
    let entry = crate::audit::Entry {
        verb: "dataset:delete",
        entity: "dataset",
        entity_id: Some(id.to_string()),
        before: Some(serde_json::json!({ "description": lookup.0 })),
        after: None,
    };
    if let Err(answer) = crate::audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", DELETED.to_owned())
}
