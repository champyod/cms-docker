//! The two docker-touching blocks of `db use`: the missing-database warning before the switch and the
//! stack restarts after it, with the script's own `docker ps`/`docker exec`/`make`/`./cms` argv, cwd
//! and stream handling.

use std::path::Path;
use std::process::{Command, ExitCode, Stdio};

use super::profile::profile_key;

/// The admin stack's three container names: `^cms-(admin-panel-next|admin-web-server|ranking-web-server)$`.
const ADMIN: [&str; 3] = [
    "cms-admin-panel-next",
    "cms-admin-web-server",
    "cms-ranking-web-server",
];

/// The seven services whose stack reads the database directly.
const CORE: [&str; 7] = [
    "cms-database",
    "cms-log-service",
    "cms-resource-service",
    "cms-evaluation-service",
    "cms-scoring-service",
    "cms-proxy-service",
    "cms-checker-service",
];

/// `.env`'s `DEPLOYMENT_TYPE` as the script's `grep -E '^DEPLOYMENT_TYPE=' | tail -n1 | cut -d '=' -f2
/// | cut -d '#' -f1 | tr -d '[:space:]' | tr -d '"' | tr -d "'"` reads it: the LAST line, the text
/// after its first `=`, up to a `#`, with whitespace and both quotes gone.
pub(super) fn deployment_type(root: &Path) -> String {
    let text = std::fs::read_to_string(root.join(".env")).unwrap_or_default();
    let last = text.lines().filter(|line| line.starts_with("DEPLOYMENT_TYPE=")).last();
    let body = last.and_then(|line| line.split_once('=')).map_or("", |(_, value)| value);
    body.split('#')
        .next()
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '"' && *c != '\'')
        .collect()
}

/// The child's exit code as the script's `set -e` relays it: a signal (no code) becomes 1.
fn exit_of(status: std::process::ExitStatus) -> ExitCode {
    ExitCode::from(
        status
            .code()
            .and_then(|code| u8::try_from(code).ok())
            .unwrap_or(1),
    )
}

/// One `docker ps --format '{{.Names}}'`, its stderr discarded, the container names as lines. A
/// failing `docker` answers nothing, which is what the script's `2>/dev/null` pipe delivers.
fn running_names() -> Vec<String> {
    Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .stderr(Stdio::null())
        .output()
        .map(|out| {
            let text = String::from_utf8_lossy(&out.stdout);
            text.lines().map(str::to_owned).collect()
        })
        .unwrap_or_default()
}

/// The script's five separate `docker ps` probes, in its order: core, admin, contest, worker, infra.
/// A row that stubs `docker` sees five invocations, each reading its own answer.
pub(super) fn stack_presence() -> Stacks {
    let core = running_names().iter().any(|name| CORE.contains(&name.as_str()));
    let admin = running_names().iter().any(|name| ADMIN.contains(&name.as_str()));
    let contest = running_names()
        .iter()
        .any(|name| prefixed(name, "cms-contest-web-server"));
    let worker = running_names()
        .iter()
        .any(|name| prefixed(name, "cms-worker"));
    let infra = running_names().iter().any(|name| name == "cms-monitor");
    Stacks { core, admin, contest, worker, infra }
}

/// `^cms-worker($|-)`: the bare service or a `-<suffix>` instance of it.
fn prefixed(name: &str, service: &str) -> bool {
    name.strip_prefix(service)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
}

pub(super) struct Stacks {
    core: bool,
    admin: bool,
    contest: bool,
    worker: bool,
    infra: bool,
}

impl Stacks {
    fn any(&self) -> bool {
        self.core || self.admin || self.contest || self.worker || self.infra
    }

    /// The `make` targets the true flags select, in the script's order: core, infra, admin, contest,
    /// worker — each with `-e DEPLOYMENT_TYPE_OVERRIDE=img` first when `.env` says `img`.
    fn targets(&self, deploy_type: &str) -> Vec<Vec<&'static str>> {
        let prefix: &[&str] = if deploy_type == "img" {
            &["-e", "DEPLOYMENT_TYPE_OVERRIDE=img"]
        } else {
            &[]
        };
        let ordered = [
            (self.core, "core"),
            (self.infra, "infra"),
            (self.admin, "admin"),
            (self.contest, "contest"),
            (self.worker, "worker"),
        ];
        ordered
            .into_iter()
            .filter(|(present, _)| *present)
            .map(|(_, target)| {
                let mut argv = prefix.to_vec();
                argv.push(target);
                argv
            })
            .collect()
    }
}

/// `restart_running_stacks`: probe five times, print the banner with the five bool words, then
/// `make` each affected stack with inherited stdio. A failed `make` stops the script at once with
/// make's own exit code (the script's `set -e` on its `&&` list).
pub(super) fn restart_running_stacks(root: &Path) -> ExitCode {
    let stacks = stack_presence();
    if !stacks.any() {
        println!("No running CMS stacks detected — skipping restart.");
        return ExitCode::SUCCESS;
    }
    println!(
        "Restarting affected stacks (core={} admin={} contest={} worker={} infra={})...",
        stacks.core, stacks.admin, stacks.contest, stacks.worker, stacks.infra
    );
    let deploy_type = deployment_type(root);
    for argv in stacks.targets(&deploy_type) {
        match make(root, &argv) {
            Ok(status) if status.success() => {}
            Ok(status) => return exit_of(status),
            Err(error) => {
                eprintln!("cms-db: cannot run make: {error}");
                return ExitCode::from(127);
            }
        }
    }
    ExitCode::SUCCESS
}

fn make(root: &Path, argv: &[&str]) -> std::io::Result<std::process::ExitStatus> {
    Command::new("make")
        .args(argv)
        .current_dir(root)
        .status()
}

/// `./cms config sync` in the tree, both streams inherited. `Err(())` when the child exits non-zero
/// or cannot be spawned; the caller prints the script's sentence for its own step.
pub(super) fn configuration_sync(root: &Path) -> Result<(), ()> {
    Command::new("./cms")
        .args(["config", "sync"])
        .current_dir(root)
        .status()
        .is_ok_and(|status| status.success())
        .then_some(())
        .ok_or(())
}

/// The database-exists warning: `[db_<name>]` names a `POSTGRES_DB`, `cms-database` is among the
/// running containers, and the container's `psql` does not answer `1` for that database. The three
/// lines go to stderr; the switch goes on.
pub(super) fn database_warning(name: &str, config: &str) {
    let target_db = profile_key(config, name, "POSTGRES_DB");
    if target_db.is_empty() || !running_names().iter().any(|line| line == "cms-database") {
        return;
    }
    let user = profile_key(config, name, "POSTGRES_USER");
    let user = if user.is_empty() { "cmsuser".to_owned() } else { user };
    if database_answers(&user, &target_db) {
        return;
    }
    eprintln!(
        "WARNING: [db_{name}] points at database '{target_db}', which does not exist on cms-database."
    );
    eprintln!("         Switching would repoint every service at a database that cannot answer.");
    eprintln!("         Create it first, or fix POSTGRES_DB in [db_{name}].");
}

/// `docker exec cms-database psql -U <user> -d postgres -tAc "SELECT 1 ..." 2>/dev/null | grep -q 1`:
/// a failing docker answers nothing, so the warning is printed rather than the switch refused.
fn database_answers(user: &str, database: &str) -> bool {
    let query = format!("SELECT 1 FROM pg_database WHERE datname = '{database}'");
    let args = ["exec", "cms-database", "psql", "-U", user, "-d", "postgres", "-tAc", &query];
    Command::new("docker")
        .args(args)
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|out| String::from_utf8_lossy(&out.stdout).contains('1'))
}
