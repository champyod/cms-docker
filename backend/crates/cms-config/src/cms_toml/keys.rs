//! The key rewrites the injector performs on the copied template, in the order it performs them.

use super::captcha::{captcha, rate_limit};
use super::sections::set_section_key;
use super::{Settings, defaulted, map_lines, toml_escape, url_encode};

const DB_URL_PREFIX: &str = "url = \"postgresql+psycopg2://";
const SAMPLE_DB_URL: &str =
    "url = \"postgresql+psycopg2://cmsuser:your_password_here@database:5432/cmsdb\"";
const SECRET_KEY_PREFIX: &str = "secret_key = \"";
const CONTEST_KEYS: [(&str, &str); 6] = [
    ("num_proxies_used", "NUM_PROXIES_USED"),
    ("cookie_duration", "COOKIE_DURATION"),
    ("max_submission_length", "MAX_SUBMISSION_LENGTH"),
    ("max_input_length", "MAX_INPUT_LENGTH"),
    ("submit_local_copy", "SUBMIT_LOCAL_COPY"),
    ("tests_local_copy", "TESTS_LOCAL_COPY"),
];
const CAPTCHA_SECTIONS: [&str; 2] = ["admin_web_server.captcha", "contest_web_server.captcha"];
const LOG_DIR: &str = "/var/local/log/cms";
const CACHE_DIR: &str = "/var/local/cache/cms";
const DATA_DIR: &str = "/var/local/lib/cms";

pub(super) fn rewrite(text: &str, settings: &Settings) -> String {
    let mut text = database(text, settings);
    text = security_url(&text, settings);
    text = secret_key(&text, settings);
    text = contest(&text, settings);
    text = ranking_url(&text, settings);
    for section in CAPTCHA_SECTIONS {
        text = captcha(&text, settings, section);
    }
    for section in CAPTCHA_SECTIONS {
        text = rate_limit(&text, settings, section);
    }
    let text = literals(&text);
    let text = dirs(&text);
    rpc(&text, settings)
}

struct Database {
    user: String,
    password: String,
    db: String,
    host: String,
    port: String,
}

fn database_values(settings: &Settings) -> Database {
    let worker_host = settings.trimmed("WORKER_DB_HOST");
    let (host, port) = if worker_host.is_empty() {
        (
            "database".to_string(),
            defaulted(settings.get("POSTGRES_PORT"), "5432"),
        )
    } else {
        let port = match settings.trimmed("WORKER_DB_PORT") {
            worker_port if worker_port.is_empty() => {
                settings.get("POSTGRES_PORT").unwrap_or_default()
            }
            worker_port => worker_port,
        };
        (worker_host, port)
    };
    Database {
        user: defaulted(settings.get("POSTGRES_USER"), "cmsuser"),
        password: defaulted(settings.get("POSTGRES_PASSWORD"), "your_password_here"),
        db: defaulted(settings.get("POSTGRES_DB"), "cmsdb"),
        host,
        port,
    }
}

/// The services always dial the compose service, never the published address the template names.
fn database(text: &str, settings: &Settings) -> String {
    let values = database_values(settings);
    let url = format!(
        "url = \"postgresql+psycopg2://{}:{}@{}:{}/{}\"",
        url_encode(&values.user),
        url_encode(&values.password),
        toml_escape(&values.host),
        values.port,
        toml_escape(&values.db)
    );
    if !text.lines().any(|line| line.starts_with(DB_URL_PREFIX)) {
        return text.replace(SAMPLE_DB_URL, &url);
    }
    map_lines(text, |line| {
        line.starts_with(DB_URL_PREFIX)
            .then(|| cut_at_closing_quote(line, &url))
            .flatten()
    })
}

/// The classic admin writes as `cms_admin_account_security`; an absent input writes nothing rather
/// than pointing the admin at the services' own role.
fn security_url(text: &str, settings: &Settings) -> String {
    let mut url = settings.env_first("ADMIN_SECURITY_DATABASE_URL");
    if url.is_empty() {
        let password = settings.trimmed("ADMIN_SECURITY_PASSWORD");
        if !password.is_empty() {
            let values = database_values(settings);
            url = format!(
                "postgresql+psycopg2://cms_admin_account_security:{}@{}:{}/{}",
                url_encode(&password),
                toml_escape(&values.host),
                values.port,
                toml_escape(&values.db)
            );
        }
    }
    if url.is_empty() {
        return text.to_string();
    }
    let value = format!("\"{}\"", toml_escape(&url));
    set_section_key(text, "database", "admin_security_url", &value)
}

/// The pattern is unscoped, so the sample's captcha `secret_key = ""` lines are rewritten too.
fn secret_key(text: &str, settings: &Settings) -> String {
    let secret = settings.get("CMS_SECRET_KEY").unwrap_or_default();
    if secret.is_empty() {
        return text.to_string();
    }
    let value = format!("secret_key = \"{}\"", toml_escape(&secret));
    map_lines(text, |line| {
        line.starts_with(SECRET_KEY_PREFIX)
            .then(|| cut_at_closing_quote(line, &value))
            .flatten()
    })
}

fn contest(text: &str, settings: &Settings) -> String {
    let mut text = text.to_string();
    for (key, name) in CONTEST_KEYS {
        let raw = settings.trimmed(name);
        if !raw.is_empty() {
            text = set_section_key(&text, "contest_web_server", key, &raw);
        }
    }
    text
}

fn ranking_url(text: &str, settings: &Settings) -> String {
    let raw = settings.trimmed("CMS_RANKING_URL");
    if raw.is_empty() {
        return text.to_string();
    }
    let value = format!("\"{}\"", toml_escape(&raw));
    set_section_key(text, "global", "ranking_url", &value)
}
fn literals(text: &str) -> String {
    let text = text.replace("\"127.0.0.1\"", "\"0.0.0.0\"");
    text.replace("[\"127.0.0.1\"]", "[\"0.0.0.0\"]")
}

fn dirs(text: &str) -> String {
    let mut text = text.to_string();
    for (key, value) in [
        ("log_dir", LOG_DIR),
        ("cache_dir", CACHE_DIR),
        ("data_dir", DATA_DIR),
    ] {
        text = map_lines(&text, |line| uncommented_dir(line, key, value));
    }
    if !text.contains("log_dir =") {
        text = format!("[global]\nlog_dir = \"{LOG_DIR}\"\n{text}");
    }
    if !text.contains("cache_dir =") {
        let log = format!("log_dir = \"{LOG_DIR}\"");
        let all_three = format!("{log}\ncache_dir = \"{CACHE_DIR}\"\ndata_dir = \"{DATA_DIR}\"");
        text = text.replace(&log, &all_three);
    }
    text
}

/// The sample spells all three keys inside one comment, so the "already present?" guard in `dirs`
/// sees them and never adds the keys: what looks like an uncomment step leaves them unset.
fn uncommented_dir(line: &str, key: &str, value: &str) -> Option<String> {
    let rest = line.strip_prefix('#')?.trim_start();
    rest.starts_with(&format!("{key} = "))
        .then(|| format!("{key} = \"{value}\""))
}

fn rpc(text: &str, settings: &Settings) -> String {
    let secret = settings.trimmed("RPC_SECRET");
    let backdoor = match settings
        .trimmed("RPC_ALLOW_BACKDOOR")
        .to_lowercase()
        .as_str()
    {
        "true" | "1" | "yes" => "true",
        _ => "false",
    };
    let mut text = text.to_string();
    if !secret.is_empty() {
        let line = format!("secret = \"{}\"", toml_escape(&secret));
        text = if has_key(&text, "secret") {
            replace_key(&text, "secret", &line)
        } else if has_header(&text, "rpc") {
            insert_after_header(&text, "rpc", &line)
        } else {
            format!("{text}\n[rpc]\n{line}\n")
        };
    }
    if has_header(&text, "rpc") {
        let line = format!("allow_backdoor = {backdoor}");
        text = if has_key(&text, "allow_backdoor") {
            replace_key(&text, "allow_backdoor", &line)
        } else {
            insert_after_header(&text, "rpc", &line)
        };
    }
    text
}

fn has_key(text: &str, key: &str) -> bool {
    text.lines().any(|line| key_line(line, key))
}

fn key_line(line: &str, key: &str) -> bool {
    line.trim_start()
        .strip_prefix(key)
        .is_some_and(|rest| rest.trim_start().starts_with('='))
}

fn replace_key(text: &str, key: &str, value: &str) -> String {
    map_lines(text, |line| key_line(line, key).then(|| value.to_string()))
}

fn has_header(text: &str, section: &str) -> bool {
    let header = format!("[{section}]");
    text.lines().any(|line| line.starts_with(&header))
}

fn insert_after_header(text: &str, section: &str, value: &str) -> String {
    let header = format!("[{section}]");
    let mut done = false;
    map_lines(text, |line| {
        if done || !line.starts_with(&header) {
            return None;
        }
        done = true;
        Some(format!("{line}\n{value}"))
    })
}

/// A key line is rewritten up to its closing quote, so a trailing comment the template appends to
/// the value survives the rewrite.
fn cut_at_closing_quote(line: &str, replacement: &str) -> Option<String> {
    let index = line.rfind('"')?;
    Some(format!("{replacement}{}", &line[index + 1..]))
}
