//! The single scratch-URL guard shared by every live fixture.
//!
//! Only `CMS_DB_TEST_URL` is consulted; `DATABASE_URL` is never a fallback.
//! The database name must contain `test` before any connection is attempted,
//! while host and port stay free for lane isolation. Production code does not
//! enforce this name policy.

use sqlx::postgres::PgConnectOptions;
use std::env::VarError;
use std::str::FromStr;

/// The only environment variable this guard consults.
pub const URL_ENV: &str = "CMS_DB_TEST_URL";

/// The message a missing, empty, malformed or production-like URL produces.
pub const PRECONDITION: &str = "CMS_DB_TEST_URL must name a scratch database with \"test\" \
    in its name; DATABASE_URL is never a fallback";

const REQUIRED_NAME_FRAGMENT: &str = "test";

fn require_scratch_url(url: &str) -> Result<String, String> {
    if url.trim().is_empty() {
        return Err(PRECONDITION.to_string());
    }
    let options = PgConnectOptions::from_str(url)
        .map_err(|error| format!("{PRECONDITION}: invalid URL ({error})"))?;
    let name = options.get_database().unwrap_or_default();
    if !name.to_ascii_lowercase().contains(REQUIRED_NAME_FRAGMENT) {
        return Err(format!("{PRECONDITION}: database {name:?} is not scratch"));
    }
    Ok(name.to_string())
}

/// Validate an environment read without connecting, returning URL and name.
pub fn validated_url(value: Result<String, VarError>) -> Result<(String, String), String> {
    let url = value.map_err(|_| PRECONDITION.to_string())?;
    let name = require_scratch_url(&url)?;
    Ok((url, name))
}
