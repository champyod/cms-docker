//! `./cms status`: the live service dashboard — stacks filtered on the compose-service label, the
//! host-privilege verdict, resource, network and volume sections, and the exit code of the last
//! `docker system df -v | grep cms` pipeline.

use std::process::ExitCode;

fn main() -> ExitCode {
    cms_cli::status::exit_code()
}
