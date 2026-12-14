//! `./cms verify`: the proof layer's entry point. The verb is answered here; the harness it runs stays the
//! proof tool it always was, so this binary calls it and reports its exit code unchanged.

use std::path::PathBuf;
use std::process::{Command, ExitCode};

fn main() -> ExitCode {
    let script = match harness() {
        Some(path) => path,
        None => {
            eprintln!("cms-verify: cannot locate verify/verify.sh (set CMS_REPO_ROOT)");
            return ExitCode::from(2);
        }
    };
    let args: Vec<String> = std::env::args().skip(1).collect();
    match Command::new("bash").arg(&script).args(&args).status() {
        Ok(status) => ExitCode::from(status.code().and_then(|code| u8::try_from(code).ok()).unwrap_or(1)),
        Err(error) => {
            eprintln!("cms-verify: cannot run {}: {error}", script.display());
            ExitCode::from(2)
        }
    }
}

fn harness() -> Option<PathBuf> {
    let root = std::env::var("CMS_REPO_ROOT")
        .ok()
        .map(PathBuf::from)
        .or_else(|| option_env!("CARGO_MANIFEST_DIR").map(|at| PathBuf::from(at).join("../../..")))?;
    let script = root.join("verify/verify.sh");
    script.is_file().then_some(script)
}
