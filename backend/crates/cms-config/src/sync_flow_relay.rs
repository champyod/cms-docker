//! `bash scripts/<name> <args>` in the tree with inherited stdio: the injector, the ranking
//! credential renderer and the warn-only preflight stay shell scripts the Rust verb spawns.

use std::path::Path;
use std::process::{Command, Stdio};

pub fn relay(root: &Path, script: &str, args: &[&str]) -> i32 {
    let path = root.join("scripts").join(script);
    Command::new("bash")
        .arg(&path)
        .args(args)
        .current_dir(root)
        .stdin(Stdio::inherit())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .status()
        .map(|status| status.code().unwrap_or(1))
        .unwrap_or(127)
}
