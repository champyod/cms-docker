//! `cleanupExpiredCreds`: the credential files this relay writes are dropped once they are older than
//! the panel's fifteen minutes. The panel skips the whole scan when the temp directory is crowded and
//! swallows every error, because a cleanup that fails must not change an answer.

use std::time::Duration;

const PREFIX: &str = "cms-creds-";
const MAX_AGE: Duration = Duration::from_secs(15 * 60);
const MAX_ENTRIES: usize = 500;

pub fn cleanup_expired_creds() {
    let directory = std::env::temp_dir();
    let Ok(entries) = std::fs::read_dir(&directory) else {
        return;
    };
    let listed: Vec<_> = entries.flatten().collect();
    if listed.len() > MAX_ENTRIES {
        return;
    }
    for entry in listed {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if !name.starts_with(PREFIX) || !(name.ends_with(".csv") || name.ends_with(".csv.used")) {
            continue;
        }
        let age = entry
            .metadata()
            .ok()
            .and_then(|data| data.modified().ok())
            .and_then(|written| written.elapsed().ok());
        if age.is_some_and(|age| age > MAX_AGE) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}