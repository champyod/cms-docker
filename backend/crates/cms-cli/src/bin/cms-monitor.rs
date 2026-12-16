//! `./cms monitor [-d] [-i interval]`: the argument surface `scripts/__monitor.sh` answers before it
//! does any work is answered here, in Rust, and every valid shape is relayed to that script with its
//! arguments and stdio untouched, so the one-shot check and the daemon loop stay the script's until
//! they are ported.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    cms_cli::monitor::run(&cms_cli::monitor::repo_root(), &args)
}
