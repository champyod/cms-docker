//! `./cms config sync`: the whole verb runs in Rust through `cms_config::sync_flow`, with the same
//! `--dry-run` / `--no-secrets` switches and the same "Unknown option: <arg>" refusal the script had.

use std::path::PathBuf;
use std::process::ExitCode;

use cms_config::sync_flow::{Flags, run};

fn main() -> ExitCode {
    let mut flags = Flags {
        dry_run: false,
        no_secrets: false,
    };
    // The shim drops the two verb words (`config sync`) and hands over the switches; a bare binary
    // call may carry the verb word itself, which is accepted and skipped.
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("sync") {
        args.remove(0);
    }
    for arg in args {
        match arg.as_str() {
            "--dry-run" => flags.dry_run = true,
            "--no-secrets" => flags.no_secrets = true,
            other => {
                eprintln!("Unknown option: {other}");
                return ExitCode::from(2);
            }
        }
    }
    ExitCode::from(run(&repo_root(), &flags))
}

/// The tree the sync rewrites: `CMS_REPO_ROOT` (the shim pins it to its own directory) and
/// otherwise the directory the binary was started in, so a run in a throwaway tree reads that tree.
fn repo_root() -> PathBuf {
    std::env::var("CMS_REPO_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}
