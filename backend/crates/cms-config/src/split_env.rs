//! Retired split env files: a deployment used to keep values in `.env.core`, `.env.contest` and so on, which
//! compose ignored. Each value is moved into `.env`, then into config.toml, and only then is the file deleted.

use std::fs;
use std::path::Path;

use crate::doc::{Doc, toml_entry};
use crate::quote::env_quote;

const FILES: [(&str, &str); 6] = [
    (".env.core", "core"),
    (".env.contest", "contest"),
    (".env.worker", "worker"),
    (".env.infra", "infra"),
    (".env.tailscale", "tailscale"),
    (".env.admin", "admin"),
];

pub fn migrate(
    root: &Path,
    _doc: &Doc,
    config: &mut String,
    env: &mut String,
) -> Result<usize, String> {
    let mut migrated = 0;
    for (file, _) in FILES {
        if !root.join(file).exists() {
            continue;
        }
        let mut doc = Doc::parse(config);
        migrated += migrate_file(root, file, &mut doc, config, env)?;
    }
    Ok(migrated)
}

/// One retired file: its values move into `env`, are promoted into `config`, and the file is
/// deleted. The caller keeps the file when this refuses.
pub fn migrate_file(
    root: &Path,
    file: &str,
    doc: &mut Doc,
    config: &mut String,
    env: &mut String,
) -> Result<usize, String> {
    let path = root.join(file);
    let text = fs::read_to_string(&path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let section = FILES
        .iter()
        .find(|(name, _)| *name == file)
        .map(|(_, section)| *section)
        .unwrap_or("core");
    let pairs = collect(&text, env);
    apply_env(env, &pairs);
    promote(config, doc, section, &pairs)?;
    fs::remove_file(&path).map_err(|error| format!("cannot delete {}: {error}", path.display()))?;
    Ok(pairs.len())
}

/// Only a key `.env` carries no value for is collected: an empty line must not displace a real value.
fn collect(text: &str, env: &str) -> Vec<(String, String)> {
    let mut pairs = Vec::new();
    for line in text.lines() {
        let line = line.trim_end_matches('\r');
        let body = line.strip_prefix("export ").unwrap_or(line);
        let Some((key, raw)) = body.split_once('=') else {
            continue;
        };
        let key = key.trim();
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            continue;
        }
        let value = unquote(raw);
        if value.is_empty() || has_value(env, key) {
            continue;
        }
        if pairs.iter().any(|(name, _)| name == key) {
            continue;
        }
        pairs.push((key.to_string(), value));
    }
    pairs
}

fn apply_env(env: &mut String, pairs: &[(String, String)]) {
    for (key, value) in pairs {
        let prefix = format!("{key}=");
        let mut found = false;
        let mut out = String::with_capacity(env.len());
        for line in env.lines() {
            if !found && line.starts_with(&prefix) {
                out.push_str(&format!("{key}={}\n", env_quote(value)));
                found = true;
            } else {
                out.push_str(line);
                out.push('\n');
            }
        }
        if !found {
            out.push_str(&format!("{key}={}\n", env_quote(value)));
        }
        *env = out;
    }
}

fn promote(
    config: &mut String,
    doc: &Doc,
    section: &str,
    pairs: &[(String, String)],
) -> Result<(), String> {
    if pairs.is_empty() {
        return Ok(());
    }
    let mut fills: Vec<(String, String, String)> = Vec::new();
    let mut inserts: Vec<(String, String)> = Vec::new();
    for (key, value) in pairs {
        match doc.lookup(key) {
            Some((_, live)) if !live.is_empty() => continue,
            Some((owner, _)) => fills.push((key.clone(), value.clone(), owner)),
            None => inserts.push((key.clone(), value.clone())),
        }
    }
    if fills.is_empty() && inserts.is_empty() {
        return Ok(());
    }
    if !inserts.is_empty() && !doc.has_section(section) {
        return Err(format!(
            "no [{section}] section to write {} into: add it to config.toml or delete that key from {section}'s retired env file",
            inserts
                .iter()
                .map(|(key, _)| key.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }
    let mut out = String::with_capacity(config.len());
    let mut current = String::new();
    for line in config.lines() {
        if let Some(name) = header(line) {
            append_inserts(&mut out, &mut inserts, &current, section);
            current = name;
            out.push_str(line);
            out.push('\n');
            continue;
        }
        if let Some(key) = assigned(line)
            && let Some((_, value, _)) = fills
                .iter()
                .find(|(name, _, home)| name == &key && home == &current)
        {
            out.push_str(&toml_entry(&key, value));
            out.push('\n');
            continue;
        }
        out.push_str(line);
        out.push('\n');
    }
    append_inserts(&mut out, &mut inserts, &current, section);
    if !inserts.is_empty() {
        return Err(format!(
            "no [{section}] section to write {} into: add it to config.toml or delete that key from its retired env file",
            inserts
                .iter()
                .map(|(key, _)| key.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        ));
    }
    *config = out;
    Ok(())
}

fn append_inserts(
    out: &mut String,
    inserts: &mut Vec<(String, String)>,
    closed: &str,
    target: &str,
) {
    if closed != target {
        return;
    }
    for (key, value) in inserts.iter() {
        out.push_str(&toml_entry(key, value));
        out.push('\n');
    }
    inserts.clear();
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

fn header(line: &str) -> Option<String> {
    let body = line.split('#').next().unwrap_or("").trim();
    let inner = body.strip_prefix('[')?.strip_suffix(']')?;
    if inner.is_empty() || !inner.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(inner.to_string())
}

fn assigned(line: &str) -> Option<String> {
    let body = line.split('#').next().unwrap_or("").trim();
    let (name, _) = body.split_once('=')?;
    let name = name.trim();
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_env_line_does_not_displace_a_value() {
        assert!(!has_value("K=\n", "K"));
        assert!(has_value("K=x\n", "K"));
        assert!(has_value("K=\"x y\"\n", "K"));
    }

    #[test]
    fn a_collected_key_replaces_its_empty_line() {
        let mut env = String::from("A=\nB=2\n");
        apply_env(&mut env, &[("A".to_string(), "10.0.0.5".to_string())]);
        assert_eq!(env, "A=10.0.0.5\nB=2\n");
    }

    #[test]
    fn a_key_with_a_real_value_is_not_collected() {
        let text = "A=x\n";
        let env = "A=kept\n";
        assert!(collect(text, env).is_empty());
    }

    #[test]
    fn a_key_the_file_already_values_is_only_carried_into_env() {
        let mut config = String::from("[core]\nA = \"set\"\n");
        let doc = Doc::parse(&config);
        let pairs = vec![("A".to_string(), "from-file".to_string())];
        promote(&mut config, &doc, "core", &pairs).unwrap();
        assert_eq!(config, "[core]\nA = \"set\"\n");
    }
}
