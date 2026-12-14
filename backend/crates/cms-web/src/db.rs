//! The connection the panel's handlers use, and the actor stamp every staff-table read needs.
//!
//! The panel connects with the application-wide URL and stamps `cms.actor` per transaction; a
//! connection that has not said who it is reads no row (every table is `FORCE ROW LEVEL SECURITY`).

use postgres::{Client, NoTls, Transaction};

use crate::http::{Answer, Request};

/// The variable the panel's shared client connects through. The three admin-account roles
/// (`ADMIN_READ_DATABASE_URL`, `ADMIN_LOGIN_DATABASE_URL`, `ADMIN_SECURITY_DATABASE_URL`) serve the
/// admins-list, login and account routes only; none of the routes here is one of those.
pub const MAIN_URL_ENV: &str = "DATABASE_URL";

pub const UNEXPECTED: &str = "{\"success\":false,\"error\":\"An unexpected error occurred\"}";

pub fn url_from_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|url| url.trim().to_owned())
        .filter(|url| !url.is_empty())
}

pub fn connect(url: &str) -> Result<Client, postgres::Error> {
    Client::connect(url, NoTls)
}

/// Opens the transaction a handler's statements run in, with the identity supplied.
pub fn as_actor<'a>(
    client: &'a mut Client,
    claim: &str,
) -> Result<Transaction<'a>, postgres::Error> {
    let mut transaction = client.transaction()?;
    transaction.execute("SELECT set_config('cms.actor', $1, true)", &[&claim])?;
    Ok(transaction)
}

pub fn admin_claim(admin_id: i32) -> String {
    format!("admin:{admin_id}")
}

/// A database fault is the panel's generic 500: `apiError` reports a thrown error as the one
/// unexpected shape, and no handler here turns it into anything else.
pub fn failure() -> Answer {
    Answer::json("500 Internal Server Error", UNEXPECTED.to_owned())
}

/// The one connection each request opens. A missing URL is a startup failure rather than a silent
/// fallback to another role's credentials.
pub fn main_url() -> Result<String, String> {
    url_from_env(MAIN_URL_ENV).ok_or_else(|| {
        format!(
            "{MAIN_URL_ENV} is not set: cms-web cannot reach the tables the panel reads through it. \
             Point it at the database the panel's shared client uses; the relay does not borrow the \
             admin-account roles ({}) for these routes.",
            "ADMIN_READ_DATABASE_URL, ADMIN_LOGIN_DATABASE_URL, ADMIN_SECURITY_DATABASE_URL"
        )
    })
}

/// The request body a handler parses, or the panel's generic 500 when there is none to parse.
pub fn parsed_body(request: &Request) -> Option<serde_json::Value> {
    serde_json::from_slice(&request.body).ok()
}
/// One body field the panel reads as `typeof value === 'string' ? value.trim() : ''`.
pub fn text_field(data: &serde_json::Map<String, serde_json::Value>, key: &str) -> String {
    data.get(key)
        .and_then(|value| value.as_str())
        .map(str::trim)
        .unwrap_or_default()
        .to_owned()
}

/// The one test both create routes make of a failed insert: the panel branches on prisma's `P2002`, which
/// is the database's own unique violation, so this relay branches on that SQLSTATE rather than on message
/// text — the text the panel compares is never the database's.
pub fn is_duplicate(error: &postgres::Error) -> bool {
    error.code() == Some(&postgres::error::SqlState::UNIQUE_VIOLATION)
}
