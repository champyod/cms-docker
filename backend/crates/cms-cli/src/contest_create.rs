//! `./cms contest create [--file FILE] [--type yaml|json] [--dry-run]`: the batch contest creator
//! `scripts/__create_contests.sh` ran, answered here — the argument loop with its help text, the
//! file and type refusals, the banner, the name allowlist, the dry-run plan lines, the python
//! program hand-off and the ending lines, in the script's order and with the script's bytes.
//!
//! Field extraction stays with the tools the script used: `yq` for YAML, `jq` for JSON, with the
//! script's own query strings and argument order. Each `$(yq …)` lost its trailing newlines in the
//! command substitution, so the same strip happens here; an empty answer falls back to default.

use std::io::Write;
use std::path::Path;
use std::process::{Command, ExitCode, Stdio};

use crate::contest_script::{
    FIELDS, NC, RED, Tool, YELLOW, ending, field_query, head, missing_refusal, name_allowed,
    plan_lines, query_command, usage,
};

/// One request: the flags after the `create` word.
pub struct Request {
    pub args: Vec<String>,
}

/// The `$0` spelling the operator typed: the shim drops the words, so the binary renders the text
/// the script's `usage()` printed with `./cms contest create`.
const SELF_NAME: &str = "./cms contest create";

pub fn run(request: &Request) -> ExitCode {
    let mut args = request.args.as_slice();
    // The shim passes `create` as the first word so the binary can tell the verbs apart; a bare
    // `cms-contest --file x` (no word) is accepted too.
    if args.first().map(String::as_str) == Some("create") {
        args = &args[1..];
    }
    let (file, kind, dry_run) = match parse(args) {
        Ok(parsed) => parsed,
        Err(answer) => return answer,
    };
    let (file, kind) = match resolve(&file, &kind) {
        Ok(resolved) => resolved,
        Err(answer) => return answer,
    };
    print!("{}", head(&file, &kind));
    flush();
    let tool = Tool::of(&kind);
    if !on_path(tool.binary()) {
        print!("{}", missing_refusal(tool));
        flush();
        return ExitCode::from(1);
    }
    let count = match count_contests(tool, &file) {
        Some(count) => count,
        None => return ExitCode::from(1),
    };
    println!("Found {count} contest(s) to create");
    println!();
    for index in 0..count {
        if let Err(answer) = create_contest(tool, &file, index, dry_run) {
            return answer;
        }
    }
    println!();
    print!("{}", ending(dry_run));
    flush();
    ExitCode::SUCCESS
}

fn flush() {
    let _ = std::io::stdout().flush();
}

/// The `while [[ $# -gt 0 ]]` loop. A flag whose value is missing reads the empty string (the
/// script's `$2` is unset, `set -e` alone does not fault), which the later checks refuse as an
/// empty file or type.
fn parse(args: &[String]) -> Result<(String, String, bool), ExitCode> {
    let mut file = String::new();
    let mut kind = String::new();
    let mut dry_run = false;
    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        match arg {
            "-f" | "--file" => {
                file = args.get(index + 1).cloned().unwrap_or_default();
                index += 2;
            }
            "-t" | "--type" => {
                kind = args.get(index + 1).cloned().unwrap_or_default();
                index += 2;
            }
            "-d" | "--dry-run" => {
                dry_run = true;
                index += 1;
            }
            "-h" | "--help" => {
                print!("{}", usage(SELF_NAME));
                flush();
                return Err(ExitCode::from(1));
            }
            other => {
                println!("{RED}Unknown option: {other}{NC}");
                print!("{}", usage(SELF_NAME));
                flush();
                return Err(ExitCode::from(1));
            }
        }
    }
    Ok((file, kind, dry_run))
}

/// `-z FILE`, `! -f FILE`, the suffix autodetect, and the two refusals.
fn resolve(file: &str, kind: &str) -> Result<(String, String), ExitCode> {
    if file.is_empty() {
        println!("{RED}Error: Input file required{NC}");
        print!("{}", usage(SELF_NAME));
        flush();
        return Err(ExitCode::from(1));
    }
    if !Path::new(file).is_file() {
        println!("{RED}Error: File not found: {file}{NC}");
        return Err(ExitCode::from(1));
    }
    if !kind.is_empty() {
        return Ok((file.to_owned(), kind.to_owned()));
    }
    if file.ends_with(".yaml") || file.ends_with(".yml") {
        return Ok((file.to_owned(), "yaml".to_owned()));
    }
    if file.ends_with(".json") {
        return Ok((file.to_owned(), "json".to_owned()));
    }
    println!("{RED}Error: Cannot detect file type. Please specify with --type{NC}");
    Err(ExitCode::from(1))
}

/// `! command -v <tool>`: an executable file named `<tool>` in some PATH directory.
fn on_path(name: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|path| {
        std::env::split_paths(&path).any(|dir| {
            let file = dir.join(name);
            match std::fs::metadata(&file) {
                Ok(meta) => {
                    meta.is_file()
                        && std::os::unix::fs::PermissionsExt::mode(&meta.permissions()) & 0o111 != 0
                }
                Err(_) => false,
            }
        })
    })
}

/// `yq '.contests | length' FILE` or `jq '.contests | length' FILE`.
fn count_contests(tool: Tool, file: &str) -> Option<u32> {
    capture(&query_command(tool, ".contests | length", file))?
        .trim()
        .parse::<u32>()
        .ok()
}

/// One `create_contest` call. `Err` carries the exit code the shell stopped with.
fn create_contest(tool: Tool, file: &str, index: u32, dry_run: bool) -> Result<(), ExitCode> {
    let mut values: [String; 9] = std::array::from_fn(|_| String::new());
    for (slot, field) in FIELDS.iter().enumerate() {
        let query = field_query(tool, index, field, file);
        let mut argv = vec![query.program];
        argv.extend(query.args);
        values[slot] = capture(&argv).ok_or(ExitCode::from(1))?;
    }
    let name = values[0].clone();
    if !name_allowed(&name) {
        eprintln!("{RED}Error: invalid contest name '{name}' — must match ^[A-Za-z0-9_-]+${NC}");
        return Err(ExitCode::from(1));
    }
    println!("{YELLOW}Creating contest: {name}{NC}");
    if dry_run {
        print!("{}", plan_lines(&values));
        flush();
        return Ok(());
    }
    let defaults: [&str; 5] = ["disabled", "100", "30", "50", "60"];
    for (slot, fallback) in defaults.iter().enumerate() {
        if values[slot + 4].is_empty() {
            values[slot + 4] = (*fallback).to_owned();
        }
    }
    hand_off(&values)?;
    Ok(())
}

/// `printf '%s' "$python_script" | python3 - <9 values>` inside the container, or
/// `… | docker exec -i cms-log-service python3 - <9 values>` on the host: the program text is the
/// child's stdin and the nine values its argv. The child's streams pass through to ours.
fn hand_off(values: &[String; 9]) -> Result<(), ExitCode> {
    let mut command = if Path::new("/.dockerenv").is_file() {
        Command::new("python3")
    } else {
        let mut command = Command::new("docker");
        command.args(["exec", "-i", "cms-log-service"]);
        command.arg("python3");
        command
    };
    command.arg("-").args(values);
    let mut child = match command
        .stdin(Stdio::piped())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            eprintln!("contest create: {error}");
            return Err(ExitCode::from(1));
        }
    };
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(crate::contest_script::PYTHON_PROGRAM.as_bytes());
    }
    match child.wait() {
        Ok(status) if status.success() => Ok(()),
        Ok(status) => Err(ExitCode::from(status.code().map_or(1, |code| code as u8))),
        Err(_) => Err(ExitCode::from(1)),
    }
}

/// One command and its stdout, trimmed the way a bash command substitution trimmed it: every
/// trailing newline removed. `None` when the tool could not start or exited non-zero.
fn capture(command: &[String]) -> Option<String> {
    let (program, args) = command.split_first()?;
    let out = Command::new(program).args(args).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
    while text.ends_with('\n') {
        text.pop();
    }
    Some(text)
}

#[cfg(test)]
#[path = "contest_create_tests.rs"]
mod tests;
