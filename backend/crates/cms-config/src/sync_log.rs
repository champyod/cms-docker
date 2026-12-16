//! The pre-render keys and rejects of the config migrations: the BIND_MODE refusal, the dry-run DB
//! plan, the retired-key dry run (shared by the retired plan), and the moved-keys announcement.

use crate::log;
use crate::sync_log_data::{DB_KEYS, DEAD, FILE, RETIRED};
use crate::toml_lines as lines;

/// `abort_on_unmappable_retired_key BIND_MODE`: a key the generator has no target for stops the
/// run instead of being dropped silently.
pub fn abort_on_bind_mode(text: &str) -> Result<(), u8> {
    if !lines::defines_key(text, "BIND_MODE") {
        return Ok(());
    }
    let section = lines::section_of_key(text, "BIND_MODE").unwrap_or_default();
    let value = lines::value_of_key(text, "BIND_MODE").unwrap_or_default();
    eprintln!(
        "[ERROR] [{section}] BIND_MODE = \"{value}\" is no longer read and has no equivalent key to move its value onto."
    );
    Err(log::die(
        &format!(
            "Delete the BIND_MODE line from {FILE} by hand, then run './cms config sync' again. \
             Each service's *_BIND_IP now decides its published address on its own; a comma-separated \
             list publishes it on several addresses at once. Set the *_BIND_IP key of every service \
             you want reachable."
        ),
        1,
    ))
}

/// `migrate_db_config_keys` on a dry run: a disagreeing `[db_default]` copy stops, every other
/// `[core]` key prints the move.
pub fn dry_run_db(text: &str) -> Result<(), u8> {
    if !lines::key_in_section(text, "core", "POSTGRES_PASSWORD") {
        return Ok(());
    }
    let mut conflicts = Vec::new();
    let mut moved = Vec::new();
    for key in DB_KEYS {
        if !lines::key_in_section(text, "core", key) {
            continue;
        }
        let core = lines::value_in_section(text, "core", key).unwrap_or_default();
        let db = lines::value_in_section(text, "db_default", key).unwrap_or_default();
        if !db.is_empty() && !core.is_empty() && db != core {
            conflicts.push(format!(
                "  [core] {key} = \"{core}\"  ->  [db_default] {key} = \"{db}\""
            ));
            continue;
        }
        moved.push(key);
    }
    if !conflicts.is_empty() {
        eprintln!(
            "[ERROR] config.toml still defines POSTGRES_* in [core] but [db_default] already holds different values:"
        );
        for line in conflicts {
            eprintln!("{line}");
        }
        return Err(log::die(
            &format!(
                "Reconcile the two copies by hand in {FILE} and run './cms config sync' again."
            ),
            1,
        ));
    }
    for key in moved {
        println!("Would move [core] {key} to [db_default]");
    }
    Ok(())
}

/// `migrate_retired_keys` on a dry run: a conflicting live value stops, every retired key still
/// defined prints the line it would move.
pub fn dry_run_retired(text: &str) -> Result<(), u8> {
    for (key, target) in RETIRED {
        if !lines::defines_key(text, key) {
            continue;
        }
        let value = lines::value_of_key(text, key).unwrap_or_default();
        let live = lines::value_of_key(text, target).unwrap_or_default();
        let retired_section = lines::section_of_key(text, key).unwrap_or_default();
        if !live.is_empty() && live != value {
            return Err(log::die(
                &format!(
                    "[{retired_section}] {key} = \"{value}\" would have to overwrite {target} = \"{live}\""
                ),
                1,
            ));
        }
        let target_section = lines::section_of_key(text, target).unwrap_or_default();
        println!(
            "Would migrate [{retired_section}] {key} = \"{value}\" onto [{target_section}] {target} and delete the retired line"
        );
    }
    Ok(())
}

/// The keys the `moved POSTGRES_*` line names, read from the file text before the rewrite.
pub fn moved_db_keys(text: &str) -> Vec<String> {
    if !lines::key_in_section(text, "core", "POSTGRES_PASSWORD") {
        return Vec::new();
    }
    DB_KEYS
        .iter()
        .filter(|key| lines::key_in_section(text, "core", key))
        .map(|key| key.to_string())
        .collect()
}

/// `retire_dead_keys`: the four keys with no successor, on a dry run and on a real run.
pub fn dead_keys(text: &str, dry_run: bool) -> usize {
    let present: Vec<(&str, &str, String)> = DEAD
        .iter()
        .filter(|(key, _)| lines::defines_key(text, key))
        .map(|(key, reason)| {
            (
                *key,
                *reason,
                lines::section_of_key(text, key).unwrap_or_default(),
            )
        })
        .collect();
    if present.is_empty() {
        return 0;
    }
    for (key, reason, section) in &present {
        let notice = format!(
            "retired {key} from {FILE} [{section}] — no reader consumes it; use {reason} instead"
        );
        if dry_run {
            println!("Would remove {notice}");
        } else {
            log::info(&format!("removed {notice}"));
        }
    }
    present.len()
}

/// `drop_stale_section_copies`: a key repeated in a later non-`db_*` section is dropped, and
/// announced.
pub fn stale_copies(text: &str) -> usize {
    let mut first: Vec<(String, String)> = Vec::new();
    let mut dropped = 0;
    let mut section = String::new();
    for line in text.lines() {
        if let Some(name) = lines::header(line) {
            section = name;
            continue;
        }
        let Some((key, _)) = lines::assignment(line) else {
            continue;
        };
        if section.starts_with("db_") {
            continue;
        }
        match first.iter().find(|(name, _)| name == &key) {
            Some((_, owner)) if owner != &section => {
                dropped += 1;
                log::info(&format!(
                    "removed stale {key} from [{section}] in {FILE} - the tooling declares it in [{owner}] only"
                ));
            }
            Some(_) => {}
            None => first.push((key, section.clone())),
        }
    }
    dropped
}

pub fn real_db_keys(keys: &[String]) {
    if keys.is_empty() {
        return;
    }
    log::info(&format!(
        "moved POSTGRES_* from [core] to [db_default]: {}",
        keys.join(" ")
    ));
}
