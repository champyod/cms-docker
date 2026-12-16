//! `./cms contest …`: the answers that do not reach the cluster are made here, in Rust.
//!
//! `contest set-active <id>` runs its whole flow here (`cms_cli::contest`): the usage and the id
//! refusal, the `.env`/password/container/table preconditions, the existence and registry-shadow
//! checks, and the two-statement `is_active` move. The shim drops the verb words and hands over the
//! id (`cms-contest <id>`); a bare binary call may keep the verb word (`cms-contest set-active <id>`),
//! which is accepted and skipped.
//!
//! `contest create [--file FILE] [--type yaml|json] [--dry-run]` runs here too
//! (`cms_cli::contest_create`): the shim hands over the `create` word and the operator's flags.
//! Any other `contest` shape is refused as it always was.

use std::path::PathBuf;
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("create") {
        return cms_cli::contest_create::run(&cms_cli::contest_create::Request { args });
    }
    let id = match args.as_slice() {
        [verb, id] if verb == "set-active" => id.as_str(),
        [id] if id != "set-active" => id.as_str(),
        _ => "",
    };
    set_active(id)
}

/// `contest set-active <id>`: the tree `.env` is read from is `CMS_REPO_ROOT` (the shim pins it to
/// its own directory), else the directory the binary was started in — never the build-time path, so
/// a run in a throwaway tree reads that tree.
fn set_active(id: &str) -> ExitCode {
    let root = std::env::var("CMS_REPO_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
    cms_cli::contest::run(&cms_cli::contest::Request {
        id: id.to_owned(),
        root,
    })
}
