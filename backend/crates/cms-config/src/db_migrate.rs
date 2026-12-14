//! The `POSTGRES_*` migration: an older config keeps the database keys in `[core]`, the writer moves them
//! into `[db_default]` and copies every other byte, so comments and ordering survive a migration.

use crate::doc::Doc;

const DB_KEYS: [&str; 8] = [
    "POSTGRES_HOST",
    "POSTGRES_PORT",
    "POSTGRES_PORT_EXTERNAL",
    "POSTGRES_DB",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_BACKUP_PASSWORD",
    "POSTGRES_HOST_AUTH_METHOD",
];

/// Returns how many keys moved, and rewrites `text` in place. A core copy that disagrees with an existing
/// `[db_default]` value stops the run instead of picking one.
pub fn migrate(doc: &Doc, text: &mut String) -> Result<usize, String> {
    if doc.get("core", "POSTGRES_PASSWORD").is_none() {
        return Ok(0);
    }
    let mut conflicts = Vec::new();
    let mut taken: Vec<(String, String)> = Vec::new();
    for key in DB_KEYS {
        let Some(core_value) = doc.get("core", key) else {
            continue;
        };
        let db_value = doc.get("db_default", key).unwrap_or("");
        if !db_value.is_empty() && !core_value.is_empty() && db_value != core_value {
            conflicts.push(format!(
                "  [core] {key} = \"{core_value}\"  ->  [db_default] {key} = \"{db_value}\""
            ));
            continue;
        }
        taken.push((key.to_string(), core_value.to_string()));
    }
    if !conflicts.is_empty() {
        return Err(format!(
            "config.toml still defines POSTGRES_* in [core] but [db_default] already holds different values:\n{}\nReconcile the two copies by hand in config.toml and run './cms config sync' again.",
            conflicts.join("\n")
        ));
    }
    if taken.is_empty() {
        return Ok(0);
    }
    let moved = taken.len();
    let has_db = doc.has_section("db_default");
    let mut out = String::with_capacity(text.len());
    let mut section = String::new();
    for line in text.lines() {
        let body = line.split('#').next().unwrap_or("").trim();
        if let Some(name) = header(body) {
            flush(&section, has_db, &mut taken, &mut out);
            section = name;
            out.push_str(line);
            out.push('\n');
            continue;
        }
        if let Some(key) = assigned(body) {
            if section == "core" && held(&taken, &key) {
                continue;
            }
            if section == "db_default"
                && let Some(value) = remove(&mut taken, &key)
            {
                if !value.is_empty() {
                    out.push_str(&entry(&key, &value));
                    out.push('\n');
                }
                continue;
            }
        }
        out.push_str(line);
        out.push('\n');
    }
    flush(&section, has_db, &mut taken, &mut out);
    *text = out;
    Ok(moved)
}

fn flush(section: &str, has_db: bool, taken: &mut Vec<(String, String)>, out: &mut String) {
    if section == "core" && !has_db {
        out.push_str("\n[db_default]\n");
        append_pending(taken, out);
    }
    if section == "db_default" && !taken.is_empty() {
        append_pending(taken, out);
    }
}

fn append_pending(taken: &mut Vec<(String, String)>, out: &mut String) {
    for key in DB_KEYS {
        if let Some(value) = remove(taken, key)
            && !value.is_empty()
        {
            out.push_str(&entry(key, &value));
            out.push('\n');
        }
    }
}

fn entry(key: &str, value: &str) -> String {
    let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
    format!("{key} = \"{escaped}\"")
}

fn held(taken: &[(String, String)], key: &str) -> bool {
    taken.iter().any(|(name, _)| name == key)
}

fn remove(taken: &mut Vec<(String, String)>, key: &str) -> Option<String> {
    let index = taken.iter().position(|(name, _)| name == key)?;
    Some(taken.remove(index).1)
}

fn header(body: &str) -> Option<String> {
    let inner = body.strip_prefix('[')?.strip_suffix(']')?;
    if inner.is_empty() || !inner.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return None;
    }
    Some(inner.to_string())
}

fn assigned(body: &str) -> Option<String> {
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
    fn a_core_copy_is_moved_into_the_existing_profile() {
        let config = "[core]\nPOSTGRES_PASSWORD = \"\"\nPOSTGRES_DB = \"cmsdb\"\nOTHER = \"x\"\n[db_default]\nPOSTGRES_DB = \"cmsdb\"  # old comment\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        assert_eq!(migrate(&doc, &mut text).unwrap(), 2);
        assert!(!text.contains("POSTGRES_DB = \"cmsdb\"\nOTHER"));
        assert!(text.contains("POSTGRES_DB = \"cmsdb\"\n"));
        assert!(!text.contains("# old comment"));
        assert!(text.contains("OTHER = \"x\""));
    }

    #[test]
    fn a_missing_profile_is_created_after_core() {
        let config = "[core]\nPOSTGRES_PASSWORD = \"pw\"\nNEXT = \"y\"\n[admin]\nA = \"1\"\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        migrate(&doc, &mut text).unwrap();
        assert!(text.contains("\n[db_default]\nPOSTGRES_PASSWORD = \"pw\"\n"));
        assert!(text.contains("NEXT = \"y\""));
    }

    #[test]
    fn a_disagreeing_copy_is_refused() {
        let config = "[core]\nPOSTGRES_PASSWORD = \"a\"\nPOSTGRES_DB = \"one\"\n[db_default]\nPOSTGRES_DB = \"two\"\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        let error = migrate(&doc, &mut text).unwrap_err();
        assert!(error.contains("POSTGRES_DB"));
        assert_eq!(text, config);
    }

    #[test]
    fn a_config_without_the_core_marker_is_left_alone() {
        let config = "[core]\nPOSTGRES_DB = \"cmsdb\"\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        assert_eq!(migrate(&doc, &mut text).unwrap(), 0);
        assert_eq!(text, config);
    }

    #[test]
    fn an_empty_core_value_does_not_land_in_the_profile() {
        let config = "[core]\nPOSTGRES_PASSWORD = \"\"\nPOSTGRES_DB = \"cmsdb\"\n[db_default]\nPOSTGRES_DB = \"cmsdb\"\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        migrate(&doc, &mut text).unwrap();
        assert!(!text.contains("POSTGRES_PASSWORD"));
    }
}
