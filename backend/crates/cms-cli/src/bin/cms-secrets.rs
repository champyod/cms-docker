//! `./cms secrets`: the argument surface, the read-only `--audit`, `--generate` and the `--apply`
//! rotation are all answered here by `cms-secrets`.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use cms_cli::secrets::USAGE;
use cms_cli::secrets_apply;
use cms_cli::secrets_audit;
use cms_cli::secrets_generate;

/// The usage name is the command the operator types; the script printed its own `$0` basename.
const USAGE_NAME: &str = "Usage: __secrets-rotate.sh <mode> [options]";
const SCRIPT: &str = "scripts/__secrets-rotate.sh";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Audit,
    Generate,
    Apply,
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match parse(&args) {
        Parsed::Answered(code) => code,
        Parsed::Run(Mode::Audit, _) => audit(),
        Parsed::Run(Mode::Generate, swallowed) => generate(swallowed.out),
        Parsed::Run(Mode::Apply, queued) => apply(queued),
    }
}

enum Parsed {
    Answered(ExitCode),
    /// The values the loop swallowed: `--out` (last one) and the `--push` targets in order.
    Run(Mode, Swallowed),
}

#[derive(Default)]
struct Swallowed {
    out: Option<String>,
    push: Vec<String>,
}

/// The script's argument loop, in its order: the last of `--audit|--generate|--apply` wins,
/// `--out`/`--push` swallow the next argument, `-h|--help` prints the usage where it stands, and any
/// other argument is refused with the script's own message.
fn parse(args: &[String]) -> Parsed {
    let mut mode: Option<Mode> = None;
    let mut swallowed = Swallowed::default();
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        let (step, width) = match arg {
            "--audit" => (Some(Mode::Audit), 1),
            "--generate" => (Some(Mode::Generate), 1),
            "--apply" => (Some(Mode::Apply), 1),
            "--out" if index + 1 < args.len() => {
                swallowed.out = Some(args[index + 1].clone());
                (None, 2)
            }
            "--push" if index + 1 < args.len() => {
                swallowed.push.push(args[index + 1].clone());
                (None, 2)
            }
            "--out" => return unbound(483),
            "--push" => return unbound(484),
            "--help" | "-h" => return Parsed::Answered(usage(ExitCode::SUCCESS)),
            _ if arg.starts_with("--push=") => {
                swallowed.push.push(arg["--push=".len()..].to_owned());
                (None, 1)
            }
            _ => return refuse(arg),
        };
        mode = step.or(mode);
        index += width;
    }
    match mode {
        Some(mode) => Parsed::Run(mode, swallowed),
        None => Parsed::Answered(usage(ExitCode::from(1))),
    }
}

fn usage(code: ExitCode) -> ExitCode {
    let line = "Usage: ./cms secrets <mode> [options]";
    write_out(&USAGE.replacen(USAGE_NAME, line, 1));
    code
}

fn refuse(arg: &str) -> Parsed {
    let message = format!("[FAIL] unknown option: {arg} — see --help\n");
    let _ = std::io::stderr().write_all(message.as_bytes());
    Parsed::Answered(ExitCode::from(1))
}

/// `--out` / `--push` with no value left: bash's own `set -u` refusal of `$2`, exit 1. Bash words it
/// `$0: line N: $2: unbound variable`, where `$0` is the path as bash was given the script, so the
/// line names the script where the operator's tree has it and nothing where it does not.
fn unbound(line: u32) -> Parsed {
    let where_ = repo_root()
        .map(|root| root.join(SCRIPT).display().to_string())
        .filter(|path| Path::new(path).is_file())
        .unwrap_or_else(|| SCRIPT.to_owned());
    let message = format!("{where_}: line {line}: $2: unbound variable\n");
    let _ = std::io::stderr().write_all(message.as_bytes());
    Parsed::Answered(ExitCode::from(1))
}

fn audit() -> ExitCode {
    let Some(root) = repo_root() else {
        let _ = std::io::stderr()
            .write_all(b"cms-secrets: cannot locate the repository root (set CMS_REPO_ROOT)\n");
        return ExitCode::from(2);
    };
    let report = secrets_audit::audit(&root);
    write_out(&report.out);
    let _ = std::io::stderr().write_all(report.err.as_bytes());
    ExitCode::SUCCESS
}

fn write_out(text: &str) {
    let mut out = std::io::stdout();
    let _ = out.write_all(text.as_bytes());
    let _ = out.flush();
}

/// `--generate` is answered here, in the tree `CMS_REPO_ROOT` names; the `--out` value is the last
/// one the parse loop swallowed, and `GENERATE_OUT` stands in for it when none was given.
fn generate(out: Option<String>) -> ExitCode {
    let Some(root) = repo_root() else {
        let _ = std::io::stderr()
            .write_all(b"cms-secrets: cannot locate the repository root (set CMS_REPO_ROOT)\n");
        return ExitCode::from(2);
    };
    let request = secrets_generate::request(&root, out);
    let answer = secrets_generate::generate(&request);
    write_out(&answer.out);
    let _ = std::io::stderr().write_all(answer.err.as_bytes());
    answer.code
}

/// `--apply` is answered here too: the tree `CMS_REPO_ROOT` names, the last `--out` and every
/// `--push` target the parse loop swallowed.
fn apply(swallowed: Swallowed) -> ExitCode {
    let Some(root) = repo_root() else {
        let _ = std::io::stderr()
            .write_all(b"cms-secrets: cannot locate the repository root (set CMS_REPO_ROOT)\n");
        return ExitCode::from(2);
    };
    let request = secrets_apply::request(&root, swallowed.out, swallowed.push);
    secrets_apply::apply(&request)
}

/// The tree the audit reads: `CMS_REPO_ROOT` (the shim pins it to its own directory) and otherwise
/// the directory the binary was started in, never the build-time path — a binary run in a throwaway
/// tree must read that tree.
fn repo_root() -> Option<PathBuf> {
    match std::env::var("CMS_REPO_ROOT") {
        Ok(root) => Some(PathBuf::from(root)),
        Err(_) => std::env::current_dir().ok(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|arg| (*arg).to_string()).collect()
    }

    #[test]
    fn the_last_mode_wins_and_help_stops_the_loop_where_it_stands() {
        let audit = parse(&args(&["--audit"]));
        assert!(matches!(audit, Parsed::Run(Mode::Audit, _)));
        assert!(matches!(
            parse(&args(&["--audit", "--apply"])),
            Parsed::Run(Mode::Apply, _)
        ));
        assert!(matches!(
            parse(&args(&["--audit", "--help"])),
            Parsed::Answered(_)
        ));
        assert!(matches!(
            parse(&args(&["--out", "--audit"])),
            Parsed::Answered(_)
        ));
        assert!(matches!(parse(&[]), Parsed::Answered(_)));
        assert!(matches!(parse(&args(&["--nope"])), Parsed::Answered(_)));
        assert!(matches!(parse(&args(&["--push"])), Parsed::Answered(_)));
    }
}
