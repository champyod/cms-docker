//! `./cms tool resolve <prisma|tsx>`: `scripts/__resolve_tool.sh`'s search for a tool the migration
//! path needs, answered here — every location it can plausibly live in, on both sides of the
//! container boundary, in the script's order.
//!
//! Output on success: ONE line, three tab-separated fields — `<where>\t<dir>\t<command>`, where
//! `<where>` is `container` or `host`, `<dir>` is the working directory the command must run from
//! and `<command>` is the command. On failure: the ordered list of what was tried, on stderr, and
//! exit 1. A candidate is accepted only if it runs AND the file it is meant to operate on is
//! reachable from the directory it would run in.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::admin;

/// One tool's names in the script: the binary on PATH, the package a runner fetches, and the file
/// whose presence proves the tool can see what it operates on from its directory.
struct Spec {
    bin: &'static str,
    pkg: &'static str,
    present: &'static str,
}

const PRISMA: Spec = Spec {
    bin: "prisma",
    pkg: "prisma@6",
    present: "prisma/schema.prisma",
};
const TSX: Spec = Spec {
    bin: "tsx",
    pkg: "tsx@4",
    present: "prisma/seed-permissions.ts",
};
const PANEL_DIR: &str = "admin-panel";
const PANEL_BIN_IN_CONTAINER: &str = "/repo-root/admin-panel/node_modules/.bin";
const APP_DIR: &str = "/app";
const REPO_PANEL_DIR: &str = "/repo-root/admin-panel";

pub struct Request {
    pub tool: String,
    pub root: PathBuf,
}

/// The candidate that answered: which side it lives on, the directory it runs from, its command.
pub struct Resolved {
    pub place: &'static str,
    pub dir: String,
    pub command: String,
}

pub enum Outcome {
    Found(Resolved),
    /// Unknown tool word: the usage line, exit 2.
    Usage(String),
    /// Nothing worked: the ERROR block, exit 1.
    NoTool(String),
}

impl Resolved {
    /// The three tab-separated fields the caller splits on.
    pub fn line(&self) -> String {
        format!("{}\t{}\t{}", self.place, self.dir, self.command)
    }
}

pub fn usage_line() -> String {
    "usage: __resolve_tool.sh <prisma|tsx>".to_owned()
}

pub fn resolve(request: &Request) -> Outcome {
    // The script asks which admin container may be exec'd into before it reads its tool word, so
    // the container lookup's `docker ps` happens even on a usage error.
    let container = admin::answer();
    let spec = match request.tool.as_str() {
        "prisma" => PRISMA,
        "tsx" => TSX,
        _ => return Outcome::Usage(usage_line()),
    };
    let local = env_or("CMS_PROBE_TIMEOUT", "15");
    let fetch = env_or("CMS_FETCH_PROBE_TIMEOUT", "180");
    let root = request.root.as_path();
    let mut tried: Vec<String> = Vec::new();
    let up = on_path("docker") && running(&container);
    if up {
        if let Some(found) = in_container(&container, &spec, &local, &fetch, &mut tried) {
            return Outcome::Found(found);
        }
    }
    if let Some(found) = on_host(root, &spec, &local, &fetch, &mut tried) {
        return Outcome::Found(found);
    }
    Outcome::NoTool(report(&spec, &tried, &container, up))
}

fn in_container(
    container: &str,
    spec: &Spec,
    local: &str,
    fetch: &str,
    tried: &mut Vec<String>,
) -> Option<Resolved> {
    let dir = if answers(&["exec", container, "test", "-f", &format!("{APP_DIR}/{}", spec.present)]) {
        APP_DIR
    } else {
        REPO_PANEL_DIR
    };
    let candidates = [
        (format!("{dir}/node_modules/.bin/{}", spec.bin), local),
        (format!("{PANEL_BIN_IN_CONTAINER}/{}", spec.bin), local),
    ];
    for (command, budget) in candidates {
        if let Some(found) = try_container(container, dir, &command, spec, budget, tried) {
            return Some(found);
        }
    }
    if answers(&["exec", container, "sh", "-lc", &format!("command -v {}", spec.bin)]) {
        if let Some(found) = try_container(container, dir, spec.bin, spec, local, tried) {
            return Some(found);
        }
    } else {
        tried.push(format!("container:{dir}: {} (not on PATH)", spec.bin));
    }
    for (runner, commands) in runner_commands(spec, local, fetch) {
        let installed = answers(&["exec", container, "sh", "-lc", &format!("command -v {runner}")]);
        if !installed {
            tried.push(format!("container:{dir}: {runner} (not installed)"));
            continue;
        }
        for (command, budget) in commands {
            if command.is_empty() {
                continue;
            }
            if let Some(found) = try_container(container, dir, &command, spec, &budget, tried) {
                return Some(found);
            }
        }
    }
    None
}

/// The runner candidates the script tries, per runner: `pnpm exec <bin>` then `pnpm dlx <pkg>`;
/// `bun x <pkg>`; `npx --yes <pkg>`. The empty second slot means the runner has one candidate.
fn runner_commands(
    spec: &Spec,
    local: &str,
    fetch: &str,
) -> [(&'static str, [(String, String); 2]); 3] {
    let bin = spec.bin.to_owned();
    let pkg = spec.pkg.to_owned();
    [
        (
            "pnpm",
            [
                (format!("pnpm exec {bin}"), local.to_owned()),
                (format!("pnpm dlx {pkg}"), fetch.to_owned()),
            ],
        ),
        (
            "bun",
            [(format!("bun x {pkg}"), fetch.to_owned()), (String::new(), String::new())],
        ),
        (
            "npx",
            [(format!("npx --yes {pkg}"), fetch.to_owned()), (String::new(), String::new())],
        ),
    ]
}

fn on_host(
    root: &Path,
    spec: &Spec,
    local: &str,
    fetch: &str,
    tried: &mut Vec<String>,
) -> Option<Resolved> {
    let local_bin = format!("{PANEL_DIR}/node_modules/.bin/{}", spec.bin);
    if let Some(found) = try_host(root, &local_bin, spec, local, tried) {
        return Some(found);
    }
    if on_path(spec.bin) {
        if let Some(found) = try_host(root, spec.bin, spec, local, tried) {
            return Some(found);
        }
    } else {
        tried.push(format!("host:{PANEL_DIR}: {} (not on PATH)", spec.bin));
    }
    let home = format!("{}/.bun/bin/{}", std::env::var("HOME").unwrap_or_default(), spec.bin);
    if is_executable(Path::new(&home)) {
        if let Some(found) = try_host(root, &home, spec, local, tried) {
            return Some(found);
        }
    }
    for (runner, commands) in runner_commands(spec, local, fetch) {
        if !on_path(runner) {
            continue;
        }
        for (command, budget) in commands {
            if command.is_empty() {
                continue;
            }
            if let Some(found) = try_host(root, &command, spec, &budget, tried) {
                return Some(found);
            }
        }
    }
    None
}

/// `timeout <budget> docker exec <container> sh -lc "cd '<dir>' 2>/dev/null && [ -f '<PRESENT>' ]
/// && <cmd> --version"` with both streams discarded. The single quotes and the inner expansion are
/// the container shell's, so the string is built before it is handed to `sh -lc`.
fn try_container(
    container: &str,
    dir: &str,
    command: &str,
    spec: &Spec,
    budget: &str,
    tried: &mut Vec<String>,
) -> Option<Resolved> {
    tried.push(format!("container:{dir}: {command}"));
    let script = format!(
        "cd '{dir}' 2>/dev/null && [ -f '{}' ] && {command} --version",
        spec.present
    );
    let asked = Command::new("timeout")
        .args([budget, "docker", "exec", container, "sh", "-lc", &script])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    if asked.is_ok_and(|status| status.success()) {
        return Some(Resolved::new("container", dir, command));
    }
    None
}

/// `( cd <dir> 2>/dev/null && [ -f <PRESENT> ] && timeout <budget> <cmd> --version )`: the cwd is
/// the repo root, `<dir>` is checked under it, and `<cmd>` is word-split the way the unquoted
/// expansion split it. A command whose first word is not on PATH cannot run: `timeout` exits 127,
/// a failure like any other. `timeout` is spawned as the script's own, after the file check, so a
/// probe of a missing file never starts a runner that might fetch.
fn try_host(
    root: &Path,
    command: &str,
    spec: &Spec,
    budget: &str,
    tried: &mut Vec<String>,
) -> Option<Resolved> {
    tried.push(format!("host:{PANEL_DIR}: {command}"));
    let dir = root.join(PANEL_DIR);
    let present = root.join(PANEL_DIR).join(spec.present);
    if !dir.is_dir() || !present.is_file() {
        return None;
    }
    let words: Vec<&str> = command.split_whitespace().collect();
    if words.is_empty() {
        return None;
    }
    let asked = Command::new("timeout")
        .current_dir(&dir)
        .arg(budget)
        .args(&words)
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    if asked.is_ok_and(|status| status.success()) {
        return Some(Resolved::new("host", PANEL_DIR, command));
    }
    None
}

impl Resolved {
    fn new(place: &'static str, dir: &str, command: &str) -> Self {
        Self {
            place,
            dir: dir.to_owned(),
            command: command.to_owned(),
        }
    }
}

fn report(spec: &Spec, tried: &[String], container: &str, up: bool) -> String {
    let mut out = String::new();
    out.push_str(&format!(
        "ERROR: no usable '{}' found for the migration path.\n  Tried, in order:\n",
        spec.bin
    ));
    for entry in tried {
        out.push_str(&format!("    - {entry}\n"));
    }
    if up {
        out.push_str("  Most likely fix: rebuild the admin image so it ships the tool\n");
        out.push_str(&format!(
            "    (docker compose --profile core --profile admin up -d --build {container}),\n"
        ));
        out.push_str("    or pull a newer admin image tag.\n");
    } else {
        out.push_str("  The admin container is not running. Start the stack, or install the\n");
        out.push_str("    panel dependencies on this host (cd admin-panel && bun install).\n");
    }
    out
}

fn env_or(name: &str, fallback: &str) -> String {
    std::env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| fallback.to_owned())
}

/// `docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTAINER"`: the name must be a whole
/// line, and a docker that cannot run answers nothing.
fn running(container: &str) -> bool {
    Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|out| {
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .any(|line| line == container)
        })
}

fn answers(args: &[&str]) -> bool {
    Command::new("docker")
        .args(args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

/// `command -v <name>`: the first `PATH` entry holding the name; an empty entry is the cwd, as POSIX
/// reads it. A file that exists but cannot be executed is found, as `command -v` finds it.
fn on_path(name: &str) -> bool {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let path = std::env::var_os("PATH").unwrap_or_default();
    path.to_string_lossy()
        .split(':')
        .map(|dir| match dir {
            "" => cwd.join(name),
            other => Path::new(other).join(name),
        })
        .any(|candidate| candidate.is_file())
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt as _;
    std::fs::metadata(path).is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0)
}

#[cfg(test)]
#[path = "resolve_tests.rs"]
mod tests;
