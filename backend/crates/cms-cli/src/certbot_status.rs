//! `./cms certbot-status`: `scripts/__certbot_status.sh` answered here. The script read the
//! `pending`/`ok`/`error` line the certbot container writes under `config/letsencrypt` and mapped
//! it to a PASS/WARN/FAIL verdict for preflight; the binary reads the same files in the same order
//! and prints the same lines with the same exit code.

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

use crate::funnel;

/// The status file the certbot entrypoint writes on the shared letsencrypt bind mount.
pub const STATUS_FILE: &str = "config/letsencrypt/certbot-status";
/// The lineage root certbot writes its certificates under.
pub const LE_ROOT: &str = "config/letsencrypt/live";
/// The container `docker ps` must name for the domain stack to be up.
pub const CONTAINER: &str = "grader-certbot";
/// The `docker ps` argv that lists the running container names.
pub const PS_ARGS: [&str; 3] = ["ps", "--format", "{{.Names}}"];
/// The four domain keys, in the order the lineage is chosen from the first non-empty one.
pub const DOMAIN_KEYS: [&str; 4] = ["DOMAIN_NAME", "ADMIN_DOMAIN", "OJ_DOMAIN", "RANKING_DOMAIN"];
/// No domain key is set: nothing is owed yet.
pub const NO_DOMAIN: &str = "certbot: no domain configured — nothing to issue";
/// No `grader-certbot` line in `docker ps`: the domain stack is down (not an error on a local box).
pub const NOT_RUNNING: &str = "certbot: grader-certbot is not running — domain stack is down";
/// The first line of the `pending` answer; the detail rides after a ` — ` when the status file has one.
pub const PENDING: &str = "certbot: issuance pending for";
/// The second `pending` line on stdout.
pub const PENDING_HINT: &str =
    "         retriable failures back off and retry; no action needed unless this persists";
/// The first line of the `error` answer, on stderr.
pub const ERROR: &str = "certbot: issuance failed for";
/// The second `error` line on stderr.
pub const ERROR_HINT: &str = "         inspect: docker logs grader-certbot";
/// The `*` arm's stdout line, with `{lineage}` filled in.
pub const NO_STATUS: &str = "certbot: no certificate for {lineage} and no status recorded";
/// The `*` arm's stderr line.
pub const NO_STATUS_HINT: &str =
    "         the certbot container may predate the status file; check: docker logs grader-certbot";

/// Where the tree lives: `CMS_REPO_ROOT` (the shim pins it), else the cwd.
pub fn repo_root() -> PathBuf {
    funnel::repo_root()
}

/// What the run printed: the exit code, the stdout lines and the stderr lines in order.
#[derive(Debug, PartialEq, Eq)]
pub struct Verdict {
    pub code: u8,
    pub stdout: Vec<String>,
    pub stderr: Vec<String>,
}

impl Verdict {
    fn out(code: u8, stdout: Vec<String>) -> Self {
        Self {
            code,
            stdout,
            stderr: Vec::new(),
        }
    }

    fn split(code: u8, stdout: Vec<String>, stderr: Vec<String>) -> Self {
        Self {
            code,
            stdout,
            stderr,
        }
    }
}

/// The entry: the script took no arguments, so none are read.
pub fn run(root: &Path) -> ExitCode {
    let all = settings(root);
    let lineage = configured_lineage(&all).unwrap_or_default();
    let verdict = decide(root, &lineage, &all);
    for line in &verdict.stdout {
        let _ = writeln!(io::stdout(), "{line}");
    }
    for line in &verdict.stderr {
        let _ = writeln!(io::stderr(), "{line}");
    }
    ExitCode::from(verdict.code)
}

/// The four domain keys as the shell saw them after `load_env`: an inherited value loses to the
/// `.env` assignment (the script sourced it under `set -a`), and an empty value counts as unset.
pub fn settings(root: &Path) -> Vec<(String, String)> {
    let mut values: Vec<(String, String)> = Vec::new();
    for key in DOMAIN_KEYS {
        if let Ok(value) = std::env::var(key) {
            values.push((key.to_owned(), value));
        }
    }
    let text = std::fs::read_to_string(root.join(".env")).unwrap_or_default();
    for (key, value) in crate::dotenv::assignments(&text) {
        if !DOMAIN_KEYS.contains(&key.as_str()) {
            continue;
        }
        match values.iter_mut().find(|(name, _)| *name == key) {
            Some(entry) => entry.1 = value,
            None => values.push((key, value)),
        }
    }
    values
}

/// `configured_lineage`: the first non-empty of `DOMAIN_NAME ADMIN_DOMAIN OJ_DOMAIN RANKING_DOMAIN`.
pub fn configured_lineage(settings: &[(String, String)]) -> Option<String> {
    DOMAIN_KEYS.iter().find_map(|key| {
        settings
            .iter()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value.clone())
            .filter(|value| !value.is_empty())
    })
}

/// `read -r state detail < file`: the first line's first whitespace-separated word and the rest of
/// that line (leading blanks dropped); an empty file leaves both empty.
pub fn read_status(text: &str) -> (String, String) {
    let first = text.lines().next().unwrap_or_default();
    let mut words = first.split_whitespace();
    let state = words.next().unwrap_or_default().to_owned();
    let detail = words.collect::<Vec<&str>>().join(" ");
    (state, detail)
}

/// `docker ps --format '{{.Names}}' 2>/dev/null | grep -qx 'grader-certbot'`: a line exactly equal
/// to the container name; a docker that cannot run answers no.
pub fn container_running() -> bool {
    Command::new("docker")
        .args(PS_ARGS)
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|out| names_include(&String::from_utf8_lossy(&out.stdout)))
}

/// The whole-line match: `grader-certbot` alone, never a prefix or suffix.
pub fn names_include(names: &str) -> bool {
    names.lines().any(|line| line == CONTAINER)
}

/// `<head> <lineage>` plus the detail trailer when the status file carried one.
fn with_detail(head: &str, lineage: &str, detail: &str) -> String {
    match detail.is_empty() {
        true => format!("{head} {lineage}"),
        false => format!("{head} {lineage} — {detail}"),
    }
}

fn present(lineage: &str) -> Verdict {
    Verdict::out(0, vec![format!("certbot: certificate present for {lineage}")])
}

fn status_claimed(lineage: &str, le_root: &Path) -> Verdict {
    let path = le_root.join(lineage);
    let absent = path.display();
    let line = format!("certbot: status claims a certificate for {lineage} but {absent} is absent");
    Verdict::out(4, vec![line])
}

fn pending(lineage: &str, detail: &str) -> Verdict {
    let lines = vec![
        with_detail(PENDING, lineage, detail),
        PENDING_HINT.to_owned(),
    ];
    Verdict::out(1, lines)
}

fn failed(lineage: &str, detail: &str) -> Verdict {
    let lines = vec![with_detail(ERROR, lineage, detail), ERROR_HINT.to_owned()];
    Verdict::split(2, Vec::new(), lines)
}

fn no_status(lineage: &str) -> Verdict {
    let line = NO_STATUS.replace("{lineage}", lineage);
    Verdict::split(2, vec![line], vec![NO_STATUS_HINT.to_owned()])
}

/// The whole decision in the script's order: domain configured, container up, certificate on disk,
/// then the recorded status word.
pub fn decide(root: &Path, lineage: &str, all: &[(String, String)]) -> Verdict {
    let any = all.iter().any(|(_, value)| !value.is_empty());
    if !any {
        return Verdict::out(0, vec![NO_DOMAIN.to_owned()]);
    }
    if !container_running() {
        return Verdict::out(3, vec![NOT_RUNNING.to_owned()]);
    }
    let le_root = root.join(LE_ROOT);
    if le_root.join(lineage).is_dir() {
        return present(lineage);
    }
    let text = std::fs::read_to_string(root.join(STATUS_FILE)).unwrap_or_default();
    let (state, detail) = read_status(&text);
    match state.as_str() {
        "ok" => status_claimed(lineage, &le_root),
        "pending" => pending(lineage, &detail),
        "error" => failed(lineage, &detail),
        _ => no_status(lineage),
    }
}

#[cfg(test)]
#[path = "certbot_status_tests.rs"]
mod tests;
