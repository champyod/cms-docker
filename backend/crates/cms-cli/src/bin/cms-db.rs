//! `./cms db …`: the answers that do not reach the cluster are made here, in Rust — the `--dry-run`
//! plans, the identifier and same-name refusals, and the usage a wrong arity prints. `db init`,
//! `db sync` and `db migrate` run their whole flow here (`cms_cli::db::init`, `cms_cli::db::sync`,
//! `cms_cli::db::migrate`); the remaining verb shapes hand off to their script, which stays the one
//! authority for a mutating path until it is ported.

use std::io::{IsTerminal, Write};
use std::path::PathBuf;
use std::process::{Command, ExitCode};

/// `scripts/__db_admin.sh`'s usage text, verbatim. The reference was the shell's own heredoc when this
/// moved; `verify/control-plane/answers/db-create-arity/` is that capture.
const ADMIN_USAGE: &str = include_str!("../../db-admin-usage.txt");
const IDENT_PATTERN: &str = "^[a-z_][a-z0-9_]{0,50}$";
const RESERVED: [&str; 4] = ["template0", "template1", "postgres", "all"];

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let verb = args.first().map(String::as_str).unwrap_or("");
    let rest: Vec<&str> = args.iter().skip(1).map(String::as_str).collect();
    let dry_run = rest.iter().any(|arg| *arg == "--dry-run");
    let help = rest.iter().any(|arg| *arg == "-h" || *arg == "--help");
    let names: Vec<&str> = rest
        .iter()
        .copied()
        .filter(|arg| *arg != "--dry-run")
        .collect();

    if let Some(answer) = admin(verb, &names, dry_run, help) {
        return answer;
    }
    if verb == "use" {
        if let Some(name) = args.get(1).filter(|name| !name.is_empty()) {
            if let Some(message) = switch_refusal(name) {
                return announce(&message);
            }
        }
    }
    if verb == "init" {
        return cms_cli::db::init::run();
    }
    if verb == "sync" {
        return cms_cli::db::sync::run();
    }
    if verb == "migrate" {
        match migrate(&rest) {
            None => {}
            Some(Gate::Refused(answer)) => return answer,
            Some(Gate::Guarded) => return guarded_migrate(),
        }
    }
    hand_off(&args)
}

/// The guarded run: `make cms-init`, then `make prisma-sync`, then the Rust verify half. A failed
/// make step stops here and its `[FAIL]` sentence is the one the script printed.
fn guarded_migrate() -> ExitCode {
    let steps = cms_cli::db::migrate::run_steps();
    if steps != ExitCode::SUCCESS {
        return steps;
    }
    cms_cli::db::migrate::run_verify().unwrap_or_else(|| ExitCode::from(1))
}

/// `create` and `rename` answer everything that stops before the cluster: usage, the identifier and
/// same-name refusals, and the `--dry-run` plan. `None` leaves the statement to the script.
fn admin(verb: &str, names: &[&str], dry_run: bool, help: bool) -> Option<ExitCode> {
    if !matches!(verb, "create" | "rename") {
        return None;
    }
    if help {
        return Some(print(ADMIN_USAGE));
    }
    match (verb, names) {
        ("create", [name]) => {
            if let Some(message) = ident_refusal(name, "database name") {
                return Some(die(&message));
            }
            dry_run.then(|| print(&create_plan(name)))
        }
        ("rename", [old, new]) => {
            if let Some(message) = ident_refusal(old, "source database name") {
                return Some(die(&message));
            }
            if let Some(message) = ident_refusal(new, "target database name") {
                return Some(die(&message));
            }
            if old == new {
                return Some(die(&format!(
                    "source and target name are both '{old}' — nothing to rename."
                )));
            }
            dry_run.then(|| print(&rename_plan(old, new)))
        }
        _ => Some(usage_refusal()),
    }
}

fn create_plan(name: &str) -> String {
    let owner = env_or("POSTGRES_USER", "cmsuser");
    format!(
        "{header}SELECT 1 FROM pg_database WHERE datname = '{name}';   # skip when it returns 1\n\
         CREATE DATABASE \"{name}\" OWNER \"{owner}\";\n\
         [INFO] Dry run — no database was created. OWNER is POSTGRES_USER ('{owner}' unless .env says otherwise).\n",
        header = single_user_header()
    )
}

fn rename_plan(old: &str, new: &str) -> String {
    format!(
        "{header}# No sessions exist there, so nothing is terminated and no connection state\n\
         # has to be undone. renaming does NOT update .env or config.toml.\n\
         ALTER DATABASE \"{old}\" RENAME TO \"{new}\";\n\
         [INFO] Dry run — no database was renamed.\n",
        header = single_user_header()
    )
}

fn single_user_header() -> String {
    let container = env_or("CMS_DB_CONTAINER", "cms-database");
    format!(
        "# Runs in single-user mode: {container} is stopped, this statement is applied\n\
         # by a one-off container on the same volume, then {container} is started again.\n"
    )
}

fn ident_refusal(name: &str, label: &str) -> Option<String> {
    if !identifier(name) {
        return Some(format!(
            "invalid {label} '{name}' — database identifiers must match {IDENT_PATTERN} \
             (lower-case letters, digits, '_'; cannot start with a digit; max 51 chars)."
        ));
    }
    RESERVED.contains(&name).then(|| {
        format!(
            "'{name}' is not a database — 'template0', 'template1', 'postgres' and 'all' are not valid targets for {label}."
        )
    })
}

/// `^[a-z_][a-z0-9_]{0,50}$`: the script interpolates every value into SQL and into a database URI, so
/// this allowlist is the injection boundary.
fn identifier(name: &str) -> bool {
    let mut characters = name.chars();
    let Some(first) = characters.next() else {
        return false;
    };
    if !(first.is_ascii_lowercase() || first == '_') {
        return false;
    }
    if name.chars().count() > 51 {
        return false;
    }
    characters.all(|character| {
        character.is_ascii_lowercase() || character.is_ascii_digit() || character == '_'
    })
}

fn die(message: &str) -> ExitCode {
    eprintln!("[FAIL] {message}");
    ExitCode::from(1)
}

fn usage_refusal() -> ExitCode {
    eprint!("{ADMIN_USAGE}");
    ExitCode::from(1)
}

fn print(text: &str) -> ExitCode {
    let mut out = std::io::stdout();
    match out.write_all(text.as_bytes()).and_then(|()| out.flush()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::from(1),
    }
}

/// `db migrate --dry-run`'s five lines, verbatim; `verify/control-plane/db-class/db-migrate-dry/` is the
/// capture this text was taken from.
const MIGRATE_PLAN: &str = include_str!("../../migrate-dry.txt");

/// `db migrate --help`'s usage text, verbatim; `verify/control-plane/db-class/db-migrate-help/` is the capture.
const MIGRATE_USAGE: &str = include_str!("../../migrate-usage.txt");

/// The migrate gate: the flags this binary answers, then the preconditions read from `.env` and the
/// cluster. `None` returns the run to the caller.
enum Gate {
    Refused(ExitCode),
    Guarded,
}

/// `db migrate`'s gate, in the order the answered things were asked: the flags this binary owns
/// (`--dry-run`, `--help`, an unknown argument), then the preconditions. `None` when the guard cannot
/// read an answer it has to trust, so the run continues instead of refusing a healthy database.
fn migrate(rest: &[&str]) -> Option<Gate> {
    if rest == ["--dry-run"] {
        return Some(Gate::Refused(print(MIGRATE_PLAN)));
    }
    if rest == ["--help"] || rest == ["-h"] {
        return Some(Gate::Refused(print(MIGRATE_USAGE)));
    }
    if let Some(answer) = flag_refusal(rest) {
        return Some(Gate::Refused(answer));
    }
    if !std::path::Path::new(".env").is_file() {
        eprintln!(
            "[FAIL] no .env — this step reads the active database from it. Run: ./cms config sync"
        );
        return Some(Gate::Refused(ExitCode::from(1)));
    }
    if let Some(message) = containers_refusal() {
        return Some(Gate::Refused(die(&message)));
    }
    let profile = active_profile_of()?;
    if let Some(message) = profile_refusal(&profile) {
        return Some(Gate::Refused(die(&message)));
    }
    println!("[INFO] active database profile: db_{profile}");
    let target = database_check()?;
    if !target.exists {
        eprintln!("Create it and point a profile at it before migrating:");
        eprintln!("    ./cms db create {}", target.name);
        eprintln!("    ./cms db use <profile>");
        return Some(Gate::Refused(die(&format!(
            "database \"{}\" does not exist — nothing to migrate.",
            target.name
        ))));
    }
    println!(
        "[INFO] target database: {} (user {}, port {})",
        target.name, target.user, target.port
    );
    if let Some(answer) = confirm_migrate(&target.name) {
        return Some(answer);
    }
    Some(Gate::Guarded)
}

/// The script's own flag refusals: an unknown single argument, or any other argument list.
fn flag_refusal(rest: &[&str]) -> Option<ExitCode> {
    if let [argument] = rest {
        eprintln!("Error: unknown argument '{argument}'.");
        eprint!("{MIGRATE_USAGE}");
        return Some(ExitCode::from(1));
    }
    if !rest.is_empty() {
        eprintln!("Error: unknown argument '{}'.", rest.join(" "));
        eprint!("{MIGRATE_USAGE}");
        return Some(ExitCode::from(1));
    }
    None
}

/// The deliberate-moment gate: an explicit `CONFIRM_DB_MIGRATE=yes`, or the literal word typed at a terminal.
fn confirm_migrate(name: &str) -> Option<Gate> {
    let container = env_or("CMS_DB_CONTAINER", "cms-database");
    let detail = format!("apply the migration history to \"{name}\" in {container}");
    if std::env::var("CONFIRM_DB_MIGRATE").unwrap_or_else(|_| "no".to_owned()) == "yes" {
        println!("[INFO] CONFIRM_DB_MIGRATE=yes — proceeding with: {detail}");
        return None;
    }
    if !std::io::stdin().is_terminal() {
        eprintln!(
            "REFUSED: 'migrate' changes the database schema and there is no terminal to confirm on."
        );
        eprintln!();
        eprintln!("To authorise it deliberately, re-run with:");
        eprintln!("    CONFIRM_DB_MIGRATE=yes ./cms db migrate");
        return Some(Gate::Refused(ExitCode::from(1)));
    }
    print!("Type \"yes\" to run: {detail} : ");
    let _ = std::io::stdout().flush();
    let mut answer = String::new();
    let _ = std::io::stdin().read_line(&mut answer);
    if answer.trim_end() == "yes" {
        println!("[INFO] Confirmed — proceeding.");
        return None;
    }
    eprintln!("Aborted. The database was not modified.");
    eprintln!("To authorise non-interactively: CONFIRM_DB_MIGRATE=yes ./cms db migrate");
    Some(Gate::Refused(ExitCode::from(1)))
}

fn active_profile_of() -> Option<String> {
    let text = std::fs::read_to_string("config.toml").ok()?;
    Some(active_profile(&text).unwrap_or_else(|| "default".to_owned()))
}

/// The probe runs inside the container, as the script's does, through the same `docker_exec_db` handover:
/// a `PGPASSWORD=<value>` argument would put the secret on this process's command line. `None` leaves an
/// unreadable answer to the relay.
fn database_check() -> Option<Target> {
    let text = std::fs::read_to_string(".env").unwrap_or_default();
    let user = cms_cli::dotenv::value_or(&text, "POSTGRES_USER", "cmsuser");
    let name = cms_cli::dotenv::value_or(&text, "POSTGRES_DB", "cmsdb");
    let port = cms_cli::dotenv::value_or(&text, "POSTGRES_PORT", "5432");
    let pass = cms_cli::dotenv::value(&text, "POSTGRES_PASSWORD").unwrap_or_default();
    let container = env_or("CMS_DB_CONTAINER", "cms-database");
    let query = format!("SELECT 1 FROM pg_database WHERE datname = '{name}'");
    let exec = [
        "-i",
        container.as_str(),
        "psql",
        "-U",
        user.as_str(),
        "-d",
        "postgres",
        "-tAc",
        query.as_str(),
    ];
    let out = cms_cli::docker::exec_db(&pass, &[], &exec, None).ok()?;
    let answer: String = String::from_utf8_lossy(&out.stdout)
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect();
    Some(Target {
        exists: answer == "1",
        name,
        user,
        port,
    })
}

struct Target {
    exists: bool,
    name: String,
    user: String,
    port: String,
}

/// The two containers every step needs: the database and the log service the base schema runs in.
fn containers_refusal() -> Option<String> {
    let database = env_or("CMS_DB_CONTAINER", "cms-database");
    let logs = env_or("CMS_LOG_CONTAINER", "cms-log-service");
    if Command::new("docker").arg("--version").output().is_err() {
        return Some(format!(
            "docker CLI not found — run this on the host that runs the {database} container."
        ));
    }
    let mut missing: Vec<&str> = Vec::new();
    for name in [&database, &logs] {
        let exists = Command::new("docker")
            .args(["inspect", name])
            .output()
            .is_ok_and(|out| out.status.success());
        if !exists {
            missing.push(name);
            continue;
        }
        let running = Command::new("docker")
            .args(["inspect", "-f", "{{.State.Running}}", name])
            .output()
            .ok()
            .filter(|out| out.status.success())
            .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned())
            .unwrap_or_else(|| "false".to_owned());
        if running != "true" {
            missing.push(name);
        }
    }
    (!missing.is_empty()).then(|| {
        format!(
            "not running: {} — bring the core stack up first: make core",
            missing.join(" ")
        )
    })
}

/// The profile `config.toml` declares active must carry `POSTGRES_DB`, or `.env` is describing some other
/// database.
fn profile_refusal(profile: &str) -> Option<String> {
    let text = std::fs::read_to_string("config.toml").ok()?;
    let section = format!("[db_{profile}]");
    if !text.lines().any(|line| line.starts_with(&section)) {
        return Some(format!(
            "[core] ACTIVE_DATABASE is \"{profile}\" but config.toml has no {section} section, so .env cannot describe it. Fix [core], or run: ./cms db use <profile>"
        ));
    }
    if !section_has_postgres_db(&text, &section) {
        return Some(format!(
            "{section} has no POSTGRES_DB, so .env cannot name a database to migrate. Add it (see config.toml.example), then run: ./cms config sync"
        ));
    }
    None
}

fn active_profile(text: &str) -> Option<String> {
    let mut in_core = false;
    for line in text.lines() {
        if line.starts_with('[') {
            in_core = line == "[core]";
            continue;
        }
        if !in_core || !line.starts_with("ACTIVE_DATABASE") {
            continue;
        }
        let rest = line["ACTIVE_DATABASE".len()..].trim_start();
        if !rest.starts_with('=') {
            continue;
        }
        let value = rest[1..].trim_start();
        let after_open = value.find('"').map(|start| &value[start + 1..])?;
        return after_open.find('"').map(|end| after_open[..end].to_owned());
    }
    None
}

fn section_has_postgres_db(text: &str, want: &str) -> bool {
    let mut in_section = false;
    for line in text.lines() {
        if line.starts_with('[') {
            in_section = line == want;
            continue;
        }
        if in_section
            && line.starts_with("POSTGRES_DB")
            && line["POSTGRES_DB".len()..].trim_start().starts_with('=')
        {
            return true;
        }
    }
    false
}

/// The remaining verb shapes hand off to their script: `db use` to `__db_use.sh` with the bare name,
/// everything else to `__db_admin.sh` with the whole argument list. `db migrate` no longer comes here.
fn hand_off(args: &[String]) -> ExitCode {
    let verb = args.first().map(String::as_str).unwrap_or("");
    let name = if verb == "use" {
        "__db_use.sh"
    } else {
        "__db_admin.sh"
    };
    let Some(script) = repo_root().map(|root| root.join("scripts").join(name)) else {
        eprintln!("cms-db: cannot locate scripts/{name} (set CMS_REPO_ROOT)");
        return ExitCode::from(2);
    };
    // `db use` takes a bare name; the other verbs take the verb and their arguments.
    let passed: Vec<&String> = if verb == "use" {
        args.get(1).into_iter().collect()
    } else {
        args.iter().collect()
    };
    let mut command = Command::new("bash");
    command.arg(&script).args(passed);
    match command.status() {
        Ok(status) => ExitCode::from(
            status
                .code()
                .and_then(|code| u8::try_from(code).ok())
                .unwrap_or(1),
        ),
        Err(error) => {
            eprintln!("cms-db: cannot run {}: {error}", script.display());
            ExitCode::from(2)
        }
    }
}

fn repo_root() -> Option<PathBuf> {
    std::env::var("CMS_REPO_ROOT")
        .ok()
        .map(PathBuf::from)
        .or_else(|| option_env!("CARGO_MANIFEST_DIR").map(|at| PathBuf::from(at).join("../../..")))
}

/// `db use`: the two refusals the script makes when it reads `config.toml` — a name the profile pattern
/// rejects, and a name no `[db_…]` section carries. A name that does carry one is the switch this relay has
/// not ported, so it hands off.
fn switch_refusal(name: &str) -> Option<String> {
    if !name
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || character == '_' || character == '-')
    {
        return Some(format!(
            "Error: invalid profile name '{name}' (allowed: letters, digits, '_', '-').\n"
        ));
    }
    let config = repo_root()?.join("config.toml");
    let text = std::fs::read_to_string(config).ok()?;
    let profiles = profiles(&text);
    if profiles.iter().any(|profile| profile == name) {
        return None;
    }
    let mut message =
        format!("Error: no [db_{name}] section in config.toml.\nAvailable profiles:\n");
    for profile in &profiles {
        message.push_str(profile);
        message.push('\n');
    }
    Some(message)
}

fn profiles(config: &str) -> Vec<String> {
    config
        .lines()
        .filter_map(|line| {
            let heading = line.trim().strip_prefix("[db_")?.strip_suffix(']')?;
            Some(heading.to_owned())
        })
        .collect()
}

fn announce(message: &str) -> ExitCode {
    eprintln!("{}", message.trim_end_matches('\n'));
    ExitCode::from(1)
}

fn env_or(name: &str, fallback: &str) -> String {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| fallback.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_identifier_is_lower_case_and_short() {
        assert!(identifier("cmsdb_evaluate"));
        assert!(!identifier("Demo"));
        assert!(!identifier("1demo"));
        assert!(!identifier("demo-db"));
        assert!(!identifier(&format!("d{}", "x".repeat(51))));
    }

    #[test]
    fn a_name_the_pattern_rejects_carries_the_scripts_wording() {
        assert_eq!(
            ident_refusal("Demo", "database name").as_deref(),
            Some(
                "invalid database name 'Demo' — database identifiers must match \
                 ^[a-z_][a-z0-9_]{0,50}$ (lower-case letters, digits, '_'; cannot start with a digit; \
                 max 51 chars)."
            )
        );
        assert_eq!(ident_refusal("cmsdb_evaluate", "database name"), None);
    }

    #[test]
    fn a_reserved_name_is_refused_for_the_label_it_was_asked_about() {
        assert_eq!(
            ident_refusal("postgres", "target database name").as_deref(),
            Some(
                "'postgres' is not a database — 'template0', 'template1', 'postgres' and 'all' are not \
                 valid targets for target database name."
            )
        );
    }
}
