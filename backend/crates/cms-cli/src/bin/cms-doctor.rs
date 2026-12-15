//! `./cms doctor`: the argument surface `scripts/__preflight.sh` parses is answered here, in Rust, and
//! every other shape is relayed to that script with its arguments and stdio untouched, so the checks and
//! their exit codes stay the script's until they are ported.

use std::path::PathBuf;
use std::process::{Command, ExitCode};

/// The usage name is the command the operator types; the script printed its own `$0` basename.
const USAGE_NAME: &str = "./cms doctor";
const STACK_LIST: &str = "core|admin|contest|worker|monitor|all";
const STACK_NAMES: [&str; 5] = ["core", "admin", "contest", "worker", "monitor"];

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match answer(&args) {
        Some(code) => code,
        None => relay(&args),
    }
}

/// The shapes the script answers before any check runs, in its own order: the argument loop first
/// (`-h|--help`, `--stack`, an unknown argument), then the stack check on the last value the loop saw.
/// `None` is a valid stack or no arguments, which the relay runs.
fn answer(args: &[String]) -> Option<ExitCode> {
    let mut stack = "all".to_owned();
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        match arg {
            "--stack" => {
                let Some(value) = args.get(index + 1) else {
                    return Some(die("missing value for --stack"));
                };
                stack.clone_from(value);
                index += 2;
            }
            "-h" | "--help" => return Some(print_usage()),
            _ if arg.starts_with("--stack=") => {
                stack = arg["--stack=".len()..].to_owned();
                index += 1;
            }
            _ => return Some(unknown_argument(arg)),
        }
    }
    if is_stack(&stack) {
        return None;
    }
    Some(die(&format!(
        "invalid --stack value: {stack} (expected {STACK_LIST})"
    )))
}

fn print_usage() -> ExitCode {
    println!("Usage: {USAGE_NAME} [--stack {STACK_LIST}]");
    ExitCode::SUCCESS
}

fn unknown_argument(arg: &str) -> ExitCode {
    eprintln!("[FAIL] unknown argument: {arg}");
    eprintln!("Usage: {USAGE_NAME} [--stack {STACK_LIST}]");
    ExitCode::from(2)
}

fn is_stack(value: &str) -> bool {
    value == "all" || STACK_NAMES.contains(&value)
}

fn die(message: &str) -> ExitCode {
    eprintln!("[FAIL] {message}");
    ExitCode::from(2)
}

/// `scripts/__preflight.sh` stays the one authority for the checks; the relay passes the arguments
/// through unchanged, inherits stdio and hands the script's exit code back as its own.
fn relay(args: &[String]) -> ExitCode {
    let Some(script) = repo_root().map(|root| root.join("scripts").join("__preflight.sh")) else {
        eprintln!("cms-doctor: cannot locate scripts/__preflight.sh (set CMS_REPO_ROOT)");
        return ExitCode::from(2);
    };
    match Command::new("bash").arg(&script).args(args).status() {
        Ok(status) => ExitCode::from(exit_byte(&status)),
        Err(error) => {
            eprintln!("cms-doctor: cannot run {}: {error}", script.display());
            ExitCode::from(2)
        }
    }
}

fn exit_byte(status: &std::process::ExitStatus) -> u8 {
    status
        .code()
        .and_then(|code| u8::try_from(code).ok())
        .unwrap_or(1)
}

fn repo_root() -> Option<PathBuf> {
    std::env::var("CMS_REPO_ROOT")
        .ok()
        .map(PathBuf::from)
        .or_else(|| option_env!("CARGO_MANIFEST_DIR").map(|at| PathBuf::from(at).join("../../..")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_valid_stack_is_relayed_and_a_bad_one_refused() {
        assert_eq!(answer(&["--stack".into(), "core".into()]), None);
        assert_eq!(answer(&["--stack=all".into()]), None);
        assert_eq!(
            answer(&["--stack".into(), "nope".into()]),
            Some(ExitCode::from(2))
        );
    }

    #[test]
    fn an_unknown_argument_is_refused_and_help_is_answered() {
        assert_eq!(answer(&["--nope".into()]), Some(ExitCode::from(2)));
        assert_eq!(answer(&["--help".into()]), Some(ExitCode::SUCCESS));
        assert_eq!(answer(&["--stack".into()]), Some(ExitCode::from(2)));
    }
}
