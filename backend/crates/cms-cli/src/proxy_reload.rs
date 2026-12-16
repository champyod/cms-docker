//! `./cms domain-proxy-reload [--strict]`: `scripts/__domain_proxy_reload.sh` answered here.
//! The script re-rendered the front config through `scripts/__domain.sh proxy --apply --yes` and
//! reloaded `grader-nginx-proxy`, always exiting 0 unless `--strict`; the binary spawns the same
//! commands with the same stdio and prints the same lines in the same order.

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

use crate::funnel;

/// The proxy container: a deploy without it has no front to re-render.
pub const CONTAINER: &str = "grader-nginx-proxy";
/// The domain tool the script handed the render to, relative to the repo root.
pub const DOMAIN_SCRIPT: &str = "scripts/__domain.sh";
/// The render argv: non-interactive, applied.
pub const DOMAIN_ARGS: [&str; 3] = ["proxy", "--apply", "--yes"];
/// The `docker ps` argv that decides whether a front is up.
pub const PS_ARGS: [&str; 3] = ["ps", "--format", "{{.Names}}"];
/// The reload argv run inside the container.
pub const RELOAD_ARGS: [&str; 5] = ["exec", "grader-nginx-proxy", "nginx", "-s", "reload"];
/// The reported line when `--strict` has no running front.
pub const FAIL_NOT_RUNNING: &str =
    "[FAIL] grader-nginx-proxy is not running — there is no front to re-render";
/// The reported line when `--strict` cannot re-render the config: no fallback reload.
pub const FAIL_NOT_RERENDERED: &str =
    "[FAIL] domain-proxy-reload: the front config was not re-rendered";
/// The reported line when `--strict` cannot reload the proxy.
pub const FAIL_STRICT_RELOAD: &str = "[FAIL] nginx reload failed in grader-nginx-proxy";
/// The reported warning: the render was rejected, the config in place is reloaded instead.
pub const WARN_NO_RERENDER: &str =
    "[WARN] domain-proxy-reload: could not re-render the front config — reloading the one already in place";
/// The reported warning: the fallback reload failed, the exit stays 0.
pub const WARN_RELOAD: &str = "[WARN] domain-proxy-reload: nginx reload failed in grader-nginx-proxy";
/// An argument that is neither `--strict` nor empty: the script's usage refusal, exit 2.
pub const FAIL_UNKNOWN: &str = "[FAIL] unknown argument";

/// Where `scripts/__domain.sh` lives: `CMS_REPO_ROOT` (the shim pins it), else the cwd.
pub fn repo_root() -> PathBuf {
    funnel::repo_root()
}

/// What the run ended with: an exit code and the stderr lines it prints, in order.
#[derive(Debug, PartialEq, Eq)]
pub struct Verdict {
    pub code: u8,
    pub lines: Vec<String>,
}

impl Verdict {
    fn quiet(code: u8) -> Self {
        Self {
            code,
            lines: Vec::new(),
        }
    }

    fn fail(code: u8, line: &str) -> Self {
        Self {
            code,
            lines: vec![line.to_owned()],
        }
    }
}

/// The entry: `args` is what the operator typed after the verb. Only the first word is examined;
/// any later ones are ignored, as the script's single `case "${1:-}"` did.
pub fn run(root: &Path, args: &[String]) -> ExitCode {
    let verdict = decide(root, args.first().map(String::as_str));
    for line in &verdict.lines {
        emit(line);
    }
    ExitCode::from(verdict.code)
}

/// The first word: `--strict`, nothing at all, or anything else (the usage refusal).
enum Mode {
    Strict,
    Lenient,
    Unknown,
}

fn parse(first: Option<&str>) -> Mode {
    match first {
        Some("--strict") => Mode::Strict,
        None | Some("") => Mode::Lenient,
        Some(_) => Mode::Unknown,
    }
}

fn emit(line: &str) {
    let _ = writeln!(io::stderr(), "{line}");
}

/// The whole decision on one first word: the same order the script ran (`docker ps`; the render;
/// in strict mode the second reload; otherwise the fallback reload with its warnings).
pub fn decide(root: &Path, first: Option<&str>) -> Verdict {
    let mode = parse(first);
    if matches!(mode, Mode::Unknown) {
        let line = format!("{FAIL_UNKNOWN}: {}", first.unwrap_or_default());
        return Verdict::fail(2, &line);
    }
    let strict = matches!(mode, Mode::Strict);
    if !container_running() {
        if strict {
            return Verdict::fail(1, FAIL_NOT_RUNNING);
        }
        return Verdict::quiet(0);
    }
    if rerendered(root) {
        if !strict {
            return Verdict::quiet(0);
        }
        if !reload() {
            return Verdict::fail(1, FAIL_STRICT_RELOAD);
        }
        return Verdict::quiet(0);
    }
    if strict {
        return Verdict::fail(1, FAIL_NOT_RERENDERED);
    }
    let mut lines = vec![WARN_NO_RERENDER.to_owned()];
    if !reload() {
        lines.push(WARN_RELOAD.to_owned());
    }
    Verdict { code: 0, lines }
}

/// `docker ps --format '{{.Names}}' 2>/dev/null | grep -qx grader-nginx-proxy`: any whole line
/// equal to the container name; a docker that cannot run, or prints nothing, answers no.
pub fn container_running() -> bool {
    Command::new("docker")
        .args(PS_ARGS)
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|out| names_include(&String::from_utf8_lossy(&out.stdout)))
}

/// The anchored line match: `^grader-nginx-proxy$` accepts the line alone, never a prefix or suffix.
pub fn names_include(names: &str) -> bool {
    names.lines().any(|line| line == CONTAINER)
}

/// `bash <root>/scripts/__domain.sh proxy --apply --yes </dev/null >/dev/null 2>&1`: stdin is null
/// so an optional-feature prompt cannot hang the deploy, both streams are dropped, and a spawn that
/// fails is the shell's `if bash …` taking the else branch.
pub fn rerendered(root: &Path) -> bool {
    let script = root.join(DOMAIN_SCRIPT);
    Command::new("bash")
        .arg(&script)
        .args(DOMAIN_ARGS)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

/// `docker exec grader-nginx-proxy nginx -s reload >/dev/null 2>&1`: a spawn failure is the
/// shell's `if ! docker …` taking the failure branch.
pub fn reload() -> bool {
    Command::new("docker")
        .args(RELOAD_ARGS)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

#[cfg(test)]
#[path = "proxy_reload_tests.rs"]
mod tests;
