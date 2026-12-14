//! The routes whose captured answer is a caught throw: a body the panel cannot parse, or prisma's own
//! refusal to update a row that is not there.

use crate::auth::Session;
use crate::http::{Answer, Request};
use crate::validation::parse_int_prefix;
use crate::{access, db};

const RECORD_NOT_FOUND: &str = "{\"success\":false,\"error\":\"Record not found\"}";
const INVALID_ID: &str = "{\"success\":false,\"error\":\"Invalid ID\"}";

pub struct UpdateRow {
    pub permission: &'static str,
    pub table: &'static str,
}

pub const TEAM: UpdateRow = UpdateRow {
    permission: "team:update",
    table: "teams",
};

pub const TESTCASE: UpdateRow = UpdateRow {
    permission: "testcase:update",
    table: "testcases",
};

pub const DATASET: UpdateRow = UpdateRow {
    permission: "dataset:update",
    table: "datasets",
};

/// `PUT /api/teams|testcases|datasets/[id]`: the panel parses the body inside its try, so a body it
/// cannot parse is the generic 500; a parsed one reaches prisma's update, which refuses a row that is not
/// there (`P2025`) and is answered as 500 `Record not found`. A row that does exist is the update this
/// relay has not ported, so it falls through.
pub fn record_update(
    request: &Request,
    session: &Session,
    url: &str,
    raw_id: &str,
    spec: &UpdateRow,
) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, spec.permission, access::Wording::Route) {
        return Some(answer);
    }
    let Some(id) = parse_int_prefix(raw_id) else {
        return Some(Answer::json("400 Bad Request", INVALID_ID.to_owned()));
    };
    let Some(serde_json::Value::Object(_)) = db::parsed_body(request) else {
        return Some(db::failure());
    };
    let mut client = match db::connect(url) {
        Ok(client) => client,
        Err(_) => return Some(db::failure()),
    };
    let claim = db::admin_claim(session.admin_id);
    match row_exists(&mut client, &claim, spec.table, id) {
        Ok(true) => None,
        Ok(false) => Some(Answer::json("500 Internal Server Error", RECORD_NOT_FOUND.to_owned())),
        Err(_) => Some(db::failure()),
    }
}

fn row_exists(client: &mut postgres::Client, claim: &str, table: &str, id: i64) -> Result<bool, ()> {
    let mut transaction = db::as_actor(client, claim).map_err(|_| ())?;
    let sql = format!("SELECT 1 FROM {table} WHERE id = $1");
    let rows = transaction
        .query(&sql, &[&(id as i32)])
        .map_err(|_| ())?;
    transaction.commit().map_err(|_| ())?;
    Ok(!rows.is_empty())
}

/// `POST` to the three upload routes: the panel hands the body to `formData()` inside its try, so a body
/// that is not multipart — or no body at all — is a throw the generic 500 reports. A multipart body is
/// the upload this relay has not ported, so it falls through.
pub fn upload(request: &Request, session: &Session, url: &str, permission: &str) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, permission, access::Wording::Route) {
        return Some(answer);
    }
    let multipart = request
        .header("content-type")
        .is_some_and(|value| value.to_ascii_lowercase().contains("multipart/form-data"));
    if multipart {
        return None;
    }
    Some(db::failure())
}
