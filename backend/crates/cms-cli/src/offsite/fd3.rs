//! `run_with_key <program> <args...>`: spawn the child with a pipe on its fd 3 carrying the
//! passphrase (the shell's `3< <(printf '%s' "$KEY")`), so the key never reaches argv.
//!
//! The wrapper is `sh -c 'exec "$0" "$@" 3<&0' program args…` with the key on the wrapper's stdin:
//! the shell moves its stdin to fd 3 for the `exec`'d child, and this process writes the key into
//! the pipe — no argv of any process carries it, and no temporary file is written.

use std::io::Write;
use std::process::{Command, Output, Stdio};

/// Runs `program` with `args` and fd 3 holding `key` (no trailing newline). `capture` keeps stdout
/// and drops stderr (`--list-packets` runs `2>/dev/null`); otherwise stdio is inherited.
pub fn run_with_key(program: &str, args: &[String], key: &str, capture: bool) -> std::io::Result<Output> {
    let mut command = Command::new("sh");
    command
        .arg("-c")
        .arg(r#"exec "$0" "$@" 3<&0"#)
        .arg(program)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(if capture { Stdio::piped() } else { Stdio::inherit() })
        .stderr(if capture { Stdio::null() } else { Stdio::inherit() });
    let mut child = command.spawn()?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(key.as_bytes());
    }
    child.wait_with_output()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_arrives_on_fd3() {
        let out = run_with_key("sh", &["-c".into(), "cat <&3".into()], "secret-marker", true);
        assert_eq!(String::from_utf8_lossy(&out.expect("spawned").stdout), "secret-marker");
    }
}
