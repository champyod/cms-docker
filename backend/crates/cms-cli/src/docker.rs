//! `docker_exec_db` in Rust: the password crosses into the docker client's environment and only its name
//! reaches the command line, so no local user can read the secret out of `/proc/<pid>/cmdline`.

use std::io::Write;
use std::process::{Command, Output, Stdio};

/// Runs `docker exec` the way the shell's `docker_exec_db` helper does: every `NAME=VALUE` pair arrives as
/// an assignment for the client plus a bare `-e NAME` for the container, then `args` follow. `input` is the
/// SQL the container's `psql` reads from stdin; `None` leaves stdin inherited, as an unredirection does.
pub fn exec_db(
    password: &str,
    forwarded: &[(&str, &str)],
    args: &[&str],
    input: Option<&str>,
) -> std::io::Result<Output> {
    let mut command = Command::new("docker");
    command.args(["exec", "-e", "PGPASSWORD"]);
    for (name, _) in forwarded {
        command.args(["-e", name]);
    }
    command.args(args).env("PGPASSWORD", password);
    for (name, value) in forwarded {
        command.env(name, value);
    }
    match input {
        Some(text) => pipe(&mut command, text),
        None => command.stdin(Stdio::inherit()).output(),
    }
}

fn pipe(command: &mut Command, text: &str) -> std::io::Result<Output> {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(text.as_bytes())?;
    }
    child.wait_with_output()
}
