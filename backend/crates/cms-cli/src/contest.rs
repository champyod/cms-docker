//! `./cms contest set-active <id>`: the database move `scripts/__contest_set_active.sh` ran, answered
//! here — the usage and the id refusal, the `.env`/password/container/table preconditions, the
//! existence and registry-shadow checks, and the two-statement `is_active` move with the
//! "already active" shortcut, in the script's order and with the script's bytes.
//!
//! The script interpolates `<id>` into SQL, so the numeric check is the injection boundary and runs
//! before anything touches the database. Every psql call goes through `docker::exec_db`, so the
//! password and the `cms.actor` identity ride the client's environment and only their names reach
//! the command line.

use std::io::Write;
use std::path::Path;
use std::process::{Command, ExitCode, Output, Stdio};

use crate::docker::exec_db;
use crate::dotenv::value;

/// `DB_CONTAINER` in the script: the database service's compose name.
const CONTAINER: &str = "cms-database";
/// `ENV_FILE`: the repository-root file the credentials are read from.
const ENV_FILE: &str = ".env";
/// `DB_ACTOR_SYSTEM_CLI` in `scripts/__lib/common.sh`: one change an operator asked for through `./cms`.
const ACTOR_SYSTEM_CLI: &str = "-c cms.actor=system:cli";
/// The script's own `Usage:` heredoc, verbatim; `verify/control-plane/contest-class/` captures it.
const USAGE: &str = "Usage:\n  __contest_set_active.sh <id>\n\n  Sets contests.is_active: the contest a service the registry does not bind serves. Refuses\n  while a ContestWebServer row names a contest, because that row decides what is served. The\n  change reaches a running service within a few seconds; nothing is restarted.\n";

/// One request: the operator's id (empty when absent) and the tree `.env` is read from.
pub struct Request {
    pub id: String,
    pub root: std::path::PathBuf,
}

/// The credentials the script reads once and every psql call reuses.
struct Database {
    user: String,
    password: String,
    name: String,
}

pub fn run(request: &Request) -> ExitCode {
    let id = request.id.as_str();
    if id.is_empty() {
        if std::io::stderr().write_all(USAGE.as_bytes()).is_err() {
            return ExitCode::from(1);
        }
        return ExitCode::from(1);
    }
    if !positive_integer(id) {
        return die(&format!(
            "invalid contest id '{id}' (expected a positive integer)."
        ));
    }
    let root = request.root.as_path();
    let database = match require_database(root) {
        Ok(database) => database,
        Err(answer) => return answer,
    };
    if let Err(answer) = require_existing_contest(&database, id) {
        return answer;
    }
    if let Err(answer) = require_unshadowed_default(&database) {
        return answer;
    }
    set_active_contest(&database, id)
}

/// `^[0-9]+$`: everything after this point interpolates the id into SQL.
fn positive_integer(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|character| character.is_ascii_digit())
}

/// `log_die "<message>" 1`: `[FAIL] <message>` on stderr, exit 1.
fn die(message: &str) -> ExitCode {
    eprintln!("[FAIL] {message}");
    ExitCode::from(1)
}

/// `log_info "<message>"`: `[INFO] <message>` on stdout.
fn info(message: &str) {
    println!("[INFO] {message}");
}

/// Run one SQL statement in the running database and return its `-tA` output. `None` when the
/// helper could not start or psql exited non-zero — the script's `set -e` aborted on that status.
fn db_exec(database: &Database, sql: &str) -> Option<String> {
    let args = [
        "-i",
        CONTAINER,
        "psql",
        "-U",
        database.user.as_str(),
        "-d",
        database.name.as_str(),
        "-tA",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        sql,
    ];
    let out = exec_db(
        &database.password,
        &[("PGOPTIONS", ACTOR_SYSTEM_CLI)],
        &args,
        None,
    )
    .ok()?;
    if !out.status.success() {
        let _ = std::io::stderr().write_all(&out.stderr);
        return None;
    }
    // Command substitution in bash strips trailing newlines; psql's `-tA` answer is one value
    // per line and the script compares the whole string, so the same strip happens here.
    let mut answer = String::from_utf8_lossy(&out.stdout).into_owned();
    while answer.ends_with('\n') {
        answer.pop();
    }
    Some(answer)
}

/// The script's `$(db_exec ...)` under `set -e`: a failing psql aborts with its own status, and a
/// command substitution's exit status answers that. An unreadable psql is a failure the shell's
/// `docker_exec_db` would also report non-zero for.
fn db_exec_or_die(database: &Database, sql: &str) -> Result<String, ExitCode> {
    db_exec(database, sql).ok_or(ExitCode::from(1))
}

/// The first `KEY=` line of `.env`, as `read_env_value` reads it.
fn env_value(root: &Path, key: &str) -> Option<String> {
    let text = std::fs::read_to_string(root.join(ENV_FILE)).ok()?;
    value(&text, key)
}

/// `require_database`: `.env`, the credentials, a running container and the contests table.
fn require_database(root: &Path) -> Result<Database, ExitCode> {
    if !root.join(ENV_FILE).is_file() {
        return Err(die(&format!(
            "{ENV_FILE} not found — run './cms config sync' first."
        )));
    }
    let default_or = |key: &str, fallback: &str| {
        env_value(root, key)
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| fallback.to_owned())
    };
    let user = default_or("POSTGRES_USER", "cmsuser");
    let password = env_value(root, "POSTGRES_PASSWORD").unwrap_or_default();
    let name = default_or("POSTGRES_DB", "cmsdb");
    if password.is_empty() {
        return Err(die(&format!(
            "POSTGRES_PASSWORD is empty or missing in {ENV_FILE}"
        )));
    }
    if !container_running() {
        return Err(die(&format!(
            "database container '{CONTAINER}' is not running — start it with 'make core' first."
        )));
    }
    let database = Database {
        user,
        password,
        name,
    };
    let has_table = db_exec_or_die(&database, "SELECT to_regclass('public.contests') IS NOT NULL;")?;
    if has_table != "t" {
        return Err(die(&format!(
            "the '{}' database has no contests table yet — initialise it and import a contest first.",
            database.name
        )));
    }
    Ok(database)
}

/// `docker ps --format '{{.Names}}' 2>/dev/null | grep -qx cms-database`: the name must be a whole
/// line, and a docker that cannot run answers nothing.
fn container_running() -> bool {
    Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|out| {
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .any(|line| line == CONTAINER)
        })
}

/// `require_existing_contest`: writing an id no row carries would flag nothing active.
fn require_existing_contest(database: &Database, id: &str) -> Result<(), ExitCode> {
    let sql = format!("SELECT count(*) FROM contests WHERE id = {id};");
    let exists = db_exec_or_die(database, &sql)?;
    if exists != "1" {
        return Err(die(&format!(
            "no contest with id {id} in '{}' — nothing to activate.",
            database.name
        )));
    }
    Ok(())
}

/// `require_unshadowed_default`: an enabled ContestWebServer row that names a contest outranks the
/// flag, so writing it would report a change nothing serves. A deployment with no registry table
/// has no row to name.
fn require_unshadowed_default(database: &Database) -> Result<(), ExitCode> {
    let present = db_exec_or_die(database, "SELECT to_regclass('public.services') IS NOT NULL;")?;
    if present != "t" {
        return Ok(());
    }
    let sql = "SELECT string_agg(name || ' -> contest ' || contest_id, ', ' ORDER BY shard, id)\n    FROM services WHERE role = 'ContestWebServer' AND enabled AND contest_id IS NOT NULL;";
    let bound = db_exec_or_die(database, sql)?;
    if !bound.is_empty() {
        return Err(die(&format!(
            "these registry rows decide what is served, so contests.is_active would change nothing: {bound}. Edit them in the panel's service registry (Infrastructure, Services) or clear their binding."
        )));
    }
    Ok(())
}

/// `set_active_contest`: clear the other rows, then flag `<id>`, in one psql call so both run in one
/// implicit transaction and exactly one row stays active. WHY not `SET is_active = (id = <id>)`: the
/// partial unique index is checked as each updated row reaches the index, so clearing first makes
/// the order irrelevant.
fn set_active_contest(database: &Database, id: &str) -> ExitCode {
    let before = match db_exec_or_die(database, "SELECT id FROM contests WHERE is_active ORDER BY id LIMIT 1;") {
        Ok(before) => before,
        Err(answer) => return answer,
    };
    if before == id {
        info(&format!(
            "contest {id} is already active in the database — no change needed"
        ));
        return ExitCode::SUCCESS;
    }
    let sql = format!(
        "UPDATE contests SET is_active = false WHERE is_active AND id <> {id};\n    UPDATE contests SET is_active = true WHERE id = {id};"
    );
    if let Err(answer) = update(database, &sql) {
        return answer;
    }
    info(&format!(
        "active contest set to {id} in '{}' (contests.is_active); a service the registry does not bind picks it up within a few seconds",
        database.name
    ));
    ExitCode::SUCCESS
}

/// `db_exec "<sql>" >/dev/null`: the UPDATE's stdout is discarded, its exit status is the answer.
fn update(database: &Database, sql: &str) -> Result<(), ExitCode> {
    let args = [
        "-i",
        CONTAINER,
        "psql",
        "-U",
        database.user.as_str(),
        "-d",
        database.name.as_str(),
        "-tA",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        sql,
    ];
    let out: Output = exec_db(
        &database.password,
        &[("PGOPTIONS", ACTOR_SYSTEM_CLI)],
        &args,
        None,
    )
    .map_err(|_| ExitCode::from(1))?;
    if !out.status.success() {
        let _ = std::io::stderr().write_all(&out.stderr);
        return Err(ExitCode::from(1));
    }
    Ok(())
}

#[cfg(test)]
#[path = "contest_tests.rs"]
mod tests;
