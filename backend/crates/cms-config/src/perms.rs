//! The three permission helpers from `scripts/__lib/common.sh`, run with the tree's own layout: the
//! backup root handed to the monitor uid, the ranking paths handed to the panel uid, and the
//! generated directory handed to the exposure reconciler.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::Command;

use crate::log;

/// `chmod 600` on a file, silently ignoring a file that is not there.
pub fn chmod_600(path: &Path) {
    if fs::metadata(path).is_ok() {
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
}

/// `uid:gid:mode` of one path, the way the helpers read it with `stat -c '%u %g %a'`.
pub(crate) fn stat(path: &Path) -> Option<(u32, u32, u32)> {
    let meta = fs::symlink_metadata(path).ok()?;
    use std::os::unix::fs::MetadataExt;
    Some((meta.uid(), meta.gid(), meta.mode() & 0o7777))
}

pub(crate) fn env_number(name: &str, fallback: u32) -> u32 {
    std::env::var(name)
        .ok()
        .and_then(|value| value.parse::<u32>().ok())
        .unwrap_or(fallback)
}

pub(crate) fn current_gid() -> u32 {
    Command::new("id")
        .arg("-g")
        .output()
        .ok()
        .and_then(|out| {
            String::from_utf8_lossy(&out.stdout)
                .trim()
                .parse::<u32>()
                .ok()
        })
        .unwrap_or(0)
}

pub(crate) fn is_root() -> bool {
    current_gid_uid() == 0
}

pub(crate) fn current_gid_uid() -> u32 {
    Command::new("id")
        .arg("-u")
        .output()
        .ok()
        .and_then(|out| {
            String::from_utf8_lossy(&out.stdout)
                .trim()
                .parse::<u32>()
                .ok()
        })
        .unwrap_or(1)
}

pub(crate) fn run(args: &[&str]) -> bool {
    Command::new(args[0])
        .args(&args[1..])
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

/// `run_privileged`: the command itself as root, otherwise through passwordless sudo; a missing
/// command or a refused escalation is the caller's warning, never a crash.
pub(crate) fn privileged(args: &[&str]) -> bool {
    if is_root() {
        return run(args);
    }
    let mut command = Command::new("sudo");
    command.arg("-n").args(args);
    command
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

fn announce(path: &Path, before: &str, after: &str, gid: u32) {
    let (before_uid, before_gid, before_mode) = parse_state(before);
    let (after_uid, after_gid, after_mode) = parse_state(after);
    log::info(&format!(
        "backup root repaired for both writers: {}",
        path.display()
    ));
    log::info(&format!(
        "  before: {before_uid}:{before_gid} {before_mode}"
    ));
    log::info(&format!("  after:  {after_uid}:{after_gid} {after_mode}"));
    log::info(&format!(
        "  owner is the monitor uid; the host operator writes through group {gid}, setgid on directories"
    ));
}

fn parse_state(state: &str) -> (u32, u32, u32) {
    let mut parts = state.split_whitespace();
    let uid = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let gid = parts.next().and_then(|v| v.parse().ok()).unwrap_or(0);
    let mode = parts
        .next()
        .and_then(|v| u32::from_str_radix(v, 8).ok())
        .unwrap_or(0);
    (uid, gid, mode)
}

fn dual_writable(state: (u32, u32, u32), container: u32) -> bool {
    let (uid, gid, mode) = state;
    writable_by(uid, gid, mode, container) && (mode >> 3) & 0o7 == 0o7
}

fn writable_by(uid: u32, gid: u32, mode: u32, container: u32) -> bool {
    let owner = (mode >> 6) & 0o7;
    let group = (mode >> 3) & 0o7;
    let other = mode & 0o7;
    (uid == container && matches!(owner, 3 | 7))
        || (gid == container && matches!(group, 3 | 7))
        || matches!(other, 3 | 7)
}

/// `ensure_backup_dir_perms`: a missing root is created, a root both writers already reach returns
/// quietly, and anything else is repaired and read back off the filesystem.
pub fn ensure_backup_dir_perms(root: &Path) -> bool {
    let backup = std::env::var("BACKUP_HOST_DIR")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| root.join("backups"));
    let uid = env_number("DOCKER_UID", 1000);
    if !backup.is_dir() && fs::create_dir_all(&backup).is_err() {
        log::warn(&format!("cannot create backup root: {}", backup.display()));
        return false;
    }
    let Some(before) = stat(&backup) else {
        log::warn(&format!(
            "cannot read ownership of backup root: {}",
            backup.display()
        ));
        return false;
    };
    if dual_writable(before, uid) {
        return true;
    }
    let text = backup.display().to_string();
    let chown = format!("{uid}:{uid}");
    let _ = privileged(&["chown", "-R", &chown, &text]) || run(&["chown", "-R", &chown, &text]);
    let _ = privileged(&[
        "find",
        &text,
        "-type",
        "d",
        "-exec",
        "chmod",
        "g+rwx,g+s",
        "{}",
        "+",
    ]);
    let Some(after) = stat(&backup) else {
        log::warn(&format!(
            "cannot read ownership of backup root: {}",
            backup.display()
        ));
        return false;
    };
    if !dual_writable(after, uid) {
        log::warn(&format!(
            "monitor (uid {uid}) and the host operator cannot both write {text} — run these as a user with sudo:\n    sudo chown -R {uid} {text}\n    sudo find {text} -type d -exec chmod g+rwx,g+s {{}} +"
        ));
        return false;
    }
    announce(
        &backup,
        &format!("{} {} {:o}", before.0, before.1, before.2),
        &format!("{} {} {:o}", after.0, after.1, after.2),
        after.1,
    );
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_three_write_rules_match_the_shell_helper() {
        assert!(writable_by(1000, 100, 0o755, 1000));
        assert!(writable_by(0, 1000, 0o770, 1000));
        assert!(writable_by(0, 0, 0o703, 1000));
        assert!(!writable_by(0, 0, 0o700, 1000));
        assert!(dual_writable((1000, 1000, 0o770), 1000));
        assert!(!dual_writable((1000, 1000, 0o700), 1000));
    }

    #[test]
    fn a_state_line_is_uid_gid_mode() {
        assert_eq!(parse_state("1000 1000 770"), (1000, 1000, 0o770));
        assert_eq!(parse_state("bogus"), (0, 0, 0));
    }
}
