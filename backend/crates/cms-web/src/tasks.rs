//! DELETE /api/tasks/[id]: same shape as the contest deletion, with the task permission.

use crate::auth::Session;
use crate::http::Answer;
use crate::{access, audit, db};

const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";
const MISSING_DELETE: &str = "{\"success\":false,\"error\":\"Unauthorized: Missing task:delete permission\"}";
const RECORD_NOT_FOUND: &str = "{\"success\":false,\"error\":\"Record not found\"}";
const DELETED: &str = "{\"success\":true,\"message\":\"Task deleted successfully\"}";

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
    if !gate.has("task:delete") {
        return Answer::json("403 Forbidden", MISSING_DELETE.to_owned());
    }
    let claim = db::admin_claim(session.admin_id);
    let before = {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let rows = transaction.query("SELECT name FROM tasks WHERE id = $1", &[&id]);
        if transaction.commit().is_err() {
            return db::failure();
        }
        match rows {
            Ok(rows) => rows
                .first()
                .map(|row| serde_json::json!({ "name": row.get::<_, String>(0) })),
            Err(_) => return db::failure(),
        }
    };
    {
        let Ok(mut transaction) = db::as_actor(&mut client, &claim) else {
            return db::failure();
        };
        let affected = transaction.execute("DELETE FROM tasks WHERE id = $1", &[&id]);
        if affected.is_err() || transaction.commit().is_err() {
            return db::failure();
        }
        // A delete that matched no row is the panel's caught-prisma failure, not a success for a row that
        // was never there.
        if affected.ok() == Some(0) {
            return Answer::json("500 Internal Server Error", RECORD_NOT_FOUND.to_owned());
        }
    }
    let entry = audit::Entry {
        verb: "task:delete",
        entity: "task",
        entity_id: Some(id.to_string()),
        before,
        after: None,
    };
    if let Err(answer) = audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json("200 OK", DELETED.to_owned())
}
