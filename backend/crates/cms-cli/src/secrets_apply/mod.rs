//! `__secrets-rotate.sh --apply`, answered here: the same refusals, the same file rewrites, the same
//! spawned commands and the same log lines, so an operator's run and a class row get the script's
//! answer byte for byte. The generated secrets file is read the way bash's `source` reads it: a
//! value from the file overrides the caller's environment (`secrets_source::Sourced`).
//!
//! Split by what each part touches: this file is the flow and the two prompts; `files` is the file
//! rewrites, `stacks` the restarts and the remote-worker check, `push` the worker-secret push.

mod files;
mod push;
mod stacks;

use std::io::{IsTerminal, Read, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use crate::secrets_generate;
use crate::secrets_source::Sourced;

use files::{
    config_sync, copy_htpasswd, is_executable, render_ranking, update_admin_env, update_config_toml,
};
use push::push_targets;
use stacks::{remote_worker_ref, restart_stacks};

pub use stacks::MAKES;

/// The three keys `config.toml` carries, in the order the script updates them.
pub const TOML_KEYS: [&str; 3] = ["POSTGRES_PASSWORD", "AUTH_SECRET", "CMS_SECRET_KEY"];
/// The two keys `admin-panel/.env` carries, in the order the script writes them.
pub const ADMIN_ENV_KEYS: [&str; 2] = ["AUTH_SECRET", "SECRET_KEY"];

pub struct Request {
    pub root: PathBuf,
    /// `--out` when given, else the checkout `.env`'s `GENERATE_OUT`, else `.env.new`.
    pub outfile: String,
    pub push: Vec<String>,
    /// The script's `declare -F push_worker_secrets`: it sourced `__lib/worker_secrets.sh`.
    pub push_lib: bool,
}

/// The script's own setup before its argument loop: it sourced `${REPO_ROOT}/.env` with `set -a`,
/// so a `GENERATE_OUT` there is in the environment the loop reads, and it sourced
/// `__lib/worker_secrets.sh` when the file was present.
pub fn request(root: &Path, out: Option<String>, push: Vec<String>) -> Request {
    let base = Sourced::base(root);
    let outfile = out
        .filter(|value| !value.is_empty())
        .or_else(|| Some(base.get("GENERATE_OUT")).filter(|value| !value.is_empty()))
        .unwrap_or_else(|| ".env.new".to_owned());
    Request {
        root: root.to_path_buf(),
        outfile,
        push,
        push_lib: root.join("scripts/__lib/worker_secrets.sh").is_file(),
    }
}

pub fn apply(request: &Request) -> ExitCode {
    let root = request.root.as_path();
    let mut sink = Sink::new();
    if !ensure_secrets_file(root, &request.outfile, &mut sink) {
        return ExitCode::from(1);
    }
    sink.info("Applying secret rotation");
    sink.blank();
    match confirm(&mut sink) {
        Some(true) => {}
        Some(false) => return ExitCode::SUCCESS,
        None => return ExitCode::from(1),
    }
    let secrets = Sourced::base(root).layered(root, &request.outfile);
    let mut toml_updated = false;
    for key in TOML_KEYS {
        let value = secrets.get(key);
        if !value.is_empty() && update_config_toml(root, key, &value, &mut sink) {
            toml_updated = true;
        }
    }
    update_admin_env(root, &secrets, &mut sink);
    render_ranking(root, &request.outfile, &secrets, &mut sink);
    if !copy_htpasswd(root, &request.outfile, &mut sink) {
        return ExitCode::from(1);
    }
    if toml_updated && is_executable(&root.join("cms")) {
        config_sync(root, &mut sink);
    }
    push_targets(request, &mut sink);
    restart_stacks(root, &mut sink);
    sink.blank();
    remote_worker_ref(root, &mut sink);
    sink.info("Secret rotation applied — verify services are healthy with: ./cms status");
    ExitCode::SUCCESS
}

/// The script's stdout/stderr, written as it goes so a child's own output lands between the log
/// lines where the script's did.
pub(super) struct Sink {
    out: std::io::Stdout,
    err: std::io::Stderr,
}

impl Sink {
    pub(super) fn new() -> Self {
        Self {
            out: std::io::stdout(),
            err: std::io::stderr(),
        }
    }

    pub(super) fn info(&mut self, message: &str) {
        let _ = self.out.write_all(format!("[INFO] {message}\n").as_bytes());
        let _ = self.out.flush();
    }

    pub(super) fn warn(&mut self, message: &str) {
        let _ = self.err.write_all(format!("[WARN] {message}\n").as_bytes());
        let _ = self.err.flush();
    }

    pub(super) fn fail(&mut self, message: &str) {
        let _ = self.err.write_all(format!("[FAIL] {message}\n").as_bytes());
        let _ = self.err.flush();
    }

    pub(super) fn blank(&mut self) {
        let _ = self.out.write_all(b"\n");
        let _ = self.out.flush();
    }

    pub(super) fn raw_out(&mut self, text: &str) {
        let _ = self.out.write_all(text.as_bytes());
        let _ = self.out.flush();
    }

    pub(super) fn raw_err(&mut self, text: &str) {
        let _ = self.err.write_all(text.as_bytes());
        let _ = self.err.flush();
    }
}

/// `[[ "$confirm" =~ ^[Yy] ]]`: an answer beginning with `y` or `Y` (the `read -r -p` prompt read a
/// line from stdin after its prompt went to stdout).
fn answered_yes(answer: &str) -> bool {
    answer.starts_with(['y', 'Y'])
}

/// The two prompts the script shows on a terminal: `read -r -p PROMPT var` writes the prompt to
/// stdout without a newline and reads one line from stdin. `None` when the read hit end of input
/// before a newline — bash's `read` returns 1 there.
fn read_prompt(prompt: &str) -> Option<String> {
    let _ = std::io::stdout().write_all(prompt.as_bytes());
    let _ = std::io::stdout().flush();
    let mut bytes = Vec::new();
    let mut stdin = std::io::stdin();
    let mut byte = [0u8; 1];
    loop {
        match stdin.read(&mut byte) {
            Ok(0) | Err(_) => return None,
            Ok(_) if byte[0] == b'\n' => break,
            Ok(_) => bytes.push(byte[0]),
        }
    }
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// `read -r -p "This will overwrite secrets…" confirm; [[ "$confirm" =~ ^[Yy] ]]`. `read` returning
/// 1 at end of input is an unhandled command under the script's `set -e`: it exits 1 there, printing
/// no `Aborted` line — `None` carries that to `apply`.
fn confirm_overwrite() -> Option<bool> {
    let answer = read_prompt(
        "This will overwrite secrets in .env files and restart stacks. Continue? [y/N] ",
    )?;
    Some(answered_yes(answer.trim_end()))
}

/// The confirm gate as `apply` runs it: `Some(true)` proceed, `Some(false)` print `Aborted` and
/// exit 0, `None` exit 1 (the `read` failed under `set -e`). Only reached on a terminal.
fn confirm(sink: &mut Sink) -> Option<bool> {
    if !std::io::stdin().is_terminal() {
        return Some(true);
    }
    match confirm_overwrite() {
        Some(false) => {
            sink.info("Aborted");
            Some(false)
        }
        other => other,
    }
}

/// `_ensure_secrets_file`: a present file proceeds; a missing one on a terminal offers `cmd_generate
/// || true` and dies with the script's own sentence when it is still missing (exit 1). Off a
/// terminal it goes straight to the die.
fn ensure_secrets_file(root: &Path, outfile: &str, sink: &mut Sink) -> bool {
    if root.join(outfile).is_file() {
        return true;
    }
    if std::io::stdin().is_terminal() {
        if let Some(answer) = read_prompt("No generated secrets found. Generate now? [y/N] ") {
            if answered_yes(answer.trim_end()) {
                let env = Sourced::base(root);
                let request =
                    secrets_generate::request_from(root, Some(outfile.to_owned()), |name| {
                        env.lookup(name)
                    });
                let generated = secrets_generate::generate(&request);
                sink.raw_out(&generated.out);
                sink.raw_err(&generated.err);
                if root.join(outfile).is_file() {
                    return true;
                }
                sink.warn(&format!("generation produced no {outfile}"));
            }
        }
    }
    sink.fail(&format!(
        "secrets file not found: {outfile} — run --generate first"
    ));
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::secrets_apply::stacks::MAKE_LABELS;

    #[test]
    fn a_yes_answer_is_y_or_capital_y_only() {
        assert!(answered_yes("y"));
        assert!(answered_yes("Yes"));
        assert!(!answered_yes("n"));
        assert!(!answered_yes(""));
        assert!(!answered_yes("why"));
    }

    #[test]
    fn the_make_order_is_core_admin_contest_proxy() {
        let targets: Vec<&str> = MAKES.iter().map(|(target, _)| *target).collect();
        assert_eq!(targets, ["core", "admin", "contest", "contest"]);
        assert!(MAKES[3].1.is_empty());
        assert_eq!(MAKE_LABELS[3], "Restarting contest proxy...");
    }
}
