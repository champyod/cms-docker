//! `./cms backup offsite [--dry-run] [--apply]`: the offsite sync the shell script ran,
//! answered here in Rust — the whole verb, from the usage and the encryption-policy refusal to the
//! gpg encrypt-verify-rsync loop and the metrics textfile it publishes.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    cms_cli::offsite::run(&cms_cli::offsite::repo_root(), &args)
}
