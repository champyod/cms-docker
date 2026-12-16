//! `./cms monitor [-d] [-i interval]`: the argument surface `scripts/__monitor.sh` answers before it
//! does any work is answered here in Rust — the usage on `-h`, on an option the script's `getopts
//! "di:h"` does not know, and on `-i` with no interval. Every valid shape (no flags, `-i 5`, `-d`,
//! and the shapes whose options stop at a non-option word) is relayed to the script with its
//! arguments and stdio untouched, so the one-shot check and the daemon loop stay the script's until
//! they are ported. The usage name is the command the operator types (`./cms monitor`); the script
//! printed its own `$0`, and the `getopts` diagnostics are re-baselined to that same name.
//!
//! The parse mirrors bash `getopts` on the no-colon spec `di:h`: options bundle (`-di 5`), `-i`
//! takes the rest of its word (`-i5`) or the next word (`-i 5`, even one that starts with `-`), the
//! first word that is not an option (`x`, `-`, `--`) stops the parse, and an unknown letter is the
//! byte bash names in `illegal option -- <c>`.

use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use crate::funnel;

/// The usage name the operator types; the script printed its own `$0` path instead.
pub const USAGE_NAME: &str = "./cms monitor";
/// The script file `cms-monitor` relays every valid invocation to while the monitor body and its
/// daemon loop stay on the shell path.
pub const MONITOR_SCRIPT: &str = "scripts/__monitor.sh";
/// The three usage lines the script's `usage()` printed, with the name re-baselined.
pub const USAGE: &str = "Usage: ./cms monitor [-d] [-i interval]\n  -d          Daemon mode\n  -i seconds  Check interval";

/// Why the argument surface is refused: `Help` is `-h` (no `getopts` line), the other two are the
/// two `getopts` diagnostics the script's `getopts "di:h"` printed on stderr before `usage()` ran.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    Help,
    IllegalOption(u8),
    MissingArgument,
}

impl Refusal {
    /// The `getopts` diagnostic line, re-baselined to `./cms monitor`; `None` for `-h`. The option
    /// byte is written raw the way bash wrote it (bash scans option letters as bytes).
    pub fn diagnostic(&self) -> Option<Vec<u8>> {
        let tail: Vec<u8> = match self {
            Self::Help => return None,
            Self::IllegalOption(byte) => {
                let mut line = b"illegal option -- ".to_vec();
                line.push(*byte);
                line
            }
            Self::MissingArgument => b"option requires an argument -- i".to_vec(),
        };
        let mut line = USAGE_NAME.as_bytes().to_vec();
        line.extend_from_slice(b": ");
        line.extend_from_slice(&tail);
        line.push(b'\n');
        Some(line)
    }
}

/// The entry: `args` is what the operator typed after `monitor`. A refusal is answered here; any
/// other shape (`None`) is relayed to the script.
pub fn run(root: &Path, args: &[String]) -> ExitCode {
    match refusal(args) {
        Some(refusal) => answer(refusal),
        None => relay(root, args),
    }
}

/// The shapes the script's `getopts "di:h"` loop refuses before any work: `-h`, a letter not in
/// `di:h`, or `-i` with no interval. `None` is a valid invocation — the option loop ends at the
/// first non-option word, at `--`, or after the last option, and the rest is the script's to read.
pub fn refusal(args: &[String]) -> Option<Refusal> {
    let mut index = 0;
    while let Some(word) = args.get(index) {
        let Some(body) = option_body(word) else {
            return None;
        };
        if let Some(refusal) = scan_word(body, args, &mut index) {
            return Some(refusal);
        }
        index += 1;
    }
    None
}

/// The option letters of one word: `None` when the word is not an option (`x`, `-`, `--`), which
/// stops `getopts` the way bash does. A double dash with more after it (`--help`) is the option word
/// `-help` whose first letter is `-`, so it is an illegal option, not the end of the parse.
fn option_body(word: &str) -> Option<&[u8]> {
    let body = word.strip_prefix('-')?;
    if body.is_empty() || body == "-" {
        return None;
    }
    Some(body.as_bytes())
}

/// One option word's letters, left to right. `-d` passes; `-h` is the usage refusal; `-i` takes the
/// rest of its word or the next word (`index` advances past it) and is the missing-argument refusal
/// when the word is the last one; any other letter is the illegal-option refusal.
fn scan_word(body: &[u8], args: &[String], index: &mut usize) -> Option<Refusal> {
    for (offset, &letter) in body.iter().enumerate() {
        match letter {
            b'd' => {}
            b'h' => return Some(Refusal::Help),
            b'i' => {
                if offset + 1 < body.len() {
                    return None;
                }
                if *index + 1 < args.len() {
                    *index += 1;
                    return None;
                }
                return Some(Refusal::MissingArgument);
            }
            other => return Some(Refusal::IllegalOption(other)),
        }
    }
    None
}

/// The script's `usage()`: the three lines on stdout, exit 1. The `getopts` diagnostic, when there
/// is one, was printed to stderr before it.
fn answer(refusal: Refusal) -> ExitCode {
    if let Some(line) = refusal.diagnostic() {
        let mut stderr = io::stderr();
        let _ = stderr.write_all(&line);
        let _ = stderr.flush();
    }
    println!("{USAGE}");
    ExitCode::from(1)
}

/// `scripts/__monitor.sh` stays the one authority for the monitor body and its daemon loop; the
/// relay passes the arguments through unchanged, inherits stdio and hands the script's exit code
/// back as its own.
fn relay(root: &Path, args: &[String]) -> ExitCode {
    let script = root.join(MONITOR_SCRIPT);
    let status = Command::new("bash")
        .current_dir(root)
        .arg(&script)
        .args(args)
        .status();
    match status {
        Ok(status) => ExitCode::from(exit_byte(&status)),
        Err(error) => {
            eprintln!("cms-monitor: cannot run {}: {error}", script.display());
            ExitCode::from(127)
        }
    }
}

fn exit_byte(status: &std::process::ExitStatus) -> u8 {
    status
        .code()
        .and_then(|code| u8::try_from(code).ok())
        .unwrap_or(1)
}

/// Where `.env` and `scripts/__monitor.sh` live: `CMS_REPO_ROOT` (the shim pins it to its own
/// directory), else the directory the binary was started in.
pub fn repo_root() -> PathBuf {
    funnel::repo_root()
}

#[cfg(test)]
#[path = "monitor_tests.rs"]
mod tests;
