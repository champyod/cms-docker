//! `./cms funnel setup|remove|status|passwd <user> [password]`: the public (funnel) access
//! manager — `scripts/__funnel.sh` answered here by `cms_cli::funnel`. The shim drops the verb
//! word and hands over the sub-verb (`cms-funnel status`, `cms-funnel passwd admin pw`).

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    cms_cli::funnel::run(&cms_cli::funnel::repo_root(), &args)
}
