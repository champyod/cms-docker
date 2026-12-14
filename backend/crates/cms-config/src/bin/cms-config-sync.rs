//! Writes the two env files a `cms config sync` produces, for a tree chosen by `--root`.

use std::path::PathBuf;
use std::process::ExitCode;

fn main() -> ExitCode {
    let mut root = PathBuf::from(".");
    let mut dry_run = false;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--root" => match args.next() {
                Some(path) => root = PathBuf::from(path),
                None => return usage(),
            },
            "--dry-run" => dry_run = true,
            _ => return usage(),
        }
    }
    match cms_config::sync(&root, dry_run) {
        Ok(report) => {
            let verb = if dry_run { "would write" } else { "wrote" };
            println!(
                "{} .env ({}) and admin-panel/.env ({}) under {}",
                verb,
                report.env_bytes,
                report.panel_env_bytes,
                root.display()
            );
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

fn usage() -> ExitCode {
    eprintln!("usage: cms-config-sync [--root DIR] [--dry-run]");
    ExitCode::from(2)
}
