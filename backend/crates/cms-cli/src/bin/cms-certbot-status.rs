//! `./cms certbot-status`: the initial-certificate status the certbot container recorded, answered
//! here in Rust.

use std::process::ExitCode;

fn main() -> ExitCode {
    cms_cli::certbot_status::run(&cms_cli::certbot_status::repo_root())
}
