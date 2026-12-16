//! The retired split env files as the whole sync sees them: each value is moved into `.env`,
//! promoted into config.toml, and only then is the file deleted — or, on a dry run, each step is
//! announced. The rewriting is `split_env`'s.

use std::fs;
use std::path::Path;

use crate::log;
use crate::split_env;
use crate::sync_env;

pub const FILES: [(&str, &str); 6] = [
    (".env.core", "core"),
    (".env.contest", "contest"),
    (".env.worker", "worker"),
    (".env.infra", "infra"),
    (".env.tailscale", "tailscale"),
    (".env.admin", "admin"),
];

/// One key collected from a split file: the key and its unquoted value.
pub struct Pair {
    pub key: String,
    pub value: String,
}

/// Every non-empty key the file carries that `.env` has no value for, first key wins.
pub fn collect(text: &str, env: &str) -> Vec<Pair> {
    let mut pairs: Vec<Pair> = Vec::new();
    for line in text.lines() {
        let line = line.trim_end_matches('\r');
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let body = line.strip_prefix("export ").unwrap_or(line);
        let Some((key, raw)) = body.split_once('=') else {
            continue;
        };
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            continue;
        }
        let value = unquote(raw);
        if value.is_empty() || has_value(env, key) {
            continue;
        }
        if pairs.iter().any(|pair| pair.key == key) {
            continue;
        }
        pairs.push(Pair {
            key: key.to_string(),
            value,
        });
    }
    pairs
}

fn has_value(env: &str, key: &str) -> bool {
    let prefix = format!("{key}=");
    env.lines()
        .find_map(|line| line.strip_prefix(&prefix))
        .is_some_and(|raw| !unquote(raw).is_empty())
}

fn unquote(raw: &str) -> String {
    let value = raw.trim_end_matches('\r');
    for quote in ['"', '\''] {
        if let Some(inner) = value.strip_prefix(quote)
            && let Some(body) = inner.strip_suffix(quote)
        {
            return body.to_string();
        }
    }
    value.to_string()
}

/// Where a collected key lands in config.toml: `Valued` already holds a value, `Fill` defines the
/// key empty, `Insert` does not define it at all.
pub enum Home {
    Valued(String),
    Fill(String),
    Insert,
}

/// `classify_split_keys`: read from the file text, so the log lines name the section the key lives
/// in.
pub fn classify<'a>(config: &str, pairs: &'a [Pair]) -> Vec<(&'a Pair, Home)> {
    let mut defined: Vec<(String, String)> = Vec::new();
    let mut valued: Vec<(String, String)> = Vec::new();
    let mut section = String::new();
    for line in config.lines() {
        if let Some(name) = crate::toml_lines::header(line) {
            section = name;
            continue;
        }
        let Some((key, rest)) = crate::toml_lines::assignment(line) else {
            continue;
        };
        if !pairs.iter().any(|pair| pair.key == key) {
            continue;
        }
        if !defined.iter().any(|(name, _)| name == &key) {
            defined.push((key.clone(), section.clone()));
        }
        if !valued.iter().any(|(name, _)| name == &key) && !crate::doc::value_of(rest).is_empty() {
            valued.push((key, section.clone()));
        }
    }
    pairs
        .iter()
        .map(|pair| {
            if let Some((_, owner)) = valued.iter().find(|(name, _)| name == &pair.key) {
                return (pair, Home::Valued(owner.clone()));
            }
            if let Some((_, owner)) = defined.iter().find(|(name, _)| name == &pair.key) {
                return (pair, Home::Fill(owner.clone()));
            }
            (pair, Home::Insert)
        })
        .collect()
}

/// `migrate_split_env_files` on a dry run: every step that would happen, printed.
pub fn report_dry_run(src: &str, config: &str, pairs: &[Pair]) {
    let placed = classify(config, pairs);
    for (pair, _) in &placed {
        println!("Would migrate {} from {src} into .env", pair.key);
    }
    for (pair, home) in &placed {
        if let Home::Fill(owner) = home {
            println!(
                "Would fill the empty {} in config.toml [{owner}] with the value from {src}",
                pair.key
            );
        }
    }
    for (pair, home) in &placed {
        if let Home::Insert = home {
            println!(
                "Would add {} to config.toml [{}] from {src}",
                pair.key,
                section_for(src)
            );
        }
    }
    println!("Would delete retired split env file {src}");
}

fn section_for(src: &str) -> &'static str {
    FILES
        .iter()
        .find(|(name, _)| *name == src)
        .map(|(_, section)| *section)
        .unwrap_or("")
}

/// The log lines a successful real-run migration prints.
pub fn report_migrated(src: &str, pairs: &[Pair], config: &str) {
    for pair in pairs {
        log::info(&format!("migrated {} from {src} into .env", pair.key));
    }
    let placed = classify(config, pairs);
    for (pair, home) in &placed {
        if let Home::Valued(owner) = home {
            log::info(&format!(
                "kept {} already set in [{owner}] — the value in {src} was not needed",
                pair.key
            ));
        }
    }
    for (pair, home) in &placed {
        if let Home::Fill(owner) = home {
            log::info(&format!(
                "filled empty {} in config.toml [{owner}] from {src}",
                pair.key
            ));
        }
    }
    for (pair, home) in &placed {
        if let Home::Insert = home {
            log::info(&format!(
                "added {} to config.toml [{}] from {src}",
                pair.key,
                section_for(src)
            ));
        }
    }
}

/// The split files, in the order the reference walks them.
pub fn present(root: &Path) -> Vec<&'static str> {
    FILES
        .iter()
        .filter(|(name, _)| fs::read_to_string(root.join(name)).is_ok())
        .map(|(name, _)| *name)
        .collect()
}

/// The real-run migration, one file at a time, in the reference's order. Returns how many keys moved.
pub fn migrate(
    root: &Path,
    doc: &mut crate::doc::Doc,
    config: &mut String,
    env: &mut String,
) -> usize {
    let _ = (split_env::migrate, sync_env::render);
    let mut moved = 0;
    for file in present(root) {
        let Ok(text) = fs::read_to_string(root.join(file)) else {
            continue;
        };
        let pairs = collect(&text, env);
        let before = config.clone();
        match split_env::migrate_file(root, file, doc, config, env) {
            Ok(count) => {
                moved += count;
                report_migrated(file, &pairs, &before);
                if fs::remove_file(root.join(file)).is_ok() {
                    log::info(&format!("deleted retired split env file {file}"));
                } else {
                    log::warn(&format!("could not delete {file} — remove it manually"));
                }
            }
            Err(error) => {
                log::warn(&format!(
                    "could not store the keys of {file} in config.toml — {file} kept"
                ));
                log::warn(&format!("migration of {file} failed — {error}"));
            }
        }
    }
    moved
}
