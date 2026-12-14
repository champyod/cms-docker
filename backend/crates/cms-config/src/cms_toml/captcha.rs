//! The login challenge the two web servers share: thresholds, the provider chain and its per-provider
//! keys, and the shared counter store.

use super::sections::set_section_key;
use super::{Settings, bool_word, toml_escape};

const THRESHOLDS: [(&str, &str); 3] = [
    ("enabled", "CAPTCHA_ENABLED"),
    ("threshold", "CAPTCHA_THRESHOLD"),
    ("ban_threshold", "CAPTCHA_BAN_THRESHOLD"),
];
const SINGLE_PROVIDER_KEYS: [(&str, &str); 3] = [
    ("provider", "CAPTCHA_PROVIDER"),
    ("site_key", "CAPTCHA_SITE_KEY"),
    ("secret_key", "CAPTCHA_SECRET_KEY"),
];
const REDIS_KEYS: [(&str, &str, bool); 3] = [
    ("redis_enabled", "LOGIN_RATE_LIMIT_REDIS_ENABLED", false),
    ("redis_host", "LOGIN_RATE_LIMIT_REDIS_HOST", true),
    ("redis_port", "LOGIN_RATE_LIMIT_REDIS_PORT", false),
];

pub(super) fn captcha(text: &str, settings: &Settings, section: &str) -> String {
    let mut text = text.to_string();
    for (key, name) in THRESHOLDS {
        let raw = settings.trimmed(name);
        if !raw.is_empty() {
            text = set_section_key(&text, section, key, &bool_word(&raw));
        }
    }
    providers(&text, settings, section)
}

/// The chain wins when it is set: each named provider then needs its own `keys.<name>` table, so a
/// challenge can fall through to the next one when the first is unhealthy.
fn providers(text: &str, settings: &Settings, section: &str) -> String {
    let chain = provider_chain(settings);
    if chain.is_empty() {
        return single_provider(text, settings, section);
    }
    let quoted: Vec<String> = chain
        .iter()
        .map(|provider| format!("\"{}\"", toml_escape(provider)))
        .collect();
    let mut text = set_section_key(
        text,
        section,
        "providers",
        &format!("[{}]", quoted.join(", ")),
    );
    for provider in &chain {
        let upper = provider.to_uppercase();
        let keys = [
            ("site_key", format!("CAPTCHA_{upper}_SITE_KEY")),
            ("secret_key", format!("CAPTCHA_{upper}_SECRET_KEY")),
        ];
        for (key, name) in keys {
            let raw = settings.trimmed(&name);
            if !raw.is_empty() {
                let value = format!("\"{}\"", toml_escape(&raw));
                text = set_section_key(&text, &format!("{section}.keys.{provider}"), key, &value);
            }
        }
    }
    text
}

fn provider_chain(settings: &Settings) -> Vec<String> {
    settings
        .trimmed("CAPTCHA_PROVIDERS")
        .split(',')
        .map(|provider| provider.trim().to_lowercase())
        .filter(|provider| !provider.is_empty())
        .collect()
}

fn single_provider(text: &str, settings: &Settings, section: &str) -> String {
    let mut text = text.to_string();
    for (key, name) in SINGLE_PROVIDER_KEYS {
        let raw = settings.trimmed(name);
        if !raw.is_empty() {
            let value = format!("\"{}\"", toml_escape(&raw));
            text = set_section_key(&text, section, key, &value);
        }
    }
    text
}

pub(super) fn rate_limit(text: &str, settings: &Settings, section: &str) -> String {
    let mut text = text.to_string();
    for (key, name, quoted) in REDIS_KEYS {
        let raw = settings.trimmed(name);
        if raw.is_empty() {
            continue;
        }
        let value = bool_word(&raw);
        let value = if quoted {
            format!("\"{value}\"")
        } else {
            value
        };
        text = set_section_key(&text, section, key, &value);
    }
    text
}
