//! `./cms db …`: the `--dry-run` plans are answered here, in Rust. Every other shape — the single-user-mode
//! statements themselves, and every refusal the script owns — hands off to `scripts/__db_admin.sh`, which
//! stays the one authority for a mutating path until it is ported.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, ExitCode};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let verb = args.first().map(String::as_str).unwrap_or("");
    let rest: Vec<&str> = args.iter().skip(1).map(String::as_str).collect();
    let dry_run = rest.iter().any(|arg| *arg == "--dry-run");
    let names: Vec<&str> = rest.iter().copied().filter(|arg| *arg != "--dry-run").collect();

    if dry_run {
        if let Some(lines) = plan(verb, &names) {
            return print(&lines);
        }
    }
    if verb == "use" {
        if let Some(name) = args.get(1).filter(|name| !name.is_empty()) {
            if let Some(message) = switch_refusal(name) {
                return announce(&message);
            }
        }
    }
    if verb == "init" {
        return init();
    }
    hand_off(&args)
}

/// The five lines `db create <name> --dry-run` prints, and the six `db rename <old> <new> --dry-run` prints.
fn plan(verb: &str, names: &[&str]) -> Option<String> {
    let container = env_or("CMS_DB_CONTAINER", "cms-database");
    let owner = env_or("POSTGRES_USER", "cmsuser");
    let head = format!(
        "# Runs in single-user mode: {container} is stopped, this statement is applied\n\
         # by a one-off container on the same volume, then {container} is started again.\n"
    );
    match (verb, names) {
        ("create", [name]) if identifier(name) => Some(format!(
            "{head}SELECT 1 FROM pg_database WHERE datname = '{name}';   # skip when it returns 1\n\
             CREATE DATABASE \"{name}\" OWNER \"{owner}\";\n\
             [INFO] Dry run — no database was created. OWNER is POSTGRES_USER ('{owner}' unless .env says otherwise).\n"
        )),
        ("rename", [old, new]) if identifier(old) && identifier(new) => Some(format!(
            "{head}# No sessions exist there, so nothing is terminated and no connection state\n\
             # has to be undone. renaming does NOT update .env or config.toml.\n\
             ALTER DATABASE \"{old}\" RENAME TO \"{new}\";\n\
             [INFO] Dry run — no database was renamed.\n"
        )),
        _ => None,
    }
}

/// `^[a-z_][a-z0-9_]{0,50}$` and not one of the names that are not databases: the script interpolates every
/// value into SQL and into a database URI, so this allowlist is the injection boundary.
fn identifier(name: &str) -> bool {
    const RESERVED: [&str; 4] = ["template0", "template1", "postgres", "all"];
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
    characters.all(|character| character.is_ascii_lowercase() || character.is_ascii_digit() || character == '_')
        && !RESERVED.contains(&name)
}

fn print(text: &str) -> ExitCode {
    let mut out = std::io::stdout();
    match out.write_all(text.as_bytes()).and_then(|()| out.flush()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(_) => ExitCode::from(1),
    }
}

/// `db init` answers its two pre-database refusals here; anything past them is the script's work.
fn init() -> ExitCode {
    let text = match std::fs::read_to_string(".env") {
        Ok(text) => text,
        Err(_) => {
            eprintln!("[FAIL] Error: .env not found — run 'make env' or './cms config sync' first.");
            return ExitCode::from(1);
        }
    };
    let password = cms_cli::dotenv::value(&text, "POSTGRES_PASSWORD").unwrap_or_default();
    if password.is_empty() {
        eprintln!("[FAIL] POSTGRES_PASSWORD is empty or missing in .env");
        return ExitCode::from(1);
    }
    hand_off(&["init".to_owned()])
}

fn hand_off(args: &[String]) -> ExitCode {
    let verb = args.first().map(String::as_str).unwrap_or("");
    if verb == "sync" {
        return run_at_root("make", &["prisma-sync"]);
    }
    let name = match verb {
        "use" => "__db_use.sh",
        "init" => "__cms-db-init.sh",
        "migrate" => "__db_migrate.sh",
        _ => "__db_admin.sh",
    };
    let Some(script) = repo_root().map(|root| root.join("scripts").join(name)) else {
        eprintln!("cms-db: cannot locate scripts/{name} (set CMS_REPO_ROOT)");
        return ExitCode::from(2);
    };
    // `db use` takes a bare name; `db init` none; the other verbs take the verb and their arguments.
    let passed: Vec<&String> = match verb {
        "use" => args.get(1).into_iter().collect(),
        "init" => Vec::new(),
        "migrate" => args.iter().skip(1).collect(),
        _ => args.iter().collect(),
    };
    match Command::new("bash").arg(&script).args(passed).status() {
        Ok(status) => ExitCode::from(status.code().and_then(|code| u8::try_from(code).ok()).unwrap_or(1)),
        Err(error) => {
            eprintln!("cms-db: cannot run {}: {error}", script.display());
            ExitCode::from(2)
        }
    }
}

fn run_at_root(program: &str, args: &[&str]) -> ExitCode {
    let Some(root) = repo_root() else {
        eprintln!("cms-db: cannot locate the repo root (set CMS_REPO_ROOT)");
        return ExitCode::from(2);
    };
    match Command::new(program).args(args).current_dir(root).status() {
        Ok(status) => ExitCode::from(status.code().and_then(|code| u8::try_from(code).ok()).unwrap_or(1)),
        Err(error) => {
            eprintln!("cms-db: cannot run {program}: {error}");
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
    let mut message = format!("Error: no [db_{name}] section in config.toml.\nAvailable profiles:\n");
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
        assert!(!identifier("postgres"));
        assert!(!identifier(&format!("d{}", "x".repeat(51))));
    }

    #[test]
    fn only_a_well_shaped_dry_run_is_answered_here() {
        assert!(plan("create", &["demo"]).is_some());
        assert!(plan("rename", &["one", "two"]).is_some());
        assert!(plan("create", &[]).is_none());
        assert!(plan("rename", &["one"]).is_none());
        assert!(plan("create", &["Demo"]).is_none());
    }
}
