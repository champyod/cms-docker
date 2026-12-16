//! `./cms backup offsite [--dry-run] [--apply]`: the offsite sync script's verb, answered here.
//!
//! Syncs the newest `backups/*.tar.gz` archives (and the newest `backups/db/audit-log-*.dump`) to
//! `OFFSITE_TAILNET_NODE:OFFSITE_REMOTE_PATH/<today>/`. Every archive is encrypted with
//! `gpg --symmetric` (AES256) and the ciphertext is proven before it leaves the host: gpg reads it
//! as symmetric ciphertext, the archive's gzip header is gone, and the key decrypts it back byte for
//! byte. No key and no `OFFSITE_ALLOW_PLAINTEXT` override is a refusal, never a quiet plaintext copy.
//!
//! The script's own order and bytes are kept, including two approved differences: the `Usage:` line
//! and the `OFFSITE_ALLOW_PLAINTEXT=1` example now name `./cms backup offsite` (the command the
//! operator types) where the script printed its own path.

mod clock;
mod fd3;
mod gpg;
mod policy;
mod ship;
mod sync;
mod verify;

use std::path::{Path, PathBuf};
use std::process::ExitCode;

use crate::offsite_metrics::{backup_metrics_dir, publish_backup_metrics, record_offsite_ship};
use crate::offsite_text as t;

/// Where `.env` and `backups/` live: `CMS_REPO_ROOT` (the shim pins it to the directory the operator
/// ran `./cms` from — the shell `cd`'d to its own repo root), else the cwd.
pub fn repo_root() -> PathBuf {
    match std::env::var("CMS_REPO_ROOT") {
        Ok(root) if !root.is_empty() => PathBuf::from(root),
        _ => std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")),
    }
}

/// `log_info`: `[INFO] <message>` on stdout.
pub fn info(message: &str) {
    println!("[INFO] {message}");
}

/// `log_warn`: `[WARN] <message>` on stderr.
pub fn warn(message: &str) {
    eprintln!("[WARN] {message}");
}

/// `log_die`: `[FAIL] <message>` on stderr, exit 1.
pub fn die(message: &str) -> ExitCode {
    eprintln!("[FAIL] {message}");
    ExitCode::from(1)
}

/// What the run is: the arguments (`MODE`, dry-run default, last mode word wins) and the config the
/// variables stand for after `.env` has been read.
pub struct Run {
    pub root: PathBuf,
    pub is_apply: bool,
    pub backup_dir: String,
    pub node: String,
    pub remote_path: String,
    pub key: String,
    pub plaintext_flag: String,
    pub date_stamp: String,
    pub encrypt: bool,
    pub plaintext_allowed: bool,
}

/// `BACKUP_DIR="${BACKUP_DIR:-…}"`: a `.env` value wins over the inherited one because `set -a;
/// source .env` assigns into the environment; an empty value is the `:-` default case.
fn setting(env: &[(String, String)], name: &str, fallback: &str) -> String {
    let raw = env
        .iter()
        .rev()
        .find(|(k, _)| k == name)
        .map(|(_, v)| v.clone())
        .or_else(|| std::env::var(name).ok())
        .unwrap_or_default();
    if raw.is_empty() { fallback.to_owned() } else { raw }
}

fn plaintext_setting(env: &[(String, String)]) -> String {
    let raw = env
        .iter()
        .rev()
        .find(|(k, _)| k == "OFFSITE_ALLOW_PLAINTEXT")
        .map(|(_, v)| v.clone())
        .or_else(|| std::env::var("OFFSITE_ALLOW_PLAINTEXT").ok())
        .unwrap_or_default();
    if raw.is_empty() { "0".to_owned() } else { raw }
}

/// The mode word from the argument list, in the script's `while [[ $# -gt 0 ]]` order: `--help`/`-h`
/// is answered at once (usage on stdout, exit 0), an unknown word dies, and the last mode word wins.
enum Parsed {
    Help,
    Unknown(String),
    Mode(bool),
}

fn parse_args(args: &[String]) -> Parsed {
    let mut is_apply = false;
    for word in args {
        match word.as_str() {
            "--dry-run" => is_apply = false,
            "--apply" => is_apply = true,
            "--help" | "-h" => return Parsed::Help,
            other => return Parsed::Unknown(other.to_owned()),
        }
    }
    Parsed::Mode(is_apply)
}

/// The entry: `args` is what the operator typed after `backup offsite`.
pub fn run(root: &Path, args: &[String]) -> ExitCode {
    let is_apply = match parse_args(args) {
        Parsed::Help => {
            print!("{}", t::USAGE);
            return ExitCode::SUCCESS;
        }
        Parsed::Unknown(word) => {
            return die(&format!("{}{word}{}", t::UNKNOWN_OPTION, t::UNKNOWN_OPTION_TAIL));
        }
        Parsed::Mode(is_apply) => is_apply,
    };
    let env = crate::dotenv::assignments(&std::fs::read_to_string(root.join(".env")).unwrap_or_default());
    let backup_dir = setting(&env, "BACKUP_DIR", &format!("{}/backups", root.display()));
    let mut run = Run {
        root: root.to_path_buf(),
        is_apply,
        backup_dir,
        node: setting(&env, "OFFSITE_TAILNET_NODE", ""),
        remote_path: setting(&env, "OFFSITE_REMOTE_PATH", ""),
        key: setting(&env, "OFFSITE_ENCRYPT_KEY", ""),
        plaintext_flag: plaintext_setting(&env),
        date_stamp: clock::today(),
        encrypt: true,
        plaintext_allowed: false,
    };
    if let Err(code) = run.execute() {
        return code;
    }
    ExitCode::SUCCESS
}

impl Run {
    fn execute(&mut self) -> Result<(), ExitCode> {
        if self.node.is_empty() {
            return Err(die(t::NODE_MISSING));
        }
        if self.remote_path.is_empty() {
            return Err(die(t::REMOTE_PATH_MISSING));
        }
        if !Path::new(&self.backup_dir).is_dir() {
            return Err(die(&format!("{}{}", t::BACKUP_DIR_MISSING, self.backup_dir)));
        }
        let archives = self.collect_archives()?;
        policy::set_encryption_policy(self)?;
        if self.encrypt && !crate::funnel::on_path("gpg") {
            return Err(die(t::NO_GPG));
        }
        sync::sync(self, &archives)
    }

    fn collect_archives(&self) -> Result<Vec<String>, ExitCode> {
        let mut archives: Vec<String> = crate::offsite_metrics::tar_gz_by_mtime(&self.backup_dir)
            .into_iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        if archives.is_empty() {
            return Err(die(&format!("{}{}", t::NO_ARCHIVES_PREFIX, self.backup_dir)));
        }
        let audit = crate::offsite_metrics::newest_matching(
            &Path::new(&self.backup_dir).join("db"),
            "audit-log-",
            ".dump",
        );
        match audit.filter(|p| p.is_file()) {
            Some(path) => {
                archives.push(path.to_string_lossy().into_owned());
                info(&format!("{}{}", t::AUDIT_SHIPPED, basename(&path)));
            }
            None => warn(&format!(
                "{}{}{}",
                t::AUDIT_MISSING_PREFIX, self.backup_dir, t::AUDIT_MISSING_SUFFIX
            )),
        }
        Ok(archives)
    }

    /// `REMOTE_DIR="${OFFSITE_REMOTE_PATH}/${DATE_STAMP}"`.
    pub fn remote_dir(&self) -> String {
        format!("{}/{}", self.remote_path, self.date_stamp)
    }

    /// `"${OFFSITE_TAILNET_NODE}:${REMOTE_DIR}"`: the destination a scrape reads back.
    pub fn destination(&self) -> String {
        format!("{}:{}", self.node, self.remote_dir())
    }

    /// `"${OFFSITE_TAILNET_NODE}:${REMOTE_DIR}/"`: the rsync target and the log lines' arrow.
    pub fn dest_slash(&self) -> String {
        format!("{}:{}/", self.node, self.remote_dir())
    }

    pub fn metrics_dir(&self) -> String {
        backup_metrics_dir(&self.backup_dir)
    }

    pub fn record(&self, shipped: usize) -> bool {
        let epoch = clock::epoch_secs().to_string();
        let encrypted = if self.encrypt { "1" } else { "0" };
        record_offsite_ship(&self.backup_dir, &epoch, encrypted, &shipped.to_string(), &self.destination())
    }

    pub fn publish(&self) -> bool {
        publish_backup_metrics(&self.backup_dir)
    }
}

/// `basename -- <path>`: the last path component, trailing slashes ignored.
pub fn basename(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_mode_word_last_wins_and_help_answers_at_once() {
        assert!(matches!(parse_args(&["--apply".into(), "--dry-run".into()]), Parsed::Mode(false)));
        assert!(matches!(parse_args(&["--dry-run".into(), "--apply".into()]), Parsed::Mode(true)));
        assert!(matches!(parse_args(&["--help".into(), "--apply".into()]), Parsed::Help));
        assert!(matches!(parse_args(&["-h".into()]), Parsed::Help));
        assert!(matches!(parse_args(&["--nope".into()]), Parsed::Unknown(w) if w == "--nope"));
        assert!(matches!(parse_args(&[]), Parsed::Mode(false)));
    }

}
