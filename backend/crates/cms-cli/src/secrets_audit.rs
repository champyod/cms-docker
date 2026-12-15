//! `__secrets-rotate.sh --audit`'s read-only scan, line for line. It prints key names only, never a value.

use std::fs;
use std::path::Path;

use crate::dotenv;
use crate::secrets::{self, is_default_htpasswd, is_weak_secret};

pub struct Report {
    pub out: String,
    pub err: String,
}

struct Sink {
    out: String,
    err: String,
    weak: u32,
    total: u32,
}
impl Sink {
    fn info(&mut self, line: &str) {
        self.out.push_str(&format!("[INFO] {line}\n"));
        self.total += 1;
    }

    fn warn(&mut self, line: &str) {
        self.err.push_str(&format!("[WARN] {line}\n"));
        self.weak += 1;
        self.total += 1;
    }

    /// One `_audit_env_*` result: the text already carries `OK:`/`WEAK:`/`MISSING:`.
    fn row(&mut self, weak: bool, text: &str) {
        let line = format!("[INFO] {text}\n");
        if text.starts_with("OK:") {
            self.out.push_str(&line);
        } else {
            self.err.push_str(&line.replacen("[INFO]", "[WARN]", 1));
        }
        self.weak += u32::from(weak);
        self.total += 1;
    }
}

/// Run the audit over the tree at `root`, as the script runs it after `cd "$REPO_ROOT"`.
pub fn audit(root: &Path) -> Report {
    let mut sink = Sink {
        out: String::from("[INFO] Secrets audit — scanning .env files and config\n\n"),
        err: String::new(),
        weak: 0,
        total: 0,
    };
    env_pair(&mut sink, root);
    cms_toml(&mut sink, root);
    htpasswd(&mut sink, root, "config/funnel.htpasswd");
    ranking(&mut sink, root);
    htpasswd(&mut sink, root, "config/htpasswd_rws");

    sink.out.push('\n');
    sink.info(&format!(
        "Audit complete: {} weak out of {} checked",
        sink.weak, sink.total
    ));
    remote_worker_ref(&mut sink, root);
    if sink.weak > 0 {
        let line = "Run --generate --out .env.new to create new secrets, then --apply to deploy";
        sink.err.push_str(&format!("[WARN] {line}\n"));
    }
    Report {
        out: sink.out,
        err: sink.err,
    }
}

fn env_pair(sink: &mut Sink, root: &Path) {
    let env = read(root, ".env");
    for key in ["POSTGRES_PASSWORD", "AUTH_SECRET"] {
        let row = env_key_line(env.as_deref(), key, ".env");
        sink.row(row.0, &row.1);
    }
    if let Some(text) = read(root, "admin-panel/.env") {
        for key in ["AUTH_SECRET", "SECRET_KEY"] {
            let row = env_key_line(Some(&text), key, "admin-panel/.env");
            sink.row(row.0, &row.1);
        }
    }
}

/// `_audit_env_key` / `_audit_env_file_key`: weak, ok, or missing, and whether it counts as weak.
/// The first `KEY=` line wins, as awk does.
fn env_key_line(file: Option<&str>, key: &str, file_name: &str) -> (bool, String) {
    let value = file
        .and_then(|text| dotenv::value(text, key))
        .unwrap_or_default();
    if is_weak_secret(&value) {
        (
            true,
            format!("WEAK: {key} in {file_name} — default/placeholder value"),
        )
    } else if value.is_empty() {
        (true, format!("MISSING: {key} in {file_name}"))
    } else {
        (false, format!("OK:   {key} in {file_name}"))
    }
}

fn cms_toml(sink: &mut Sink, root: &Path) {
    let Some(text) = read(root, "config/cms.toml") else {
        return;
    };
    if is_weak_secret(&cms_toml_value(&text)) {
        sink.warn("WEAK: CMS_SECRET_KEY in config/cms.toml is default/empty");
    } else {
        sink.info("OK:   CMS_SECRET_KEY in config/cms.toml");
    }
}

fn htpasswd(sink: &mut Sink, root: &Path, path: &str) {
    if is_default_htpasswd(read(root, path).as_deref()) {
        sink.warn(&format!("WEAK: {path} has default or missing credentials"));
    } else {
        sink.info(&format!("OK:   {path}"));
    }
}

/// The ranking pair is judged by `secrets::ranking_*`, the renderer's own rules.
fn ranking(sink: &mut Sink, root: &Path) {
    if !root
        .join("scripts")
        .join("__ranking_credentials.sh")
        .is_file()
    {
        sink.warn("MISSING: scripts/__ranking_credentials.sh — the ranking pair cannot be checked");
        return;
    }
    let live = read(root, "config/cms.ranking.toml");
    match secrets::ranking_check(live.as_deref()) {
        0 => sink.info("OK:   ranking credential in config/cms.ranking.toml"),
        1 => sink
            .warn("WEAK: ranking credential in config/cms.ranking.toml is empty or a placeholder"),
        2 => sink
            .info("OK:   no config/cms.ranking.toml — no classic ranking credential is deployed"),
        _ => sink.warn("UNKNOWN: the ranking credential could not be checked"),
    }
    let sample = read(root, "config/cms.ranking.sample.toml");
    if secrets::ranking_template_clean(sample.as_deref()) {
        sink.info("OK:   config/cms.ranking.sample.toml ships no credential");
    } else {
        sink.warn(
            "WEAK: config/cms.ranking.sample.toml ships a password — the template must carry none",
        );
    }
}

fn remote_worker_ref(sink: &mut Sink, root: &Path) {
    sink.out.push_str("\n[INFO] Remote worker RPC check\n");
    let env = read(root, ".env").unwrap_or_default();
    let mut remote = false;
    for host in registry_hosts(&env) {
        if host.is_empty() || host == "0.0.0.0" || host == "localhost" || host.starts_with("127.") {
            continue;
        }
        sink.err.push_str(&format!(
            "[WARN]   fleet references remote {host} — push new secrets or RPC breaks\n"
        ));
        remote = true;
    }
    if remote {
        sink.err.push_str("[WARN]   After rotation, push to each remote: --push user@host:/remote/repo/path (repeatable)\n");
    } else {
        sink.out
            .push_str("[INFO]   No remote worker references found — rotation is safe\n");
    }
}

/// `awk -F= '/^WORKER_[0-9]+=/' | cut -d: -f1 | sort -u`: the host of every registry entry.
fn registry_hosts(env: &str) -> Vec<String> {
    let mut hosts: Vec<String> = env
        .lines()
        .filter_map(worker_registry_value)
        .flat_map(|value| value.split_whitespace())
        .map(|value| value.split(':').next().unwrap_or("").to_owned())
        .collect();
    hosts.sort();
    hosts.dedup();
    hosts
}

/// The value of a `WORKER_<digits>=` line, as awk prints it after stripping `^[^=]*=`.
fn worker_registry_value(line: &str) -> Option<&str> {
    let (name, value) = line.split_once('=')?;
    let suffix = name.strip_prefix("WORKER_")?;
    (!suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_digit())).then_some(value)
}

/// `grep -oP 'CMS_SECRET_KEY\s*=\s*\K.*'`: the last value the grep prints is the one the shell keeps.
fn cms_toml_value(text: &str) -> String {
    let mut last = String::new();
    for line in text.lines() {
        let found = line
            .find("CMS_SECRET_KEY")
            .and_then(|at| value_after_key(&line[at..]));
        if let Some(value) = found {
            last = value;
        }
    }
    last
}

fn value_after_key(rest: &str) -> Option<String> {
    let rest = rest.strip_prefix("CMS_SECRET_KEY")?.trim_start();
    let rest = rest.strip_prefix('=')?.trim_start();
    Some(rest.trim_end_matches('\r').to_owned())
}

/// A file's text as the shell reads it, or `None` when it is missing or a directory.
fn read(root: &Path, relative: &str) -> Option<String> {
    let path = root.join(relative);
    path.is_file()
        .then(|| fs::read(&path).ok())
        .flatten()
        .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_lines_take_worker_digits_only() {
        assert_eq!(
            worker_registry_value("WORKER_0=10.0.0.5:26000"),
            Some("10.0.0.5:26000")
        );
        assert_eq!(worker_registry_value("WORKER_NAME=worker-0"), None);
        assert_eq!(worker_registry_value("WORKER_=x"), None);
        assert_eq!(
            registry_hosts("WORKER_1=b:1\nWORKER_0=a:2\nWORKER_2=a:3\n"),
            vec!["a", "b"]
        );
    }

    #[test]
    fn the_last_cms_secret_key_value_wins_trimmed() {
        let text = "a = 1\nCMS_SECRET_KEY = abc  \nCMS_SECRET_KEY=\"q\"\n";
        assert_eq!(cms_toml_value(text), "\"q\"");
        assert_eq!(cms_toml_value("nothing here\n"), "");
    }
}
