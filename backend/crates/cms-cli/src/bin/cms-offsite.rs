//! `./cms backup offsite [--dry-run] [--apply]`: the offsite sync the shell script ran,
//! answered here in Rust — the whole verb, from the usage and the encryption-policy refusal to the
//! gpg encrypt-verify-rsync loop and the metrics textfile it publishes.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // `cms-offsite metrics <backup-dir>`: the `publish_backup_metrics` half of `__lib/common.sh`,
    // for a suite that ages a recorded state file and republishes the textfile from it.
    if args.first().map(String::as_str) == Some("metrics") {
        let dir = args.get(1).cloned().unwrap_or_default();
        let ok = cms_cli::offsite_metrics::publish_backup_metrics(&dir);
        return ExitCode::from(if ok { 0 } else { 1 });
    }
    cms_cli::offsite::run(&cms_cli::offsite::repo_root(), &args)
}
