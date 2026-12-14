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

fn hand_off(args: &[String]) -> ExitCode {
    let Some(script) = script() else {
        eprintln!("cms-db: cannot locate scripts/__db_admin.sh (set CMS_REPO_ROOT)");
        return ExitCode::from(2);
    };
    match Command::new("bash").arg(&script).args(args).status() {
        Ok(status) => ExitCode::from(status.code().and_then(|code| u8::try_from(code).ok()).unwrap_or(1)),
        Err(error) => {
            eprintln!("cms-db: cannot run {}: {error}", script.display());
            ExitCode::from(2)
        }
    }
}

fn script() -> Option<PathBuf> {
    let root = std::env::var("CMS_REPO_ROOT")
        .ok()
        .map(PathBuf::from)
        .or_else(|| option_env!("CARGO_MANIFEST_DIR").map(|at| PathBuf::from(at).join("../../..")))?;
    let script = root.join("scripts/__db_admin.sh");
    script.is_file().then_some(script)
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
