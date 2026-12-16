//! The start of the flow: `config.toml` from the example when missing (with the interactive edit
//! prompt), `config/cms.toml` from the sample when the injector has nothing yet, the secret pass
//! and the active database profile.

use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::Command;

use crate::doc::Doc;
use crate::log;
use crate::sync_secrets;

const TOML: &str = "config.toml";
const EXAMPLE: &str = "config.toml.example";

/// `config.toml` from the example when missing, with the reference's interactive edit prompt.
pub fn bootstrap(root: &Path) -> Option<String> {
    let toml = root.join(TOML);
    if !toml.is_file() {
        let example = root.join(EXAMPLE);
        if !example.is_file() {
            log::error("config.toml.example not found — cannot bootstrap");
            return None;
        }
        if fs::copy(&example, &toml).is_err() {
            log::error("Failed to copy config.toml.example → config.toml");
            return None;
        }
        log::info("Created config.toml from config.toml.example");
        prompt_edit(&toml);
    }
    fs::read_to_string(&toml).ok()
}

/// The prompt only appears when the operator's terminal is attached.
fn prompt_edit(toml: &Path) {
    use std::io::IsTerminal;
    if !std::io::stdin().is_terminal() {
        return;
    }
    print!("Edit config.toml now? [y/N] ");
    let _ = std::io::stdout().flush();
    let mut answer = String::new();
    if std::io::stdin().read_line(&mut answer).is_err() {
        answer = "n".to_string();
    }
    if answer.trim_start().starts_with(['y', 'Y']) {
        let editor = std::env::var("EDITOR").unwrap_or_else(|_| "nano".to_string());
        let _ = Command::new(editor).arg(toml).status();
    }
}

/// `cp config/cms.sample.toml config/cms.toml` when the injector has nothing to edit yet.
pub fn ensure_cms_toml(root: &Path) {
    let target = root.join("config/cms.toml");
    let sample = root.join("config/cms.sample.toml");
    if !target.is_file() && sample.is_file() && fs::copy(&sample, &target).is_ok() {
        log::info("Created config/cms.toml from sample");
    }
}

/// The secret pass; returns how many keys were generated.
pub fn secrets(doc: &mut Doc, text: &mut String, flags: &crate::sync_flow::Flags) -> usize {
    let changed = sync_secrets::scan(doc, text, flags.dry_run);
    if changed > 0 {
        log::info("Generated secrets in config.toml");
    }
    changed
}

/// `resolve_active_db_profile` against the document: every `POSTGRES_*` key of the active profile
/// is projected into `[core]`, and a profile with none stops the run.
pub fn resolve_profile(doc: &mut Doc, flags: &crate::sync_flow::Flags) -> Result<(), u8> {
    let name = doc
        .get("core", "ACTIVE_DATABASE")
        .unwrap_or("default")
        .to_string();
    let profile = format!("db_{name}");
    let values: Vec<(String, String)> = doc
        .keys_of(&profile)
        .filter(|key| key.name.starts_with("POSTGRES_"))
        .map(|key| (key.name.clone(), key.value.clone()))
        .collect();
    if values.is_empty() {
        eprintln!(
            "[ERROR] ACTIVE_DATABASE is \"{name}\" but {TOML} has no [{profile}] section with POSTGRES_* keys; add [{profile}] or fix core.ACTIVE_DATABASE."
        );
        return Err(1);
    }
    for (key, value) in values {
        doc.set_or_append("core", &key, &value);
    }
    if flags.dry_run {
        println!("Active database profile: db_{name}");
    }
    Ok(())
}
