//! `./cms panel <area> <verb> [args]`: the Rust owner of the verb is the dispatch surface.
//!
//! WHY this exists: `./cms panel` used to be a bash block that ran `scripts/__panel_action.sh`,
//! which ran `bun src/cli/main.ts`. The script read two preconditions (bun, the entry file) and
//! `admin-panel/src/cli/panel.ts` parsed the rest; nothing about that is bash logic, so the parse
//! and the hand-off live here like every other verb in `cms-cli`.
//!
//! WHY the parser is duplicated rather than asked of the entry: a refused shape must print the
//! parser's words without starting bun, and the answer for a wrong shape is the same whether or
//! not bun is installed. A valid shape still goes to the entry: the write, the actor and the
//! database are there, importing the same module the panel's server actions wrap.

use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use cms_cli::panel::{self, PanelUsageError};

/// `log_die` prints the message behind this marker, on stderr, exit 1.
const FAIL: &str = "[FAIL]";
const BUN_MISSING: &str = "bun is required to run a panel action in-process and is not installed — install bun, or use the panel.";
const PACKAGE: &str = "admin-panel";
const ENTRY: &str = "src/cli/main.ts";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match panel::answer(&args) {
        panel::Answer::Usage { ok } => print_usage(ok),
        panel::Answer::Refused(error) => refuse(&error),
        panel::Answer::Run => hand_off(&args),
    }
}

/// `main.ts` prints the usage on stdout; the bare invocation is the one that is not a success.
fn print_usage(ok: bool) -> ExitCode {
    println!("{}", panel::USAGE);
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(2)
    }
}

/// A usage error prints the parser's sentence and then the usage, on stderr, exit 2.
fn refuse(error: &PanelUsageError) -> ExitCode {
    eprint!("cms panel: {}\n{}\n", error.0, panel::USAGE);
    ExitCode::from(2)
}

/// The two refusals `scripts/__panel_action.sh` made before `exec bun`, then the hand-off.
fn hand_off(args: &[String]) -> ExitCode {
    let package = repo_root().join(PACKAGE);
    let Some(bun) = resolve_bun() else {
        return die(BUN_MISSING);
    };
    let entry = package.join(ENTRY);
    if !entry.is_file() {
        return die(&format!("missing panel action entry: {}", entry.display()));
    }
    run(&bun, &package, args)
}

fn run(bun: &Path, package: &Path, args: &[String]) -> ExitCode {
    match Command::new(bun)
        .current_dir(package)
        .arg(ENTRY)
        .args(args)
        .status()
    {
        Ok(status) => ExitCode::from(exit_byte(&status)),
        Err(error) => {
            eprintln!("cms-panel: cannot run {}: {error}", bun.display());
            ExitCode::from(2)
        }
    }
}

fn die(message: &str) -> ExitCode {
    eprintln!("{FAIL} {message}");
    ExitCode::from(1)
}

fn exit_byte(status: &std::process::ExitStatus) -> u8 {
    status
        .code()
        .and_then(|code| u8::try_from(code).ok())
        .unwrap_or(1)
}

/// The tree the panel package lives in: `CMS_REPO_ROOT` (the shim pins it to its own directory)
/// and otherwise the directory the binary was started in.
fn repo_root() -> PathBuf {
    std::env::var("CMS_REPO_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

/// `resolve_bun`: PATH first, then the two places a bun installer writes without touching PATH —
/// a non-interactive shell never sources the profile that adds `~/.bun/bin`.
fn resolve_bun() -> Option<PathBuf> {
    if let Some(found) = path_lookup("bun") {
        return Some(found);
    }
    install_candidates()
        .into_iter()
        .find(|candidate| is_executable(candidate))
}

/// `command -v <name>`: the first `PATH` entry holding an executable `<name>`. The search stops at
/// the first hit even when it is not executable, which is where the shell's lookup stops.
fn path_lookup(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let candidate = dir.join(name);
        if std::fs::metadata(&candidate).is_ok() {
            return is_executable(&candidate).then_some(candidate);
        }
    }
    None
}

/// `${BUN_INSTALL:+$BUN_INSTALL/bin/bun}` then `${HOME:+$HOME/.bun/bin/bun}`: a variable that is
/// set but empty contributes no candidate, since the shell's `:+` tests for a non-empty value.
fn install_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(install) = non_empty("BUN_INSTALL") {
        candidates.push(PathBuf::from(&install).join("bin").join("bun"));
    }
    if let Some(home) = non_empty("HOME") {
        candidates.push(PathBuf::from(&home).join(".bun").join("bin").join("bun"));
    }
    candidates
}

fn non_empty(name: &str) -> Option<std::ffi::OsString> {
    std::env::var_os(name).filter(|value| !value.is_empty())
}

fn is_executable(path: &Path) -> bool {
    std::fs::metadata(path)
        .map(|meta| meta.is_file() && (meta.permissions().mode() & 0o111) != 0)
        .unwrap_or(false)
}
