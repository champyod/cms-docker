//! The sync's secret pass in the reference's own shape: scan each section's keys in file order, fill
//! an empty secret the writer owns with `openssl`, and rewrite its config.toml line with `sed`'s
//! whole-line replacement — or, on a dry run, print what would change.

use std::io::Write;
use std::process::Command;

use crate::doc::Doc;

pub const SECTIONS: [&str; 7] = [
    "core", "admin", "contest", "worker", "infra", "rpc", "backup",
];

const PASSWORD_KEYS: [&str; 2] = ["POSTGRES_PASSWORD", "POSTGRES_BACKUP_PASSWORD"];
const HEX_KEYS: [&str; 14] = [
    "AUTH_SECRET",
    "SECRET_KEY",
    "CMS_SECRET_KEY",
    "RPC_SECRET",
    "RANKING_SESSION_SECRET",
    "ADMIN_LOGIN_PASSWORD",
    "ADMIN_READ_PASSWORD",
    "ADMIN_SECURITY_PASSWORD",
    "ADMIN_MIGRATE_PASSWORD",
    "OFFSITE_ENCRYPT_KEY",
    "GRAFANA_PASSWORD",
    "VAULT_TOKEN",
    "HSM_PIN",
    "CROWDSEC_BOUNCER_KEY",
];

/// Generates the empty secrets, updates `doc` and `text` in place, and returns how many keys were
/// generated. A key the allowlist does not own is left as it stands.
pub fn scan(doc: &mut Doc, text: &mut String, dry_run: bool) -> usize {
    let mut changed = 0;
    for section in SECTIONS {
        let names: Vec<String> = doc.keys_of(section).map(|key| key.name.clone()).collect();
        for name in names {
            let current = doc.get(section, &name).unwrap_or("").to_string();
            if !looks_secret(&name) || !current.is_empty() {
                continue;
            }
            let Some(value) = value_for(&name) else {
                continue;
            };
            if value.is_empty() {
                continue;
            }
            doc.set(section, &name, &value);
            if dry_run {
                println!("Would update config.toml: {name}={value}");
            } else {
                rewrite_line(text, &name, &value);
            }
            changed += 1;
        }
    }
    changed
}

fn looks_secret(name: &str) -> bool {
    ["PASSWORD", "SECRET", "TOKEN", "KEY", "ENCRYPT"]
        .iter()
        .any(|needle| name.contains(needle))
}

/// `generate_secret_for`: the allowlist arm for a key, empty (None) where the reference prints an
/// empty string and writes nothing.
fn value_for(name: &str) -> Option<String> {
    if !looks_secret(name) {
        return None;
    }
    if PASSWORD_KEYS.contains(&name) {
        return Some(password());
    }
    HEX_KEYS.contains(&name).then(hex32)
}

/// `gen_hex32`: `openssl rand -hex 32`, and the reference's clock fallback when openssl answers
/// nothing usable.
fn hex32() -> String {
    match openssl(&["rand", "-hex", "32"]) {
        Some(raw) if !raw.trim().is_empty() => raw.trim().to_string(),
        _ => {
            let seconds = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            format!("fallback_{seconds}")
        }
    }
}

/// `gen_pw`: `openssl rand -base64 12`, `=+/` dropped, the first 16 characters kept.
fn password() -> String {
    let raw = openssl(&["rand", "-base64", "12"]).unwrap_or_default();
    raw.chars()
        .filter(|c| !matches!(*c, '=' | '+' | '/' | '\n' | '\r'))
        .take(16)
        .collect()
}

fn openssl(args: &[&str]) -> Option<String> {
    let output = Command::new("openssl").args(args).output().ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// `sed -i "s|^${key} = .*|${key} = \"${gen_val}\"|"`: only a line that starts with the key and its
/// separator is replaced; the comment and alignment the line carried are lost with it.
fn rewrite_line(text: &mut String, name: &str, value: &str) {
    let prefix = format!("{name} = ");
    let replacement = format!("{name} = \"{value}\"");
    let mut out = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        if line.starts_with(&prefix) {
            out.push_str(&replacement);
            if line.ends_with('\n') {
                out.push('\n');
            }
        } else {
            out.push_str(line);
        }
    }
    *text = out;
    let _ = std::io::stdout().flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_allowlist_owns_the_same_names_the_reference_generates() {
        assert!(value_for("HSM_PIN").is_none());
        assert!(!looks_secret("HSM_PIN"));
        assert!(looks_secret("CAPTCHA_SECRET_KEY"));
        assert!(!value_for("CAPTCHA_SECRET_KEY").is_some_and(|v| v.is_empty()));
        assert!(looks_secret("RANKING_SESSION_SECRET"));
        assert!(!value_for("RANKING_LOGO_PATH").is_some_and(|v| v.is_empty()));
        assert!(!looks_secret("CMS_DOMAIN"));
    }

    #[test]
    fn the_line_is_replaced_without_its_comment() {
        let mut text = String::from("[core]\nCMS_SECRET_KEY = \"\"   # secret\nOTHER = \"\"\n");
        rewrite_line(&mut text, "CMS_SECRET_KEY", "abc");
        assert_eq!(text, "[core]\nCMS_SECRET_KEY = \"abc\"\nOTHER = \"\"\n");
    }

    #[test]
    fn a_dry_run_prints_would_update_and_leaves_the_text_alone() {
        let mut doc = Doc::parse("[core]\nAUTH_SECRET = \"\"\n");
        let mut text = String::from("[core]\nAUTH_SECRET = \"\"\n");
        let changed = scan(&mut doc, &mut text, true);
        assert_eq!(changed, 1);
        assert!(text.contains("AUTH_SECRET = \"\""));
        assert!(!doc.get("core", "AUTH_SECRET").unwrap().is_empty());
    }
}
