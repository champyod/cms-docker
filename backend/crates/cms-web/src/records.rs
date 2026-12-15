//! The delete-by-id routes that answer a missing row the way the panel does: a prisma delete that finds
//! nothing is thrown, caught, and reported as a 500 whose message is `Record not found` — not a 404.

use postgres::Client;

use crate::auth::Session;
use crate::http::Answer;
use crate::{access, audit, db};

pub struct Spec {
    pub permission: &'static str,
    pub table: &'static str,
    pub verb: &'static str,
    pub entity: &'static str,
    pub key: &'static str,
    pub message: &'static str,
}

pub const ATTACHMENT: Spec = Spec {
    permission: "attachment:delete",
    table: "attachments",
    verb: "attachment:delete",
    entity: "attachment",
    key: "filename",
    message: "Attachment deleted successfully",
};

pub const MANAGER: Spec = Spec {
    permission: "manager:delete",
    table: "managers",
    verb: "manager:delete",
    entity: "manager",
    key: "filename",
    message: "Manager file deleted successfully",
};

pub const STATEMENT: Spec = Spec {
    permission: "statement:delete",
    table: "statements",
    verb: "statement:delete",
    entity: "statement",
    key: "language",
    message: "Statement deleted successfully",
};

pub const TEAM: Spec = Spec {
    permission: "team:delete",
    table: "teams",
    verb: "team:delete",
    entity: "team",
    key: "code",
    message: "Team deleted successfully",
};

pub const TESTCASE: Spec = Spec {
    permission: "testcase:delete",
    table: "testcases",
    verb: "testcase:delete",
    entity: "testcase",
    key: "codename",
    message: "Testcase deleted successfully",
};

const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";
const RECORD_NOT_FOUND: &str = "{\"success\":false,\"error\":\"Record not found\"}";

pub fn delete(session: &Session, url: &str, raw_id: &str, spec: &Spec) -> Answer {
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
    if let Err(answer) = gate.require(spec.permission) {
        return answer;
    }
    let claim = db::admin_claim(session.admin_id);
    let Some(before) = selected(&mut client, &claim, spec, id) else {
        return Answer::json("500 Internal Server Error", RECORD_NOT_FOUND.to_owned());
    };
    if !remove(&mut client, &claim, spec, id) {
        return db::failure();
    }
    let entry = audit::Entry {
        verb: spec.verb,
        entity: spec.entity,
        entity_id: Some(id.to_string()),
        before: Some(before),
        after: None,
    };
    if let Err(answer) = audit::record(&mut client, &claim, session, &entry) {
        return answer;
    }
    Answer::json(
        "200 OK",
        format!(
            "{{\"success\":true,\"message\":{}}}",
            crate::json::string(spec.message)
        ),
    )
}

fn selected(client: &mut Client, claim: &str, spec: &Spec, id: i32) -> Option<serde_json::Value> {
    let mut transaction = db::as_actor(client, claim).ok()?;
    let rows = transaction
        .query(
            &format!("SELECT {}::text FROM {} WHERE id = $1", spec.key, spec.table),
            &[&id],
        )
        .ok()?;
    transaction.commit().ok()?;
    let row = rows.first()?;
    let value: Option<String> = row.get(0);
    Some(serde_json::json!({ spec.key: value }))
}

fn remove(client: &mut Client, claim: &str, spec: &Spec, id: i32) -> bool {
    let Ok(mut transaction) = db::as_actor(client, claim) else {
        return false;
    };
    let statement = format!("DELETE FROM {} WHERE id = $1", spec.table);
    if transaction.execute(&statement, &[&id]).is_err() {
        return false;
    }
    transaction.commit().is_ok()
}
