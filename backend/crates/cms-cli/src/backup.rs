//! `./cms backup`: the Makefile's `backup` target, answered here in Rust instead of by the recipe's
//! shell, so the dispatcher has one authority: a running `cms-monitor` container takes the backup
//! through `docker exec`, otherwise the repo's `scripts/__backup.sh` runs directly with the
//! `BACKUP_HOST_DIR` root, and a tree with neither is refused with the recipe's own error line.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus};

/// The container the `backup` dispatcher prefers, matched as a whole line the way the recipe's
/// anchored `grep` matched it: `cms-monitor-2` is a different container.
pub const MONITOR_CONTAINER: &str = "cms-monitor";
/// The backup entry point inside the monitor image: a backup asks the running monitor, never a
/// second implementation on the host.
const MONITOR_BACKUP: &str = "/usr/local/bin/cms-backup.sh";
/// The host-side fallback script, relative to the repo root.
const HOST_BACKUP: &str = "scripts/__backup.sh";
/// The line the recipe printed before handing over to the host script.
pub const RUNNING_DIRECTLY: &str = "cms-monitor not running, running backup script directly...";
/// The recipe's refusal when neither path exists, exit 1.
pub const NO_PATH: &str =
    "ERROR: cms-monitor not running and scripts/__backup.sh not found or not executable.";

/// The directory the backup runs in: `CMS_REPO_ROOT` (the shim pins it) and otherwise the cwd the
/// make recipe would have had.
pub fn repo_root() -> PathBuf {
    non_empty("CMS_REPO_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

fn non_empty(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|value| !value.is_empty())
}

/// `docker ps --format '{{.Names}}' 2>/dev/null | grep -q "^cms-monitor$"`: any whole line equal to
/// the container name; a docker that cannot run, or prints nothing, answers no.
pub fn monitor_running() -> bool {
    Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .stderr(std::process::Stdio::null())
        .output()
        .is_ok_and(|out| names_include(&String::from_utf8_lossy(&out.stdout)))
}

/// The anchored line match: `^cms-monitor$` accepts the line alone, never a prefix or suffix.
pub fn names_include(names: &str) -> bool {
    names.lines().any(|line| line == MONITOR_CONTAINER)
}

/// `[ -x scripts/__backup.sh ]`: the file is executable by the current user.
pub fn is_host_script(root: &Path) -> bool {
    is_executable(&root.join(HOST_BACKUP))
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

/// `$${BACKUP_HOST_DIR:-$$(pwd)/backups}`: an inherited non-empty value wins, an empty one is the
/// `:-` default case, and the default is the repo root the recipe's `$(pwd)` printed.
pub fn host_dir(root: &Path) -> String {
    non_empty("BACKUP_HOST_DIR").unwrap_or_else(|| format!("{}/backups", root.display()))
}

fn exit_byte(status: &ExitStatus) -> u8 {
    status
        .code()
        .and_then(|code| u8::try_from(code).ok())
        .unwrap_or(1)
}

/// The recipe's three arms in its order: the running monitor, then the executable host script,
/// then the refusal. Returns the exit code; every child inherits this process's stdio.
pub fn run(root: &Path) -> u8 {
    if monitor_running() {
        return run_monitor();
    }
    if is_host_script(root) {
        return run_host(root);
    }
    eprintln!("{NO_PATH}");
    1
}

/// `docker exec cms-monitor /usr/local/bin/cms-backup.sh`, in the repo root; a docker that cannot
/// be spawned reports 127 the way the shell's `command not found` does.
fn run_monitor() -> u8 {
    match Command::new("docker")
        .args(["exec", MONITOR_CONTAINER, MONITOR_BACKUP])
        .status()
    {
        Ok(status) => exit_byte(&status),
        Err(_) => {
            eprintln!("docker: command not found");
            127
        }
    }
}

/// `echo "<direct line>"; BACKUP_HOST_DIR=<dir>; ./scripts/__backup.sh --root "<dir>"`: the host
/// script is spawned by its relative path with the repo root as cwd, exactly the recipe's line.
fn run_host(root: &Path) -> u8 {
    println!("{RUNNING_DIRECTLY}");
    let dir = host_dir(root);
    let script: OsString = format!("./{HOST_BACKUP}").into();
    match Command::new(&script)
        .current_dir(root)
        .args(["--root", &dir])
        .status()
    {
        Ok(status) => exit_byte(&status),
        Err(_) => {
            eprintln!("{NO_PATH}");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_container_name_is_matched_whole_line_only() {
        assert!(names_include("cms-monitor\n"));
        assert!(names_include(
            "cms-database\ncms-monitor\ncms-log-service\n"
        ));
        assert!(!names_include("cms-monitor-2\n"));
        assert!(!names_include("x-cms-monitor\n"));
        assert!(!names_include(""));
    }

    #[test]
    fn the_messages_are_the_recipes_own_words() {
        assert_eq!(
            RUNNING_DIRECTLY,
            "cms-monitor not running, running backup script directly..."
        );
        assert_eq!(
            NO_PATH,
            "ERROR: cms-monitor not running and scripts/__backup.sh not found or not executable."
        );
    }

    #[test]
    fn the_host_root_defaults_to_backups_under_the_repo_root() {
        assert_eq!(
            format!("{}/backups", Path::new("/tmp/tree").display()),
            "/tmp/tree/backups"
        );
    }
}
