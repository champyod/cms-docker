//! `./cms tool owner-url <container|host>`: the owner-role database URL `scripts/__owner_url.sh`
//! printed. The tree `.env` is sourced the way the script's `set -a; . .env` sourced it — a value in
//! `.env` wins over the inherited environment for the keys it names — then the defaults fill in
//! what neither carries.

use std::path::Path;

use crate::dotenv;

pub const USAGE: &str = "usage: __owner_url.sh <container|host>";
const MIGRATE_USER: &str = "POSTGRES_MIGRATE_USER";
const MIGRATE_PASSWORD: &str = "ADMIN_MIGRATE_PASSWORD";
const DATABASE: &str = "POSTGRES_DB";
const BIND_IP: &str = "DB_BIND_IP";
const EXTERNAL_PORT: &str = "POSTGRES_PORT_EXTERNAL";

/// `Ok` is the URL line to print; `Err` is the usage exit 2's stderr line.
pub fn answer(root: &Path, mode: &str) -> Result<String, String> {
    let dotenv_text = std::fs::read_to_string(root.join(".env")).unwrap_or_default();
    let lookup = |key: &str| -> Option<String> {
        dotenv::value(&dotenv_text, key).or_else(|| std::env::var(key).ok())
    };
    let value = |key: &str, fallback: &str| -> String {
        lookup(key)
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| fallback.to_owned())
    };
    let user = value(MIGRATE_USER, "cms_platform_migrator");
    let pass = lookup(MIGRATE_PASSWORD).unwrap_or_default();
    let db = value(DATABASE, "cmsdb");
    match mode {
        "container" => Ok(format!("postgresql://{user}:{pass}@database:5432/{db}")),
        "host" => {
            let host = value(BIND_IP, "127.0.0.1");
            let port = value(EXTERNAL_PORT, "5432");
            Ok(format!("postgresql://{user}:{pass}@{host}:{port}/{db}"))
        }
        _ => Err(USAGE.to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_usage_line_names_the_script_the_operator_typed() {
        assert_eq!(USAGE, "usage: __owner_url.sh <container|host>");
        assert_eq!(answer(Path::new("/nonexistent"), "nope"), Err(USAGE.to_owned()));
    }
}
