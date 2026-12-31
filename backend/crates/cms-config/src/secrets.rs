//! Secret generation: an empty key that the writer owns gets a value, and that value is written back
//! into config.toml the way the reference's `sed` writes it — the whole line replaced, comment and
//! alignment gone, because the line it replaces is the line the value belongs to.

use std::process::Command;

use crate::doc::Doc;

const SECTIONS: [&str; 7] = [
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

/// Returns how many keys were generated, and rewrites `text` in place so the caller can write it back.
pub fn generate(doc: &mut Doc, text: &mut String) -> Result<usize, String> {
    let mut generated = 0;
    for section in SECTIONS {
        let pending: Vec<String> = doc
            .keys_of(section)
            .filter(|key| key.value.is_empty() && is_owned(&key.name))
            .map(|key| key.name.clone())
            .collect();
        for name in pending {
            let value = fresh_value(&name)?;
            doc.set(section, &name, &value);
            rewrite_line(text, &name, &value);
            generated += 1;
        }
    }
    Ok(generated)
}

/// The reference asks two questions, in this order: does the name look like a secret at all, and does
/// the allowlist own it. The first question rejects `HSM_PIN`, whose allowlist arm is therefore dead —
/// reproduced here so a fresh config does not gain a PIN the reference never writes.
fn is_owned(name: &str) -> bool {
    looks_secret(name) && (PASSWORD_KEYS.contains(&name) || HEX_KEYS.contains(&name))
}

fn looks_secret(name: &str) -> bool {
    ["PASSWORD", "SECRET", "TOKEN", "KEY", "ENCRYPT"]
        .iter()
        .any(|needle| name.contains(needle))
}

fn fresh_value(name: &str) -> Result<String, String> {
    if PASSWORD_KEYS.contains(&name) {
        return password();
    }
    hex32()
}

fn openssl(args: &[&str]) -> Option<String> {
    let output = Command::new("openssl").args(args).output().ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).to_string())
}

fn hex32() -> Result<String, String> {
    let raw = openssl(&["rand", "-hex", "32"]);
    match raw {
        Some(bytes) => {
            let value = bytes.trim().to_string();
            if value.is_empty() {
                fallback_hex()
            } else {
                Ok(value)
            }
        }
        None => fallback_hex(),
    }
}

fn fallback_hex() -> Result<String, String> {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| format!("cannot read the clock for a fallback secret: {error}"))?
        .as_secs();
    Ok(format!("fallback_{seconds}"))
}

fn password() -> Result<String, String> {
    let raw =
        openssl(&["rand", "-base64", "12"]).ok_or("openssl is required to generate a password")?;
    let filtered: String = raw
        .chars()
        .filter(|c| !matches!(*c, '=' | '+' | '/') && *c != '\n')
        .collect();
    Ok(filtered.chars().take(16).collect())
}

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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_owned_key_gets_a_value_and_the_line_is_replaced() {
        let mut doc =
            Doc::parse("[core]\nCMS_SECRET_KEY = \"\"   # secret\n[admin]\nAUTH_SECRET = \"\"\n");
        let mut text =
            String::from("[core]\nCMS_SECRET_KEY = \"\"   # secret\n[admin]\nAUTH_SECRET = \"\"\n");
        let count = generate(&mut doc, &mut text).unwrap();
        assert_eq!(count, 2);
        assert!(text.contains("CMS_SECRET_KEY = \""));
        assert!(!text.contains("# secret"));
    }

    #[test]
    fn a_key_the_writer_does_not_own_is_left_alone() {
        let mut doc = Doc::parse("[admin]\nCAPTCHA_SECRET_KEY = \"\"\n");
        let mut text = String::from("[admin]\nCAPTCHA_SECRET_KEY = \"\"\n");
        assert_eq!(generate(&mut doc, &mut text).unwrap(), 0);
        assert_eq!(text, "[admin]\nCAPTCHA_SECRET_KEY = \"\"\n");
    }

    #[test]
    fn a_key_that_already_has_a_value_is_left_alone() {
        let mut doc = Doc::parse("[core]\nCMS_SECRET_KEY = \"set\"\n");
        let mut text = String::from("[core]\nCMS_SECRET_KEY = \"set\"\n");
        assert_eq!(generate(&mut doc, &mut text).unwrap(), 0);
        assert!(text.contains("\"set\""));
    }

    #[test]
    fn a_name_the_guard_does_not_recognise_is_never_generated() {
        let mut doc = Doc::parse("[infra]\nHSM_PIN = \"\"\n");
        let mut text = String::from("[infra]\nHSM_PIN = \"\"\n");
        assert_eq!(generate(&mut doc, &mut text).unwrap(), 0);
        assert_eq!(doc.get("infra", "HSM_PIN"), Some(""));
    }

    #[test]
    fn only_the_named_line_is_rewritten() {
        let mut doc = Doc::parse("[core]\nSECRET_KEY = \"\"\nOTHER_KEY = \"\"\n");
        let mut text = String::from("[core]\nSECRET_KEY = \"\"\nOTHER_KEY = \"\"\n");
        generate(&mut doc, &mut text).unwrap();
        assert!(text.contains("OTHER_KEY = \"\""));
        assert!(!text.contains("SECRET_KEY = \"\""));
    }
}
