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
                write!(f, "{name} is not set: the database address cannot be resolved")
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

fn value(lookup: &dyn Fn(&str) -> Option<String>, name: &str) -> Option<String> {
    lookup(name)
        .map(|raw| raw.trim().to_owned())
        .filter(|raw| !raw.is_empty())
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

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| (*value).to_owned())
        }
    }

    #[test]
    fn database_url_alone_wins_unchanged() {
        let env = [(
            "DATABASE_URL",
            "postgresql://someone:pw@db.example:6543/custom?sslmode=require",
        )];
        assert_eq!(
            resolve(&lookup(&env)).unwrap(),
            "postgresql://someone:pw@db.example:6543/custom?sslmode=require"
        );
    }

    #[test]
    fn postgres_fallback_builds_the_loopback_url() {
        let env = [
            ("POSTGRES_USER", "alice"),
            ("POSTGRES_PASSWORD", "secret"),
            ("POSTGRES_DB", "cmsdb_evaluate"),
        ];
        assert_eq!(
            resolve(&lookup(&env)).unwrap(),
            "postgresql://alice:secret@127.0.0.1:5432/cmsdb_evaluate?sslmode=disable"
        );
        let minimal = [("POSTGRES_PASSWORD", "secret")];
        assert_eq!(
            resolve(&lookup(&minimal)).unwrap(),
            "postgresql://cmsuser:secret@127.0.0.1:5432/cmsdb?sslmode=disable"
        );
    }

    #[test]
    fn both_present_database_url_wins() {
        let env = [
            ("DATABASE_URL", "postgresql://wins@host:6000/other"),
            ("POSTGRES_USER", "alice"),
            ("POSTGRES_PASSWORD", "secret"),
            ("POSTGRES_DB", "cmsdb"),
        ];
        assert_eq!(
            resolve(&lookup(&env)).unwrap(),
            "postgresql://wins@host:6000/other"
        );
    }

    #[test]
    fn empty_database_url_falls_through_to_postgres() {
        let env = [
            ("DATABASE_URL", "   "),
            ("POSTGRES_PASSWORD", "secret"),
        ];
        assert_eq!(
            resolve(&lookup(&env)).unwrap(),
            "postgresql://cmsuser:secret@127.0.0.1:5432/cmsdb?sslmode=disable"
        );
    }

    #[test]
    fn a_missing_password_names_postgres_password() {
        let env = [("POSTGRES_USER", "alice")];
        let error = resolve(&lookup(&env)).unwrap_err();
        assert_eq!(error, AddressError::Missing("POSTGRES_PASSWORD"));
        assert!(error.to_string().contains("POSTGRES_PASSWORD"));
        let empty = [("POSTGRES_PASSWORD", "")];
        assert_eq!(
            resolve(&lookup(&empty)).unwrap_err(),
            AddressError::Missing("POSTGRES_PASSWORD")
        );
    }

    #[test]
    fn a_custom_published_port_is_honoured() {
        let env = [
            ("POSTGRES_PASSWORD", "secret"),
            ("POSTGRES_PORT_EXTERNAL", "55432"),
        ];
        assert_eq!(
            resolve(&lookup(&env)).unwrap(),
            "postgresql://cmsuser:secret@127.0.0.1:55432/cmsdb?sslmode=disable"
        );
        let bad = [
            ("POSTGRES_PASSWORD", "secret"),
            ("POSTGRES_PORT_EXTERNAL", "not-a-port"),
        ];
        assert_eq!(
            resolve(&lookup(&bad)).unwrap_err(),
            AddressError::InvalidPort("not-a-port".to_owned())
        );
    }

    #[test]
    fn passwords_with_special_characters_are_percent_encoded() {
        let env = [("POSTGRES_PASSWORD", "p@ss:w/ord %")];
        assert_eq!(
            resolve(&lookup(&env)).unwrap(),
            "postgresql://cmsuser:p%40ss%3Aw%2Ford%20%25@127.0.0.1:5432/cmsdb?sslmode=disable"
        );
    }
}
