//! Retired keys: a key whose job moved to another key carries its value onto that key and then leaves the
//! file, and a key retired with no successor only leaves the file. Both keep every other byte.

use crate::doc::{Doc, toml_entry};

const TARGETS: [(&str, &str); 8] = [
    ("CONTEST_LISTEN_ADDRESS", "CONTEST_BIND_IP"),
    ("ADMIN_LISTEN_ADDRESS", "ADMIN_BIND_IP"),
    ("RANKING_LISTEN_ADDRESS", "RANKING_BIND_IP"),
    ("ADMIN_NEXT_LISTEN_ADDRESS", "ADMIN_NEXT_BIND_IP"),
    ("TAILSCALE_IP", "INNER_IP"),
    ("DNS_PROVIDER", "ACME_DNS_PROVIDER"),
    ("DNS_CREDENTIALS_FILE", "ACME_DNS_CREDENTIALS_FILE"),
    ("CERTBOT_IMAGE", "ACME_CERTBOT_IMAGE"),
];

const DEAD: [&str; 4] = [
    "RANKING_USERNAME",
    "RANKING_PASSWORD",
    "CMS_RANKING_CONFIG",
    "CMS_RANKING_LOG_DIR",
];

/// Returns how many retired keys were resolved, and rewrites `text` in place. A live replacement that
/// already holds a different value stops the run: moving one over the other would change exposure silently.
pub fn migrate(doc: &Doc, text: &mut String) -> Result<usize, String> {
    let mut conflicts = Vec::new();
    let mut bindings: Vec<(String, String)> = Vec::new();
    let mut append: Vec<(String, String)> = Vec::new();
    let mut retired = 0;
    for (key, target) in TARGETS {
        let Some(value) = doc.first(key) else {
            continue;
        };
        retired += 1;
        let live = doc.first(target).unwrap_or("");
        if !live.is_empty() && live != value {
            conflicts.push(format!(
                "  {key} = \"{value}\"   ->   {target} = \"{live}\""
            ));
            continue;
        }
        if value.is_empty() {
            continue;
        }
        if doc.defines(target) {
            bindings.push((target.to_string(), value.to_string()));
        } else {
            append.push((target.to_string(), value.to_string()));
        }
    }
    if !conflicts.is_empty() {
        return Err(format!(
            "config.toml sets a retired key to a value its live replacement already differs from:\n{}\nThe retired key and its replacement are both live: reconcile the two keys in config.toml by hand and sync again.",
            conflicts.join("\n")
        ));
    }
    if retired == 0 {
        return Ok(0);
    }
    let mut out = String::with_capacity(text.len());
    for line in text.lines() {
        if let Some(key) = assigned(line) {
            if let Some((_, target)) = TARGETS.iter().find(|(retired, _)| *retired == key) {
                if let Some((_, value)) = take(&mut append, target) {
                    out.push_str(&toml_entry(target, &value));
                    out.push('\n');
                }
                continue;
            }
            if let Some((_, value)) = take(&mut bindings, &key) {
                out.push_str(&toml_entry(&key, &value));
                out.push('\n');
                continue;
            }
        }
        out.push_str(line);
        out.push('\n');
    }
    *text = out;
    Ok(retired)
}

/// Removes a key retired with no successor. Returns how many lines went.
pub fn retire_dead(text: &mut String) -> usize {
    let mut removed = 0;
    let mut out = String::with_capacity(text.len());
    for line in text.lines() {
        if let Some(key) = assigned(line)
            && DEAD.contains(&key.as_str())
        {
            removed += 1;
            continue;
        }
        out.push_str(line);
        out.push('\n');
    }
    if removed > 0 {
        *text = out;
    }
    removed
}

fn take(list: &mut Vec<(String, String)>, name: &str) -> Option<(String, String)> {
    let index = list.iter().position(|(key, _)| key == name)?;
    Some(list.remove(index))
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
    fn a_value_moves_onto_the_key_that_took_over() {
        let config =
            "[admin]\nDNS_PROVIDER = \"cloudflare\"\nACME_DNS_PROVIDER = \"\"  # comment\nX = 1\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        assert_eq!(migrate(&doc, &mut text).unwrap(), 1);
        assert!(!text.lines().any(|line| line.starts_with("DNS_PROVIDER =")));
        assert!(text.contains("ACME_DNS_PROVIDER = \"cloudflare\"\n"));
        assert!(!text.contains("# comment"));
        assert!(text.contains("X = 1"));
    }

    #[test]
    fn an_undefined_target_lands_where_the_retired_line_stood() {
        let config = "[admin]\nDNS_PROVIDER = \"cloudflare\"\nX = 1\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        migrate(&doc, &mut text).unwrap();
        assert!(text.contains("[admin]\nACME_DNS_PROVIDER = \"cloudflare\"\nX = 1"));
    }

    #[test]
    fn a_disagreeing_replacement_is_refused() {
        let config = "[admin]\nDNS_PROVIDER = \"one\"\nACME_DNS_PROVIDER = \"two\"\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        assert!(migrate(&doc, &mut text).is_err());
        assert_eq!(text, config);
    }

    #[test]
    fn an_empty_retired_value_only_loses_its_line() {
        let config = "[admin]\nDNS_PROVIDER = \"\"\nACME_DNS_PROVIDER = \"\"\nX = 1\n";
        let doc = Doc::parse(config);
        let mut text = config.to_string();
        migrate(&doc, &mut text).unwrap();
        assert!(!text.lines().any(|line| line.starts_with("DNS_PROVIDER =")));
        assert!(text.contains("ACME_DNS_PROVIDER = \"\"\n"));
    }

    #[test]
    fn a_key_with_no_successor_only_loses_its_line() {
        let mut text = String::from("[admin]\nRANKING_USERNAME = \"old\"\nX = 1\n");
        assert_eq!(retire_dead(&mut text), 1);
        assert!(!text.contains("RANKING_USERNAME"));
        assert!(text.contains("X = 1"));
    }
}
