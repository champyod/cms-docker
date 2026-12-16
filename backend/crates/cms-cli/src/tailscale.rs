//! `./cms tailscale setup [--hide-ports] [--redeploy] | remove | status`: `scripts/__tailscale_serve.sh`
//! answered here. The `.env` serve map (`TS_HTTPS_*`, `*_PORT_EXTERNAL`), the tailscale calls
//! (`tailscale` then the privileged `sudo tailscale` form only when the first fails), the
//! `--hide-ports` config.toml bind rewrite with the `./cms config sync --no-secrets` and
//! `DEPLOYMENT_TYPE_OVERRIDE=img make -s admin` follow-up — in the script's own order, with the
//! script's own bytes. The usage line says `./cms tailscale` (the command the operator types) where
//! the script printed its own `$0`.

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Output, Stdio};

use crate::funnel;
use crate::funnel::raw_env_value;
use crate::funnel_script::dns_names_in;
use crate::tailscale_script as s;

/// Where `.env` and `config.toml` live: `CMS_REPO_ROOT` (the shim pins it to its own directory),
/// else the directory the binary was started in.
pub fn repo_root() -> PathBuf {
    funnel::repo_root()
}

/// The entry: `args` is what the operator typed after `tailscale` (`["setup", "--hide-ports"]`,
/// `["remove"]`, `["status"]`, or empty for `setup`). An unknown verb is the script's usage
/// refusal, exit 1.
pub fn run(root: &Path, args: &[String]) -> ExitCode {
    let verb = args.first().map(String::as_str).unwrap_or("setup");
    match verb {
        // `cmd_setup "${2:-}" "${3:-}"`: the function receives two words, so its own `$2` is the
        // script's third word (`--hide-ports`) and its `$3` is always empty (`--redeploy` is
        // never honoured through the dispatch — replicated as the shell does it).
        "setup" => cmd_setup(root, args.get(2), None),
        "remove" => cmd_remove(root),
        "status" => cmd_status(root),
        _ => funnel::die(s::USAGE_VERB),
    }
}

/// `DRY_RUN="${TS_DRY_RUN:-0}"` and the test `[ "$DRY_RUN" = 1 ]`: one literal `1`.
fn is_dry_run() -> bool {
    std::env::var("TS_DRY_RUN").ok().as_deref() == Some("1")
}

/// `env_val "$ADMIN_ENV" "$1"`: the raw first-match read of `.env`.
fn env_val(root: &Path, key: &str) -> Option<String> {
    let text = std::fs::read_to_string(root.join(s::ENV_FILE)).ok()?;
    raw_env_value(&text, key)
}

/// `tailscale status >/dev/null 2>&1`: the plain call, no privileged fallback, both streams
/// discarded. A spawn failure is the shell's 127, also non-zero.
fn tailscale_up() -> bool {
    Command::new("tailscale")
        .arg("status")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

/// `require_ts`: `command -v tailscale`, then `tailscale status` succeeding.
fn require_ts() -> Result<(), ExitCode> {
    if !funnel::on_path("tailscale") {
        return Err(funnel::die(s::TAILSCALE_MISSING));
    }
    if !tailscale_up() {
        return Err(funnel::die(s::DAEMON_DOWN));
    }
    Ok(())
}

/// One `tailscale <args>` spawn with stderr discarded: the plain call, or `sudo tailscale` when
/// `privileged`. `None` when the process cannot be spawned at all.
fn spawn_tailscale(args: &[String], privileged: bool) -> Option<Output> {
    let mut command = if privileged {
        let mut command = Command::new("sudo");
        command.arg("tailscale");
        command
    } else {
        Command::new("tailscale")
    };
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .ok()
}

/// `run_tailscale`: `tailscale "$@" 2>/dev/null || run_privileged tailscale "$@"`. The privileged
/// fallback is `tailscale` directly as root or `sudo tailscale` otherwise; when neither is possible
/// the shell's `run_privileged` warns and fails. True when the call succeeded.
fn ts_run(args: &[String]) -> bool {
    if spawn_tailscale(args, false).is_some_and(|out| out.status.success()) {
        return true;
    }
    if funnel::is_root() {
        return spawn_tailscale(args, true).is_some_and(|out| out.status.success());
    }
    if funnel::on_path("sudo") {
        return spawn_tailscale(args, true).is_some_and(|out| out.status.success());
    }
    funnel::warn(&format!(
        "not root and sudo is not installed — run this as root yourself: tailscale {}",
        args.join(" ")
    ));
    false
}

/// `tailscale status --json 2>/dev/null | grep -o '"DNSName": *"[^"]*"' | head -1 | sed
/// 's/.*"\([^"]*\)"$/\1/' | tr -d '.' || true`: the first `grep -o` match, its last quoted run
/// taken by the sed (unchanged when it does not reach the end of the line), dots removed; empty
/// when tailscale fails or prints no line match.
fn first_dns_name() -> String {
    let Some(out) = spawn_tailscale(&["status".to_owned(), "--json".to_owned()], false) else {
        return String::new();
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let Some(first) = dns_names_in(&text).into_iter().next() else {
        return String::new();
    };
    dns_name_value(&first).replace('.', "")
}

/// The sed's `s/.*"\([^"]*\)"$/\1/`: the text between the last quote and a closing quote at the
/// very end, or the whole line when it has no such ending.
fn dns_name_value(match_line: &str) -> &str {
    match match_line.strip_suffix('"').and_then(|body| body.rfind('"')) {
        Some(open) => &match_line[open + 1..match_line.len() - 1],
        None => match_line,
    }
}

/// `cmd_setup arg2 arg3`: `require_ts`, the positional `--hide-ports` / `--redeploy` flags (as
/// `cmd_setup`'s own `$2` and `$3`), the three `tailscale serve --bg` registrations, the URL
/// base line and serve status passthrough, then the optional bind rewrite, config sync and
/// redeploy.
fn cmd_setup(root: &Path, arg2: Option<&String>, arg3: Option<&String>) -> ExitCode {
    if let Err(answer) = require_ts() {
        return answer;
    }
    let hide = arg2.map(String::as_str) == Some("--hide-ports");
    let redeploy = arg3.map(String::as_str) == Some("--redeploy");
    let dry_run = is_dry_run();
    let rows: Vec<s::Row> = s::serve_map(root, &|key| env_val(root, key))
        .into_iter()
        .map(|row| s::Row {
            backend_port: if row.backend_port.is_empty() {
                s::DEFAULT_RANKING_BACKEND.to_owned()
            } else {
                row.backend_port
            },
            ..row
        })
        .collect();
    let fqdn = first_dns_name();
    for row in &rows {
        funnel::info(&s::serve_line(&row.https_port, &row.backend_port, row.label));
        if dry_run {
            println!("{}", s::would_serve(&row.https_port, &row.backend_port));
        } else if !ts_run(&s::serve_up_args(&row.https_port, &row.backend_port)) {
            return funnel::die(&s::serve_failed(row.label, &row.https_port));
        }
    }
    if !dry_run {
        if !fqdn.is_empty() {
            funnel::info(&s::url_base(&fqdn));
        }
        relay_serve_status();
    }
    if hide {
        if let Err(answer) = hide_ports(root, redeploy) {
            return answer;
        }
    }
    ExitCode::SUCCESS
}

/// The `--hide-ports` block: the three bind keys checked, the config.toml rewrite when one is not
/// loopback, `./cms config sync --no-secrets` (failure warns, continues), then the redeploy `make`
/// or the apply hint.
fn hide_ports(root: &Path, redeploy: bool) -> Result<(), ExitCode> {
    let path = root.join(s::CONFIG_TOML);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(_) => return Err(funnel::die(s::CONFIG_MISSING)),
    };
    for key in s::HIDE_KEYS {
        if !s::any_line(&text, |line| s::line_has_key(line, key)) {
            return Err(funnel::die(&s::key_absent(key)));
        }
    }
    let needs_update = s::HIDE_KEYS
        .iter()
        .any(|key| !s::any_line(&text, |line| s::line_is_loopback(line, key)));
    if !needs_update {
        funnel::info(s::ALREADY_LOOPBACK);
    } else {
        let rewritten = match s::rewrite_bind_keys(&text) {
            Ok(rewritten) => rewritten,
            Err(key) => return Err(funnel::die(&s::key_not_found(key, s::CONFIG_TOML))),
        };
        if let Err(error) = std::fs::write(&path, rewritten) {
            return Err(funnel::die(&format!("cannot write {}: {error}", s::CONFIG_TOML)));
        }
        if !run_config_sync(root) {
            funnel::warn(s::SYNC_FAILED);
        }
        funnel::info(s::BINDS_MOVED);
    }
    if redeploy {
        funnel::info(s::RECREATING);
        if let Some(code) = make_admin(root) {
            return Err(code);
        }
    } else {
        funnel::info(s::APPLY_HINT);
    }
    Ok(())
}

/// `./cms config sync --no-secrets`: the tree's own `./cms` with the workdir at the repo root and
/// both streams inherited. A `./cms` that cannot be spawned is the shell's 127 (non-zero).
fn run_config_sync(root: &Path) -> bool {
    Command::new("./cms")
        .arg("config")
        .args(["sync", "--no-secrets"])
        .current_dir(root)
        .status()
        .is_ok_and(|status| status.success())
}

/// `DEPLOYMENT_TYPE_OVERRIDE=img make -s admin || make -s admin`: the second run is the retry;
/// `None` when it succeeded, else its exit code (a non-zero exit with no code becomes 1).
fn make_admin(root: &Path) -> Option<ExitCode> {
    let run = |override_img: bool| -> Option<ExitCode> {
        if override_img {
            Command::new("make")
                .args(["-s", "admin"])
                .current_dir(root)
                .env("DEPLOYMENT_TYPE_OVERRIDE", "img")
                .status()
                .ok()
        } else {
            Command::new("make")
                .args(["-s", "admin"])
                .current_dir(root)
                .status()
                .ok()
        }
        .map(|status| status.code())
        .map(|code| code.map_or(ExitCode::from(1), |c| ExitCode::from(c as u8)))
    };
    let first = run(true);
    if first == Some(ExitCode::SUCCESS) {
        return None;
    }
    match run(false) {
        Some(code) if code != ExitCode::SUCCESS => Some(code),
        _ => None,
    }
}

/// `cmd_remove`: `require_ts`, then one `tailscale serve --https=<hp> off` per row (failure
/// tolerated).
fn cmd_remove(root: &Path) -> ExitCode {
    if let Err(answer) = require_ts() {
        return answer;
    }
    let dry_run = is_dry_run();
    for row in s::serve_map(root, &|key| env_val(root, key)) {
        funnel::info(&s::removing(&row.https_port, row.label));
        if dry_run {
            println!("{}", s::would_off(&row.https_port));
        } else {
            let _ = ts_run(&s::serve_off_args(&row.https_port));
        }
    }
    ExitCode::SUCCESS
}

/// `cmd_status`: `run_tailscale serve status 2>/dev/null || log_die` (stdout passthrough of the
/// first call that succeeds), then a blank line, `Planned mapping:` and the three padded rows —
/// the rows' backend ports as `.env` holds them, an absent one printed as six spaces.
fn cmd_status(root: &Path) -> ExitCode {
    let Some(out) = status_output() else {
        return funnel::die(s::STATUS_UNAVAILABLE);
    };
    let mut stdout = io::stdout().lock();
    let _ = stdout.write_all(&out.stdout);
    let _ = writeln!(stdout);
    let _ = writeln!(stdout, "{}", s::PLANNED_HEADER);
    for row in s::serve_map(root, &|key| env_val(root, key)) {
        let _ = writeln!(stdout, "{}", s::planned(&row.https_port, &row.backend_port, row.label));
    }
    ExitCode::SUCCESS
}

/// `run_tailscale serve status 2>/dev/null`: the plain call, then the privileged form only when it
/// failed; `None` when neither succeeded (or the fallback could not run).
fn status_output() -> Option<Output> {
    let args = ["serve".to_owned(), "status".to_owned()];
    if let Some(out) = spawn_tailscale(&args, false) {
        if out.status.success() {
            return Some(out);
        }
    }
    if funnel::is_root() || funnel::on_path("sudo") {
        if let Some(out) = spawn_tailscale(&args, true) {
            if out.status.success() {
                return Some(out);
            }
        }
    }
    None
}

/// `ts_run serve status || true`: the plain call's stdout is printed (stderr discarded), and only
/// when it failed is the privileged form tried, its stdout printed too on success. Failures print
/// nothing and the caller carries on.
fn relay_serve_status() {
    let args = ["serve".to_owned(), "status".to_owned()];
    if let Some(out) = spawn_tailscale(&args, false) {
        if out.status.success() {
            let _ = io::stdout().write_all(&out.stdout);
            return;
        }
    }
    if funnel::is_root() || funnel::on_path("sudo") {
        if let Some(out) = spawn_tailscale(&args, true) {
            if out.status.success() {
                let _ = io::stdout().write_all(&out.stdout);
            }
        }
    }
}

#[cfg(test)]
#[path = "tailscale_tests.rs"]
mod tests;
