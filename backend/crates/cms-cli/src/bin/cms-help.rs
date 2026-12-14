//! `./cms help`: the verb table, printed from the text this crate owns.

use std::io::Write;
use std::process::ExitCode;

fn main() -> ExitCode {
    let mut out = std::io::stdout();
    if out.write_all(cms_cli::USAGE.as_bytes()).is_err() {
        return ExitCode::from(1);
    }
    if out.flush().is_err() {
        return ExitCode::from(1);
    }
    ExitCode::SUCCESS
}
