//! `./cms tool <owner-url|admin-container|resolve> [args]`: the Makefile's three helper scripts,
//! answered by Rust.
//!
//! `owner-url <container|host>` prints the owner-role database URL. `admin-container` prints the
//! admin-panel container the migration path may exec into. `resolve <prisma|tsx>` prints
//! `<where>\t<dir>\t<command>` — or the ordered list of what was tried on stderr, exit 1 — the
//! way `scripts/__resolve_tool.sh` printed it. A bare binary call may keep the verb word
//! (`cms-tool resolve prisma`), which is accepted and skipped.

use std::path::PathBuf;
use std::process::ExitCode;

use cms_cli::tool::{admin, owner, resolve};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("owner-url") => owner_url(&args),
        Some("admin-container") => {
            println!("{}", admin::answer());
            ExitCode::SUCCESS
        }
        Some("resolve") => resolver(&args),
        _ => resolve_usage(),
    }
}

/// `owner-url <container|host>`; anything else is the script's own usage line on stderr, exit 2.
fn owner_url(args: &[String]) -> ExitCode {
    let mode = args.get(1).map(String::as_str).unwrap_or("");
    match owner::answer(&repo_root(), mode) {
        Ok(url) => {
            println!("{url}");
            ExitCode::SUCCESS
        }
        Err(usage) => {
            eprintln!("{usage}");
            ExitCode::from(2)
        }
    }
}

fn resolver(args: &[String]) -> ExitCode {
    let tool = args.get(1).map(String::as_str).unwrap_or("").to_owned();
    match resolve::resolve(&resolve::Request {
        tool,
        root: repo_root(),
    }) {
        resolve::Outcome::Found(found) => {
            println!("{}", found.line());
            ExitCode::SUCCESS
        }
        resolve::Outcome::Usage(usage) => {
            eprintln!("{usage}");
            ExitCode::from(2)
        }
        resolve::Outcome::NoTool(block) => {
            eprint!("{block}");
            ExitCode::from(1)
        }
    }
}

fn resolve_usage() -> ExitCode {
    eprintln!("usage: cms-tool <owner-url|admin-container|resolve> [args]");
    ExitCode::from(2)
}

/// The tree the probe directories are relative to: `CMS_REPO_ROOT` (the shim pins it to its own
/// directory) and otherwise the directory the binary was started in.
fn repo_root() -> PathBuf {
    std::env::var("CMS_REPO_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}
