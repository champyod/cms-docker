//! `./cms contest-dns [--mode restart|reload|none]`: `scripts/__contest_dns_refresh.sh` answered
//! here. The script refreshed `cms-nginx-contest` after the contest web server was recreated (nginx
//! resolves its upstream once at startup); the binary spawns the same commands with the same stdio
//! and prints the same lines in the same order. The usage line says `./cms contest-dns` where the
//! script printed its own `$0` — the one approved difference, re-baselined like the funnel,
//! tailscale and handles classes.

use std::io::{self, Write};
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, ExitStatus, Stdio};

use crate::funnel;

pub use crate::contest_dns_script::{
    COMPOSE_FILES, COMPOSE_PROFILES, COMPOSE_UP_ARGS, COMPOSE_VERSION_ARGS, CWS_CONTAINER,
    DEFAULT_MODE, FAIL_INVALID_MODE, FAIL_UNKNOWN, HEALTH_POLL, HEALTH_TIMEOUT, INFO_NONE,
    INFO_RELOAD, INFO_RESTART, INSPECT_ARGS, LEGACY_COMPOSE, MODE_ENV, NGINX_CONTAINER, PS_ARGS,
    RELOAD_ARGS, USAGE, WARN_NOT_HEALTHY, WARN_NO_FRONT_RELOAD, WARN_NO_FRONT_RESTART,
};

/// Where the compose files live: `CMS_REPO_ROOT` (the shim pins it), else the cwd.
pub fn repo_root() -> PathBuf {
    funnel::repo_root()
}

/// The outcome of one run: its exit code, the stdout lines, the stderr lines and the compose argv
/// the script would have word-split when the flags/command are empty.
#[derive(Debug, PartialEq, Eq)]
pub struct Verdict {
    pub code: u8,
    pub stdout: Vec<String>,
    pub stderr: Vec<String>,
}

impl Verdict {
    fn ok(stdout: Vec<String>, stderr: Vec<String>) -> Self {
        Self {
            code: 0,
            stdout,
            stderr,
        }
    }

    fn fail(code: u8, line: String) -> Self {
        Self {
            code,
            stdout: Vec::new(),
            stderr: vec![line],
        }
    }
}

/// What the argument loop decided: a mode to run, or a refusal/usage that ends the run.
pub enum Parsed {
    Mode(String),
    Usage,
    Fail(String),
    /// `--mode` with no value: bash's `shift 2` fails under `set -e`, exit 1 with no line.
    ShiftFail,
}

/// The entry: `args` is what the operator typed after `contest-dns`, in order.
pub fn run(root: &Path, args: &[String]) -> ExitCode {
    let mut info = |message: &str| log_info(message);
    let mut warn = |message: &str| log_warn(message);
    let verdict = decide(root, args, &mut info, &mut warn);
    for line in &verdict.stdout {
        emit_stdout(line);
    }
    for line in &verdict.stderr {
        emit_stderr(line);
    }
    ExitCode::from(verdict.code)
}

/// `log_info`: `[INFO] <message>` on stdout (the fallback the script installs when `common.sh`
/// is absent, which is the same text `common.sh`'s own `log_info` prints).
pub fn log_info(message: &str) {
    let _ = writeln!(io::stdout(), "[INFO] {message}");
}

/// `log_warn`: `[WARN] <message>` on stderr.
pub fn log_warn(message: &str) {
    let _ = writeln!(io::stderr(), "[WARN] {message}");
}

fn emit_stdout(line: &str) {
    let _ = writeln!(io::stdout(), "{line}");
}

fn emit_stderr(line: &str) {
    let _ = writeln!(io::stderr(), "{line}");
}

/// The argument loop: the script's `while` over `$1` with `--mode` (reads `$2` then `shift 2`),
/// `--mode=`, `-h|--help` and the unknown-argument refusal. The default mode is read from the
/// environment (the shim does not forward it) before any argument is read.
pub fn parse_args(args: &[String], mode_env: Option<&str>) -> Parsed {
    let mut mode = mode_env
        .filter(|value| !value.is_empty())
        .unwrap_or(DEFAULT_MODE)
        .to_owned();
    let mut index = 0;
    while index < args.len() {
        let word = args[index].as_str();
        if word == "--mode" {
            mode = args.get(index + 1).cloned().unwrap_or_default();
            // `shift 2` when only one word is left fails under `set -e`: the script exits 1 with
            // no message at all.
            if index + 2 > args.len() {
                return Parsed::ShiftFail;
            }
            index += 2;
        } else if let Some(value) = word.strip_prefix("--mode=") {
            mode = value.to_owned();
            index += 1;
        } else if word == "-h" || word == "--help" {
            return Parsed::Usage;
        } else {
            return Parsed::Fail(format!("{FAIL_UNKNOWN}: {word}"));
        }
    }
    Parsed::Mode(mode)
}

/// The whole decision: the argument loop, then the mode's own path.
pub fn decide<F: FnMut(&str), G: FnMut(&str)>(
    root: &Path,
    args: &[String],
    out: &mut F,
    err: &mut G,
) -> Verdict {
    let mode = match parse_args(args, std::env::var(MODE_ENV).ok().as_deref()) {
        Parsed::ShiftFail => {
            return Verdict {
                code: 1,
                stdout: Vec::new(),
                stderr: Vec::new(),
            };
        }
        Parsed::Usage => {
            let _ = writeln!(io::stdout(), "{USAGE}");
            return Verdict::ok(Vec::new(), Vec::new());
        }
        Parsed::Fail(line) => return Verdict::fail(2, line),
        Parsed::Mode(mode) => mode,
    };
    match mode.as_str() {
        "restart" => {
            out(INFO_RESTART);
            refresh_restart(root, out, err)
        }
        "reload" => {
            out(INFO_RELOAD);
            refresh_reload(err)
        }
        "none" => {
            out(INFO_NONE);
            Verdict::ok(Vec::new(), Vec::new())
        }
        other => Verdict::fail(2, format!("{FAIL_INVALID_MODE}: {other} (expected restart|reload|none)")),
    }
}

/// `docker ps --format '{{.Names}}' 2>/dev/null | grep -q '^cms-nginx-contest$'`: a line exactly
/// equal to the container name.
pub fn container_running() -> bool {
    Command::new("docker")
        .args(PS_ARGS)
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|output| names_include(&String::from_utf8_lossy(&output.stdout)))
}

/// The anchored line match: `^cms-nginx-contest$` accepts the line alone, never a prefix/suffix.
pub fn names_include(names: &str) -> bool {
    names.lines().any(|line| line == NGINX_CONTAINER)
}

/// `docker inspect -f '{{.State.Health.Status}}' cms-contest-web-server 2>/dev/null || echo
/// missing`: the raw word `healthy` is the only pass; a failing inspect is the word `missing`.
pub fn cws_healthy() -> bool {
    let state = Command::new("docker")
        .args(INSPECT_ARGS)
        .stderr(Stdio::null())
        .output()
        .map_or_else(|_| "missing".to_owned(), |output| {
            let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
            let trimmed = stdout.trim_end_matches('\n');
            trimmed.to_owned()
        });
    state == "healthy"
}

/// `wait_cws_healthy 120`: poll the web server's health word, sleeping `HEALTH_POLL` seconds
/// between probes, until it is `healthy` or the timeout has elapsed.
pub fn wait_cws_healthy(probe: &mut dyn FnMut() -> bool, sleep: &mut dyn FnMut(u64)) -> bool {
    let mut elapsed: u64 = 0;
    loop {
        if probe() {
            return true;
        }
        if elapsed >= HEALTH_TIMEOUT {
            return false;
        }
        sleep(HEALTH_POLL);
        elapsed += HEALTH_POLL;
    }
}

/// `refresh_restart`: the front must be up, the web server waited for (a warning when it never is
/// healthy, the restart goes ahead regardless), then the compose recreate with the flags the repo
/// carries.
fn refresh_restart<F: FnMut(&str), G: FnMut(&str)>(
    root: &Path,
    _out: &mut F,
    err: &mut G,
) -> Verdict {
    if !container_running() {
        err(WARN_NO_FRONT_RESTART);
        return Verdict::ok(Vec::new(), Vec::new());
    }
    let healthy = wait_cws_healthy(
        &mut cws_healthy,
        &mut |seconds| {
            let _ = Command::new("sleep")
                .arg(seconds.to_string())
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        },
    );
    if !healthy {
        err(WARN_NOT_HEALTHY);
    }
    let program = compose_cmd();
    let mut args: Vec<String> = Vec::new();
    for flag in compose_flags(root) {
        args.push(flag);
    }
    for profile in COMPOSE_PROFILES {
        args.push(profile.to_owned());
    }
    for up in COMPOSE_UP_ARGS {
        args.push(up.to_owned());
    }
    let status = Command::new(&program[0])
        .args(&program[1..])
        .args(&args)
        .current_dir(root)
        .stdin(Stdio::inherit())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .status();
    let code = exit_code(status);
    if code == 0 {
        Verdict::ok(Vec::new(), Vec::new())
    } else {
        Verdict {
            code,
            stdout: Vec::new(),
            stderr: Vec::new(),
        }
    }
}

/// The subprocess exit code the shell would have propagated under `set -e`: a signal is 128+n.
pub fn exit_code(status: io::Result<ExitStatus>) -> u8 {
    match status {
        Ok(status) => status
            .code()
            .and_then(|code| u8::try_from(code).ok())
            .unwrap_or_else(|| {
                let signal = status.signal().unwrap_or(0);
                u8::try_from(128 + signal).unwrap_or(1)
            }),
        Err(_) => 1,
    }
}

/// `compose_cmd`: `docker compose` when `docker compose version` succeeds, the legacy
/// `docker-compose` binary otherwise. Returns the argv prefix (`["docker", "compose"]` or
/// `["docker-compose"]`).
pub fn compose_cmd() -> Vec<String> {
    let available = Command::new("docker")
        .args(COMPOSE_VERSION_ARGS)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    if available {
        vec!["docker".to_owned(), "compose".to_owned()]
    } else {
        vec![LEGACY_COMPOSE.to_owned()]
    }
}

/// `compose_flags`: `-f docker-compose.yml` then `-f docker-compose.override.yml`, each only when
/// the file exists under the repo root.
pub fn compose_flags(root: &Path) -> Vec<String> {
    let mut flags = Vec::new();
    for file in COMPOSE_FILES {
        if root.join(file).is_file() {
            flags.push("-f".to_owned());
            flags.push(file.to_owned());
        }
    }
    flags
}

/// `refresh_reload`: the front must be up, then the reload inside it; the exec's exit code is the
/// script's under `set -e`.
fn refresh_reload<G: FnMut(&str)>(err: &mut G) -> Verdict {
    if !container_running() {
        err(WARN_NO_FRONT_RELOAD);
        return Verdict::ok(Vec::new(), Vec::new());
    }
    let status = Command::new("docker")
        .args(RELOAD_ARGS)
        .stdin(Stdio::inherit())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .status();
    let code = exit_code(status);
    if code == 0 {
        Verdict::ok(Vec::new(), Vec::new())
    } else {
        Verdict {
            code,
            stdout: Vec::new(),
            stderr: Vec::new(),
        }
    }
}

#[cfg(test)]
#[path = "contest_dns_tests.rs"]
mod tests;
