//! `./cms contest-dns [--mode restart|reload|none]`: the nginx refresh after a contest web server
//! recreate, the shell script ran, answered here in Rust.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    cms_cli::contest_dns::run(&cms_cli::contest_dns::repo_root(), &args)
}
