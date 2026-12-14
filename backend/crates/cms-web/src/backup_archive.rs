//! `GET /api/backups/[name]`: the dump download. Its lookup is ported, the download itself is not — a
//! path that resolves is the file this relay has not ported, so it falls through.

use std::path::PathBuf;

use crate::auth::Session;
use crate::http::Answer;
use crate::{access, json};

const SYSTEM_LOCATION_ID: &str = "default";
const ARCHIVE_DIRECTORIES: [&str; 3] = ["db", "volumes", "."];
const ARCHIVE_NOT_FOUND: &str = "Archive not found";
const BACKUP_ROOT_ENV: &str = "BACKUP_DIR";

pub fn archive(session: &Session, url: &str, name: &str, location: Option<&str>) -> Option<Answer> {
    if let Err(answer) = access::gate(session, url, "backup:create", access::Wording::Route) {
        return Some(answer);
    }
    if let Some(id) = location.filter(|id| *id != SYSTEM_LOCATION_ID) {
        return Some(Answer::refused(&format!("Unknown backup location: {id}")));
    }
    match resolve(name) {
        Some(()) => None,
        None => Some(not_found()),
    }
}

/// The name must match the allowlist, the root must exist, and the archive must resolve inside it — the
/// three ways the panel's own resolver answers nothing.
fn resolve(name: &str) -> Option<()> {
    if !archive_name_ok(name) {
        return None;
    }
    let root = backup_root()?;
    let root = std::fs::canonicalize(root).ok()?;
    for directory in ARCHIVE_DIRECTORIES {
        let candidate = root.join(directory).join(name);
        let Ok(resolved) = std::fs::canonicalize(candidate) else {
            continue;
        };
        if resolved.starts_with(&root) && resolved != root {
            return Some(());
        }
    }
    None
}

fn backup_root() -> Option<PathBuf> {
    let configured = std::env::var(BACKUP_ROOT_ENV).ok()?;
    let trimmed = configured.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(PathBuf::from(trimmed))
}

fn archive_name_ok(name: &str) -> bool {
    let allowed = name
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-'));
    allowed
        && name.contains('.')
        && (name.ends_with(".dump") || name.ends_with(".tar.gz") || name.ends_with(".sql.gz"))
}

fn not_found() -> Answer {
    Answer::json(
        "404 Not Found",
        format!(
            "{{\"success\":false,\"error\":{}}}",
            json::string(ARCHIVE_NOT_FOUND)
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_allowlisted_name_is_an_archive() {
        assert!(archive_name_ok("2026-01-02.dump"));
        assert!(archive_name_ok("volume.tar.gz"));
        assert!(!archive_name_ok("1"));
        assert!(!archive_name_ok("../etc/dump.dump"));
        assert!(!archive_name_ok("notes.txt"));
    }
}
