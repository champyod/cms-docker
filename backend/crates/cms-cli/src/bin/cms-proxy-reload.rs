//! `./cms domain-proxy-reload [--strict]`: the front-config re-render and proxy reload the shell
//! script ran, answered here in Rust.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    cms_cli::proxy_reload::run(&cms_cli::proxy_reload::repo_root(), &args)
}
