//! `./cms db use <name>`: the profile switch `scripts/__db_use.sh` ran, answered here — the usage and
//! the name refusals, the old-layout migration through `./cms config sync`, the missing-database
//! warning, the `[core] ACTIVE_DATABASE` rewrite with its four outcomes, the second `config sync`
//! and the stack restarts, in the script's order and with the script's bytes.
//!
//! Split by what each part touches: this file is the flow, `profile` reads and rewrites
//! `config.toml`, `stacks` is the database-exists warning and the restart block.

use std::path::{Path, PathBuf};
use std::process::ExitCode;

mod profile;
mod stacks;

use profile::{ACTIVE_DATABASE, core_value, profile_names, rewrite_active, write_config};
use stacks::{configuration_sync, database_warning, restart_running_stacks};

/// The script's own `Usage:` heredoc, verbatim; `verify/control-plane/answers/db-use-none/` is that
/// capture.
const USAGE: &str = "Usage:\n  __db_use.sh <name>\n\n  Switches the active database profile: rewrites [core] ACTIVE_DATABASE, runs\n  ./cms config sync, and restarts any running stacks that read the database.\n";

/// One switch: the profile name and the tree it switches. `root` is the tree the relative spawns
/// (`./cms config sync`, `make`) run in, as the script's `cd "$REPO_ROOT"` did.
pub struct Request {
    pub name: String,
    pub root: PathBuf,
}

pub fn run(request: &Request) -> ExitCode {
    if request.name.is_empty() {
        eprint!("{USAGE}");
        return ExitCode::from(1);
    }
    if !valid_name(&request.name) {
        eprintln!(
            "Error: invalid profile name '{}' (allowed: letters, digits, '_', '-').",
            request.name
        );
        return ExitCode::from(1);
    }
    let root = request.root.as_path();
    if let Err(answer) = require_profile(root, &request.name) {
        return answer;
    }
    let config = read_config(root);
    database_warning(&request.name, &config);
    if let Err(answer) = switch_active(root, &request.name) {
        return answer;
    }
    if configuration_sync(root).is_err() {
        eprintln!(
            "Error: {ACTIVE_DATABASE} is now \"{}\" in config.toml, but './cms config sync' failed — .env may still describe the previous profile. Fix the error above, then run './cms config sync'.",
            request.name
        );
        return ExitCode::from(1);
    }
    restart_running_stacks(root)
}

fn read_config(root: &Path) -> String {
    std::fs::read_to_string(root.join("config.toml")).unwrap_or_default()
}

/// `^[A-Za-z0-9_-]+$`: the name is interpolated into the `[db_<name>]` heading grep and the config
/// rewrite, so this allowlist is the injection boundary.
fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// The `[db_<name>]` section must exist. An old-layout file (no `[db_*]` section at all) is migrated
/// first: the sync turns the `[core] POSTGRES_*` keys into `[db_default]`, and switching before that
/// would name a section the sync would not resolve.
fn require_profile(root: &Path, name: &str) -> Result<(), ExitCode> {
    let config = read_config(root);
    if has_section(&config, name) {
        return Ok(());
    }
    if config.lines().any(|line| line.starts_with("[db_")) {
        return Err(missing(&config, name, "Error: no [db_{name}] section in config.toml."));
    }
    eprintln!(
        "config.toml uses the old layout (no [db_*] sections yet) — migrating POSTGRES_* into [db_default] first."
    );
    eprintln!("Running './cms config sync' as the migration step...");
    if configuration_sync(root).is_err() {
        eprintln!(
            "Error: migration failed — ACTIVE_DATABASE was NOT switched and .env was not rewritten. Fix the error above, then retry (or run './cms config sync' on its own)."
        );
        return Err(ExitCode::from(1));
    }
    let migrated = read_config(root);
    if has_section(&migrated, name) {
        return Ok(());
    }
    Err(missing(
        &migrated,
        name,
        "Error: migration finished but config.toml still has no [db_{name}] section.",
    ))
}

fn missing(config: &str, name: &str, sentence: &str) -> ExitCode {
    eprintln!("{}", sentence.replace("{name}", name));
    eprintln!("Available profiles:");
    for profile in profile_names(config) {
        eprintln!("{profile}");
    }
    ExitCode::from(1)
}

/// `grep -q "^\[db_<name>\]"`: the heading must carry its closing bracket right after the name.
fn has_section(config: &str, name: &str) -> bool {
    let heading = format!("[db_{name}]");
    config.lines().any(|line| line.starts_with(&heading))
}

/// `switch_active_profile`: rewrite `ACTIVE_DATABASE` inside `[core]` through a same-directory temp
/// file and a rename, then report which of the four things actually happened.
fn switch_active(root: &Path, name: &str) -> Result<(), ExitCode> {
    let path = root.join("config.toml");
    let before = core_value(&read_config(root));
    let (rewritten, _) = rewrite_active(&read_config(root), name);
    if write_config(&path, &rewritten).is_err() {
        return Err(ExitCode::from(1));
    }
    let after = core_value(&read_config(root));
    report_switch(name, &before, &after)
}

fn report_switch(name: &str, before: &str, after: &str) -> Result<(), ExitCode> {
    if before == name {
        println!("{ACTIVE_DATABASE} is already \"{name}\" in config.toml — no change needed.");
        return Ok(());
    }
    if after == name {
        println!("{ACTIVE_DATABASE} set to \"{name}\" in config.toml");
        return Ok(());
    }
    if after.is_empty() {
        eprintln!(
            "Error: no {ACTIVE_DATABASE} key in the [core] section of config.toml (or its value is not a quoted string) — {ACTIVE_DATABASE} was NOT switched to \"{name}\"."
        );
        eprintln!("Add/fix the key (see config.toml.example) or run './cms config sync' to merge missing keys, then retry.");
        return Err(ExitCode::from(1));
    }
    eprintln!(
        "Error: {ACTIVE_DATABASE} is still \"{after}\" after the rewrite — it was NOT switched to \"{name}\"."
    );
    eprintln!("Fix the key in the [core] section of config.toml, then retry.");
    Err(ExitCode::from(1))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::r#use::profile::profile_key;

    #[test]
    fn a_name_the_pattern_rejects_is_refused() {
        assert!(valid_name("cmsdb"));
        assert!(valid_name("cms-db_2"));
        assert!(!valid_name("bad name"));
        assert!(!valid_name("bad!name"));
        assert!(!valid_name(""));
    }

    #[test]
    fn the_active_value_is_the_first_quoted_string_inside_core_only() {
        let text = "[core]\nACTIVE_DATABASE = \"default\" # str\n\n[db_other]\nACTIVE_DATABASE = \"x\"\n";
        assert_eq!(core_value(text), "default");
        assert_eq!(core_value("[core]\nOTHER = 1\n"), "");
        assert_eq!(core_value("[core]\nACTIVE_DATABASE = default\n"), "");
    }

    #[test]
    fn a_profile_key_is_read_from_its_own_section_only() {
        let text = "[db_a]\nPOSTGRES_DB = \"one\"\nPOSTGRES_USER = \"u\"\n\n[db_b]\nPOSTGRES_DB = \"two\"\n";
        assert_eq!(profile_key(text, "a", "POSTGRES_DB"), "one");
        assert_eq!(profile_key(text, "a", "POSTGRES_USER"), "u");
        assert_eq!(profile_key(text, "b", "POSTGRES_DB"), "two");
        assert_eq!(profile_key(text, "c", "POSTGRES_DB"), "");
    }

    #[test]
    fn the_profile_names_keep_the_files_order() {
        let text = "[core]\n\n[db_default]\n\n[db_evaluate]\n\n[db_with space]\n";
        assert_eq!(profile_names(text), vec!["default", "evaluate", "with space"]);
    }

    #[test]
    fn the_rewrite_changes_only_the_core_key_and_keeps_the_comment() {
        let text = "[core]\nACTIVE_DATABASE = \"default\"  # str\n\n[db_x]\nACTIVE_DATABASE = \"keep\"\n";
        let (rewritten, lines) = rewrite_active(text, "x");
        assert_eq!(
            rewritten,
            "[core]\nACTIVE_DATABASE = \"x\"  # str\n\n[db_x]\nACTIVE_DATABASE = \"keep\"\n"
        );
        assert_eq!(lines, 5);
        assert_eq!(core_value(&rewritten), "x");
    }

    #[test]
    fn a_line_without_a_quoted_value_is_left_as_it_is() {
        let text = "[core]\nACTIVE_DATABASE = default\n";
        let (rewritten, _) = rewrite_active(text, "x");
        assert_eq!(rewritten, text);
        assert_eq!(core_value(&rewritten), "");
    }

    #[test]
    fn awk_prints_every_line_it_reads() {
        assert_eq!(
            rewrite_active("[core]\nACTIVE_DATABASE = \"a\"", "b"),
            ("[core]\nACTIVE_DATABASE = \"b\"\n".to_owned(), 2)
        );
        assert_eq!(rewrite_active("", "b"), (String::new(), 0));
        assert_eq!(rewrite_active("\n", "b"), ("\n".to_owned(), 1));
    }

    #[test]
    fn the_switch_reports_the_four_outcomes() {
        assert!(report_switch("a", "a", "a").is_ok());
        assert!(report_switch("a", "b", "a").is_ok());
        assert!(report_switch("a", "b", "").is_err());
        assert!(report_switch("a", "b", "c").is_err());
    }
}
