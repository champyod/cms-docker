//! The host-side Postgres address: `DATABASE_URL` wins unchanged, otherwise the `POSTGRES_*` values
//! build the loopback URL docker-compose publishes (`127.0.0.1:${POSTGRES_PORT_EXTERNAL:-5432}`) and
//! `verify/data/rust-migrate.sh` already uses.

use std::fmt;

const URL_ENV: &str = "DATABASE_URL";
const PASSWORD_ENV: &str = "POSTGRES_PASSWORD";
const USER_ENV: &str = "POSTGRES_USER";
const DB_ENV: &str = "POSTGRES_DB";
const PORT_ENV: &str = "POSTGRES_PORT_EXTERNAL";
const DEFAULT_PORT: u16 = 5432;
const DEFAULT_USER: &str = "cmsuser";
const DEFAULT_DB: &str = "cmsdb";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AddressError {
    /// A required variable was absent or empty; the payload is its name.
    Missing(&'static str),
    /// The published host port is not a TCP port in 1..=65535.
    InvalidPort(String),
}

impl fmt::Display for AddressError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Missing(name) => {
                write!(f, "{name} is not set or empty: the database address cannot be resolved")
            }
            Self::InvalidPort(raw) => {
                write!(f, "{PORT_ENV} is '{raw}', which is not a TCP port (1-65535)")
            }
        }
    }
}

impl std::error::Error for AddressError {}

/// `sslmode=disable` because the workspace's only SQL crate is postgres 0.19 and every connect in
/// backend/crates uses `NoTls`, so a TLS-required URL would fail to connect.
pub fn resolve(lookup: &dyn Fn(&str) -> Option<String>) -> Result<String, AddressError> {
    if let Some(url) = value(lookup, URL_ENV) {
        return Ok(url);
    }
    let password = value(lookup, PASSWORD_ENV).ok_or(AddressError::Missing(PASSWORD_ENV))?;
    let user = value(lookup, USER_ENV).unwrap_or_else(|| DEFAULT_USER.to_owned());
    let database = value(lookup, DB_ENV).unwrap_or_else(|| DEFAULT_DB.to_owned());
    let port = match value(lookup, PORT_ENV) {
        Some(raw) => parse_port(&raw)?,
        None => DEFAULT_PORT,
    };
    Ok(format!(
        "postgresql://{}:{}@127.0.0.1:{port}/{}?sslmode=disable",
        encode(&user),
        encode(&password),
        encode(&database),
    ))
}

/// Absent and empty mean missing; a present value keeps every byte, since dotenv unquoting
/// deliberately preserves the spaces inside quotes and a trimmed password is a different one.
fn value(lookup: &dyn Fn(&str) -> Option<String>, name: &str) -> Option<String> {
    lookup(name).filter(|raw| !raw.is_empty())
}

fn parse_port(raw: &str) -> Result<u16, AddressError> {
    raw.parse::<u16>()
        .ok()
        .filter(|port| *port > 0)
        .ok_or_else(|| AddressError::InvalidPort(raw.to_owned()))
}

/// Percent-encode everything outside RFC 3986's unreserved set, so a password carrying `@`, `:`,
/// `/`, `%` or a space cannot split the URL's authority or alter the credentials.
fn encode(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for byte in raw.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}
