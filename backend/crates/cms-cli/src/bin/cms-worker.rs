//! `./cms worker list` and the `worker` argument refusals: the fleet list — `scripts/__worker_tui.sh`
//! answered here by `cms_cli::worker`. The shim drops the verb word and hands over the sub-verb
//! (`cms-worker list`); a bare `worker` reaches the binary with no arguments.

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    cms_cli::worker::run(&cms_cli::worker::repo_root(), &args)
}
