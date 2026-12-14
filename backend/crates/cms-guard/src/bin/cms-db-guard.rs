//! `db clean` / `db reset` entry: the same three answers as the shell gate — an explicit authorisation, the
//! literal word from a terminal, or a refusal — with the same exit codes.

use std::io::{self, BufRead, IsTerminal, Write};
use std::process::ExitCode;

use cms_guard::Decision;

fn main() -> ExitCode {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    if let Some(message) = cms_guard::arity(&argv) {
        eprintln!("{message}");
        return ExitCode::from(2);
    }
    let verb = argv.get(1).map(String::as_str).unwrap_or("clean");
    let action = format!("db-{verb}");
    let confirm = std::env::var("CONFIRM_DB_DESTROY").unwrap_or_else(|_| "no".to_string());
    let term = io::stdin().is_terminal();
    settle(cms_guard::decide(&action, &confirm, term), &action)
}

fn settle(decision: Decision, action: &str) -> ExitCode {
    match decision {
        Decision::Proceed(text) => {
            println!("{text}");
            ExitCode::SUCCESS
        }
        Decision::Refused(text) | Decision::Aborted(text) => {
            eprintln!("{text}");
            ExitCode::FAILURE
        }
        Decision::Ask => {
            print!("{}", cms_guard::prompt());
            let _ = io::stdout().flush();
            let mut answer = String::new();
            let read = io::stdin().lock().read_line(&mut answer);
            if read.is_err() {
                answer.clear();
            }
            settle(
                cms_guard::answer(action, answer.trim_end_matches('\n')),
                action,
            )
        }
    }
}
