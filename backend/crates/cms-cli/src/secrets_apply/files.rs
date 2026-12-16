//! The file rewrites and the two spawns `--apply` does between the prompts and the stack restarts:
//! the config.toml and admin-panel/.env `sed` edits, the ranking render, the htpasswd copy and the
//! `./cms config sync` run.

use std::fs;
use std::path::Path;
use std::process::Command;

use super::{ADMIN_ENV_KEYS, Sink};
use crate::secrets_sed::{first_key_line, first_line_with_prefix, patch_first_line};
use crate::secrets_source::Sourced;

/// `_update_config_toml KEY VALUE`: the `^KEY\s*=` line is replaced with `KEY = "VALUE"` by sed's
/// first-match rewrite; a missing file or a missing key warns and returns 1 (the script's `&&` then
/// leaves `toml_updated` alone).
pub(super) fn update_config_toml(root: &Path, key: &str, value: &str, sink: &mut Sink) -> bool {
    let path = root.join("config.toml");
    let Some(text) = read_regular(&path) else {
        sink.warn(&format!("config.toml not found — cannot update {key}"));
        return false;
    };
    let Some(span) = first_key_line(&text, key) else {
        sink.warn(&format!("{key} not found in config.toml — cannot update"));
        return false;
    };
    if patch_first_line(&path, span, &format!("{key} = \"{value}\"")).is_err() {
        return false;
    }
    sink.info(&format!("Updated {key} in config.toml"));
    true
}

/// `_update_env_file_key admin-panel/.env KEY VALUE` for the two keys present in the file's tree.
pub(super) fn update_admin_env(root: &Path, secrets: &Sourced, sink: &mut Sink) {
    let path = root.join("admin-panel/.env");
    if !path.is_file() {
        return;
    }
    for key in ADMIN_ENV_KEYS {
        let value = secrets.get(key);
        if value.is_empty() {
            continue;
        }
        let text = fs::read_to_string(&path).unwrap_or_default();
        if let Some(span) = first_line_with_prefix(&text, &format!("{key}=")) {
            if patch_first_line(&path, span, &format!("{key}={value}")).is_ok() {
                sink.info(&format!("Updated {key} in admin-panel/.env"));
            }
            continue;
        }
        let mut appended = text;
        if !appended.is_empty() && !appended.ends_with('\n') {
            appended.push('\n');
        }
        appended.push_str(&format!("{key}={value}\n"));
        if fs::write(&path, appended).is_ok() {
            sink.info(&format!("Added {key} to admin-panel/.env"));
        }
    }
}

/// `bash scripts/__ranking_credentials.sh render` with the pair on the child's environment; the
/// script is spawned, never ported, and its stdout/stderr are inherited. An absent pair or a
/// non-zero exit is the script's one warning line.
pub(super) fn render_ranking(root: &Path, outfile: &str, secrets: &Sourced, sink: &mut Sink) {
    let (user, pass) = (
        secrets.get("CMS_RANKING_USERNAME"),
        secrets.get("CMS_RANKING_PASSWORD"),
    );
    if user.is_empty() || pass.is_empty() {
        sink.warn(&format!(
            "CMS_RANKING_USERNAME/CMS_RANKING_PASSWORD absent from {outfile} — the ranking credential was not rotated"
        ));
        return;
    }
    let status = Command::new("bash")
        .args(["scripts/__ranking_credentials.sh", "render"])
        .current_dir(root)
        .env("CMS_RANKING_USERNAME", &user)
        .env("CMS_RANKING_PASSWORD", &pass)
        .status();
    if !status.is_ok_and(|status| status.success()) {
        sink.warn("ranking credential render failed — the classic ranking keeps its previous pair");
    }
}

/// `cp -f "$secrets_file.htpasswd" config/funnel.htpasswd && chmod 600 …` then the log line. `cp`
/// and `chmod` are spawned as the script spawns them; the script runs under `set -e`, so a copy
/// that cannot be made stops the script there — `false` here ends `apply` with exit 1 after the
/// child's own stderr message has gone out.
pub(super) fn copy_htpasswd(root: &Path, outfile: &str, sink: &mut Sink) -> bool {
    let source = format!("{outfile}.htpasswd");
    if !root.join(&source).is_file() {
        return true;
    }
    let copied = Command::new("cp")
        .args(["-f", &source, "config/funnel.htpasswd"])
        .current_dir(root)
        .status();
    if !copied.is_ok_and(|status| status.success()) {
        return false;
    }
    let _ = Command::new("chmod")
        .args(["600", "config/funnel.htpasswd"])
        .current_dir(root)
        .status();
    sink.info("Updated config/funnel.htpasswd");
    true
}

/// `./cms config sync` in the tree, stdout/stderr inherited; a non-zero exit is the warning line.
pub(super) fn config_sync(root: &Path, sink: &mut Sink) {
    sink.info("Regenerating .env via config sync");
    let status = Command::new("./cms")
        .args(["config", "sync"])
        .current_dir(root)
        .status();
    if !status.is_ok_and(|status| status.success()) {
        sink.warn("config sync failed — manual intervention may be needed");
    }
}

pub(super) fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

/// A file's text, or `None` when it is missing, a directory or not readable UTF-8.
pub(super) fn read_regular(path: &Path) -> Option<String> {
    path.is_file()
        .then(|| fs::read_to_string(path).ok())
        .flatten()
}
