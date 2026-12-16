//! The key tables the config.toml migrations log about: the DB keys moved from `[core]` to
//! `[db_default]`, the retired keys with a successor, the dead keys retired with a reason, the
//! sections the generator reads, and the real-run retired-key reporter.

use crate::log;
use crate::toml_lines as lines;

pub const DB_KEYS: [&str; 8] = [
    "POSTGRES_HOST",
    "POSTGRES_PORT",
    "POSTGRES_PORT_EXTERNAL",
    "POSTGRES_DB",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_BACKUP_PASSWORD",
    "POSTGRES_HOST_AUTH_METHOD",
];

pub const RETIRED: [(&str, &str); 8] = [
    ("CONTEST_LISTEN_ADDRESS", "CONTEST_BIND_IP"),
    ("ADMIN_LISTEN_ADDRESS", "ADMIN_BIND_IP"),
    ("RANKING_LISTEN_ADDRESS", "RANKING_BIND_IP"),
    ("ADMIN_NEXT_LISTEN_ADDRESS", "ADMIN_NEXT_BIND_IP"),
    ("TAILSCALE_IP", "INNER_IP"),
    ("DNS_PROVIDER", "ACME_DNS_PROVIDER"),
    ("DNS_CREDENTIALS_FILE", "ACME_DNS_CREDENTIALS_FILE"),
    ("CERTBOT_IMAGE", "ACME_CERTBOT_IMAGE"),
];

pub const DEAD: [(&str, &str); 4] = [
    (
        "RANKING_USERNAME",
        "an admin holding ranking:read, signed with RANKING_SESSION_SECRET",
    ),
    (
        "RANKING_PASSWORD",
        "an admin holding ranking:read, signed with RANKING_SESSION_SECRET",
    ),
    (
        "CMS_RANKING_CONFIG",
        "the ranking service's own config file",
    ),
    (
        "CMS_RANKING_LOG_DIR",
        "the ranking service's own log_dir setting",
    ),
];

pub const READABLE: [&str; 8] = [
    "core",
    "admin",
    "contest",
    "worker",
    "infra",
    "tailscale",
    "rpc",
    "backup",
];

pub const FILE: &str = "config.toml";

/// `migrate_retired_keys` on a real run: the conflicts and unreadable-section warnings go to
/// stderr, the moved keys are announced once the rewrite has landed, and a collected value that
/// did not reach the file warns.
pub fn real_retired(before: &str, after: &str) -> Result<(), u8> {
    let mut conflicts = Vec::new();
    let mut ledger: Vec<(String, String, String)> = Vec::new();
    let mut unreadable: Vec<(String, String, String)> = Vec::new();
    for (key, target) in RETIRED {
        if !lines::defines_key(before, key) {
            continue;
        }
        let section = lines::section_of_key(before, key).unwrap_or_default();
        let value = lines::value_of_key(before, key).unwrap_or_default();
        let live = lines::value_of_key(before, target).unwrap_or_default();
        if !live.is_empty() && live != value {
            conflicts.push(format!(
                "  [{section}] {key} = \"{value}\"   ->   {target} = \"{live}\""
            ));
            continue;
        }
        ledger.push((key.to_string(), section.clone(), target.to_string()));
        if value.is_empty() {
            continue;
        }
        if !lines::defines_key(before, target) && !READABLE.contains(&section.as_str()) {
            unreadable.push((key.to_string(), section.clone(), target.to_string()));
        }
    }
    if !conflicts.is_empty() {
        eprintln!(
            "[ERROR] config.toml sets a retired key to a value its live replacement already differs from:"
        );
        for line in &conflicts {
            eprintln!("{line}");
        }
        for line in [
            "The retired key and its replacement are both live: the value on the left of",
            "an arrow still has a reader, and the one on the right is what that reader",
            "resolves to today. Moving one over the other would change network exposure",
            "or the worker dial target silently, so the choice is yours: reconcile the",
        ] {
            eprintln!("[ERROR] {line}");
        }
        return Err(log::die(
            &format!("two keys in {FILE} by hand and sync again."),
            1,
        ));
    }
    for (key, section, target) in &unreadable {
        let value = lines::value_of_key(before, key).unwrap_or_default();
        log::warn(&format!(
            "[{section}] is a section this generator does not read, so {target} = \"{value}\" cannot be stored: delete {key} from {FILE} by hand, then run the sync again and {target} is merged in from config.toml.example"
        ));
    }
    for (key, section, target) in &ledger {
        let value = lines::value_of_key(before, key).unwrap_or_default();
        if value.is_empty() {
            log::info(&format!(
                "removed retired {key} from {FILE} [{section}] — it was empty and {target} keeps its own value"
            ));
        } else {
            let target_section = lines::section_of_key(after, target).unwrap_or_default();
            log::info(&format!(
                "removed retired {key} = \"{value}\" from {FILE} [{section}] and moved the value onto {target} in [{target_section}]"
            ));
        }
    }
    for (_, target) in RETIRED {
        let collected = ledger.iter().any(|(_, _, name)| name == target);
        let written = lines::value_of_key(before, target) != lines::value_of_key(after, target);
        if collected && !written {
            let value = lines::value_of_key(before, target).unwrap_or_default();
            log::warn(&format!(
                "{target} = \"{value}\" was collected but did not reach {FILE}, so it falls back to whatever the reader's own default resolves to"
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_dead_reason_is_the_reference_sentence() {
        assert!(DEAD[0].1.contains("ranking:read"));
        assert!(!READABLE.contains(&"db_default"));
    }
}
