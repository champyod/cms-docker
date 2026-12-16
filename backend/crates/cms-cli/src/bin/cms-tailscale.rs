//! `./cms tailscale setup|remove|status`: the tailnet HTTPS front — `scripts/__tailscale_serve.sh`
//! answered here by `cms_cli::tailscale`. The shim drops the verb word and hands over the sub-verb
//! and flags (`cms-tailscale setup --hide-ports --redeploy`).

use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    cms_cli::tailscale::run(&cms_cli::tailscale::repo_root(), &args)
}
