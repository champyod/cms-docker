//! `./cms worker list` and the `worker` argument refusals: `scripts/__worker_tui.sh` answered them
//! here. The fleet registry is read from `config.toml` `[worker]` with the flat `.env` render as its
//! drift check, each shard's memory/cpu/local override resolved with the script's precedence
//! (config.toml first, then `.env`, then the worker-wide default, then `512M` / `0.5`), the scope
//! decided by `is_local_host` (`hostname -s`, `hostname -f`, `hostname -I` or the explicit
//! `WORKER_SHARD<n>_LOCAL`), and the state cell from `docker inspect`. The interactive TUI and the
//! mutating sub-verbs (`deploy`, `stop`, `attach`) are relayed to the script, which stays the one
//! authority for them until their own leaves; a bare `worker` without a terminal is the TUI refusal
//! and is answered here. The usage and refusal lines say `./cms worker` (the command the operator
//! types) where the script printed its own `$0`.

use std::collections::BTreeMap;
use std::io::{self, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

use crate::funnel;
use crate::worker_script as s;

/// Where `.env`, `config.toml` and `scripts/__worker_tui.sh` live: `CMS_REPO_ROOT` (the shim pins
/// it to its own directory), else the directory the binary was started in.
pub fn repo_root() -> PathBuf {
    funnel::repo_root()
}

/// The entry: `args` is what the operator typed after `worker`. `list` is answered here; a bare
/// word or `tui` is the TUI (relayed on a terminal, refused without one); `deploy`, `stop` and
/// `attach` are relayed to the script unchanged; anything else is the script's usage refusal.
pub fn run(root: &Path, args: &[String]) -> ExitCode {
    let word = args.first().map(String::as_str);
    match word {
        Some("list") => list_plain(root),
        None | Some("tui") => tui(root, args),
        Some("deploy") | Some("stop") | Some("attach") => relay(root, args),
        Some(_) => funnel::die(s::USAGE_VERB),
    }
}

/// The interactive TUI: answered by the script only on a terminal; without one the refusal is
/// this binary's.
fn tui(root: &Path, args: &[String]) -> ExitCode {
    if !io::stdin().is_terminal() || !io::stdout().is_terminal() {
        return funnel::die(s::TUI_NEEDS_TTY);
    }
    relay(root, args)
}

/// The mutating sub-verbs and the interactive TUI: `bash scripts/__worker_tui.sh <args>` at the
/// repo root with all three streams inherited, its exit code as ours. `deploy`/`stop` default their
/// target to `all` and `attach` fills its four words with empty strings, as the script's own
/// `case "${1:-tui}"` did, so a bare word still reaches the script's own default.
fn relay(root: &Path, args: &[String]) -> ExitCode {
    let script = root.join(s::WORKER_SCRIPT);
    let mut command = Command::new("bash");
    command.current_dir(root).arg(&script);
    match args {
        [word] if word == "deploy" || word == "stop" => {
            command.arg(word).arg("all");
        }
        [word] if word == "attach" => {
            command.args([word.as_str(), "", "", "", ""]);
        }
        [] => {
            command.arg("tui");
        }
        _ => {
            command.args(args);
        }
    }
    let code = command.status().map_or(127, |status| status.code().unwrap_or(1));
    ExitCode::from(u8::try_from(code).unwrap_or(1))
}

/// `require_env_files`: `.env` then `config.toml`, each missing file its own die.
fn require_env_files(root: &Path) -> Result<(), ExitCode> {
    if !root.join(s::ENV_FILE).is_file() {
        return Err(funnel::die(s::ENV_MISSING));
    }
    if !root.join(s::CONFIG_TOML).is_file() {
        return Err(funnel::die(s::CONFIG_MISSING));
    }
    Ok(())
}

/// `registry_keys` over one file of the tree; an unreadable file has no keys.
fn file_keys(root: &Path, file: &str, key_regex: &str, section: &str) -> Vec<(String, String)> {
    match std::fs::read_to_string(root.join(file)) {
        Ok(text) => s::registry_keys(&text, key_regex, section),
        Err(_) => Vec::new(),
    }
}

/// `shard_val n suffix` and `worker_default key` share one read: the first non-empty decoded value
/// of the key, config.toml `[worker]` first, then the flat `.env`.
fn first_value(root: &Path, key: &str) -> String {
    let toml_rows = file_keys(root, s::CONFIG_TOML, key, s::WORKER_SECTION);
    let env_rows = file_keys(root, s::ENV_FILE, key, "");
    toml_rows
        .into_iter()
        .chain(env_rows)
        .map(|(_, raw)| s::row_value(&raw))
        .find(|value| !value.is_empty())
        .unwrap_or_default()
}

/// The `WORKER_<n>` registry rows of one file as `shard -> host:port`, the last line for a shard
/// winning (the script's associative array).
fn shard_rows(root: &Path, file: &str, section: &str) -> BTreeMap<String, String> {
    file_keys(root, file, s::WORKER_KEY, section)
        .into_iter()
        .filter_map(|(key, raw)| {
            let shard = key.strip_prefix("WORKER_")?;
            (!shard.is_empty()).then(|| (shard.to_owned(), s::row_value(&raw)))
        })
        .collect()
}

/// `registry_rows`: the config.toml registry rows in numeric shard order, after warning once about
/// every drift shape (config.toml only, .env only, value mismatch) — the warnings in the script's
/// `| sort` order, one per line.
fn registry_rows(root: &Path) -> Vec<(String, String)> {
    let toml_v = shard_rows(root, s::CONFIG_TOML, s::WORKER_SECTION);
    let env_v = shard_rows(root, s::ENV_FILE, "");
    let mut drift: Vec<String> = Vec::new();
    for (key, value) in &toml_v {
        if !env_v.contains_key(key) {
            drift.push(s::drift_toml_only(key));
        }
        let _ = value;
    }
    for (key, value) in &env_v {
        match toml_v.get(key) {
            None => drift.push(s::drift_env_only(key, value)),
            Some(toml) if toml != value => drift.push(s::drift_mismatch(key, value, toml)),
            Some(_) => {}
        }
    }
    if !drift.is_empty() {
        funnel::warn(s::DRIFT_BANNER);
        drift.sort();
        for line in &drift {
            funnel::warn(&format!("  {line}"));
        }
        funnel::warn(s::DRIFT_RECONCILE);
    }
    let mut rows: Vec<(String, String)> = toml_v.into_iter().collect();
    rows.sort_by_key(|row| numeric_key(&row.0));
    rows
}

/// `sort -n -u` over the shard keys: a key with digits sorts by its numeric value, a non-numeric key
/// as zero; equal values keep the first key seen.
fn numeric_key(key: &str) -> (u128, String) {
    let digits: String = key.chars().take_while(char::is_ascii_digit).collect();
    let value = digits.parse::<u128>().unwrap_or(0);
    (value, key.to_owned())
}

/// `is_local_host h`: the three literal local spellings, else `hostname -s`, `hostname -f` or any
/// word of `hostname -I` equal to the host.
fn is_local_host(host: &str) -> bool {
    if matches!(host, "0.0.0.0" | "127.0.0.1" | "localhost") {
        return true;
    }
    if hostname_word(&["-s"]) == host || hostname_word(&["-f"]) == host {
        return true;
    }
    hostname_word(&["-I"]).split_whitespace().any(|ip| ip == host)
}

/// `hostname <flag>` with stderr discarded, output trimmed of surrounding whitespace.
fn hostname_word(flag: &[&str]) -> String {
    Command::new("hostname")
        .args(flag)
        .stderr(Stdio::null())
        .output()
        .ok()
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned())
        .unwrap_or_default()
}

/// A registry row of the fleet: the six `|`-separated fields the script's `WORKERS` array holds.
fn fleet_row(root: &Path, idx: &str, host_port: &str) -> Option<Vec<String>> {
    let (host, port) = match host_port.rsplit_once(':') {
        Some((host, port)) => (host, port),
        None => (host_port, host_port),
    };
    if port.is_empty() || !port.bytes().all(|b| b.is_ascii_digit()) {
        funnel::warn(&s::bad_port(idx, host_port));
        return None;
    }
    let memory = limit(root, &format!("WORKER_SHARD{idx}_MEMORY"), s::WORKER_MEMORY_LIMIT, s::DEFAULT_MEMORY);
    let cpus = limit(root, &format!("WORKER_SHARD{idx}_CPU"), s::WORKER_CPU_LIMIT, s::DEFAULT_CPU);
    let explicit = first_value(root, &format!("WORKER_SHARD{idx}_LOCAL"));
    let is_local = if !explicit.is_empty() {
        explicit
    } else if is_local_host(host) {
        "1".to_owned()
    } else {
        "0".to_owned()
    };
    Some(vec![idx.to_owned(), host.to_owned(), port.to_owned(), is_local, memory, cpus])
}
/// The shard override first, then the worker-wide default, then the literal fallback.
fn limit(root: &Path, shard_key: &str, wide_key: &str, fallback: &str) -> String {
    let shard = first_value(root, shard_key);
    if !shard.is_empty() {
        return shard;
    }
    let wide = first_value(root, wide_key);
    if wide.is_empty() {
        fallback.to_owned()
    } else {
        wide
    }
}

/// `fleet_load`: the rows from `registry_rows`, each `host:port` split and completed.
fn fleet_load(root: &Path) -> Vec<Vec<String>> {
    registry_rows(root)
        .into_iter()
        .filter_map(|(idx, host_port)| fleet_row(root, &idx, &host_port))
        .collect()
}

/// `worker_status s`: the container state from the first `docker inspect`, and for a running
/// container its health word from the second; whitespace stripped from both, an empty answer
/// `absent` / `none`.
fn worker_status(shard: &str) -> (String, String) {
    let name = format!("cms-worker-{shard}");
    let state = inspect(&["-f", "{{.State.Status}}"], &name);
    let state = if state.is_empty() { "absent".to_owned() } else { state };
    let health = if state == "running" {
        let health = inspect(
            &["-f", "{{if .Config.Healthcheck}}{{.State.Health.Status}}{{else}}none{{end}}"],
            &name,
        );
        if health.is_empty() {
            "none".to_owned()
        } else {
            health
        }
    } else {
        String::new()
    };
    (state, health)
}

/// `docker inspect -f <fmt> <name> 2>/dev/null | tr -d '[:space:]'`: every ASCII whitespace byte
/// removed from the captured stdout; empty when docker is missing or answers nothing.
fn inspect(args: &[&str], name: &str) -> String {
    Command::new("docker")
        .arg("inspect")
        .args(args)
        .arg(name)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .ok()
        .map(|out| String::from_utf8_lossy(&out.stdout).chars().filter(|c| !c.is_whitespace()).collect())
        .unwrap_or_default()
}

/// `list_plain`: the env files, the fleet, the header, then one row per fleet entry.
fn list_plain(root: &Path) -> ExitCode {
    if let Err(answer) = require_env_files(root) {
        return answer;
    }
    let rows = fleet_load(root);
    let mut stdout = io::stdout().lock();
    let _ = writeln!(stdout, "{}", s::LIST_HEADER);
    for row in &rows {
        let (state, health) = worker_status(&row[0]);
        let _ = writeln!(stdout, "{}", s::list_row(row, &state, &health));
    }
    ExitCode::SUCCESS
}

#[cfg(test)]
#[path = "worker_tests.rs"]
mod tests;
