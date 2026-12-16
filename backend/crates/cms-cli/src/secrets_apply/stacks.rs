//! The four stack restarts (`make core|admin|contest|contest`, stderr discarded, the proxy's
//! failure swallowed) and `_check_remote_worker_ref`, the remote-worker warning block `--apply`
//! prints before its closing line.

use std::fs;
use std::path::Path;
use std::process::{Command, Stdio};

use super::Sink;

/// The four stacks the script restarts, and the warning each failure prints (empty: none printed).
pub const MAKES: [(&str, &str); 4] = [
    ("core", "core stack restart failed"),
    ("admin", "admin stack restart failed"),
    ("contest", "contest stack restart failed"),
    ("contest", ""),
];
pub(super) const MAKE_LABELS: [&str; 4] = [
    "Restarting core stack...",
    "Restarting admin stack...",
    "Restarting contest stack...",
    "Restarting contest proxy...",
];

/// `make core 2>/dev/null || log_warn …` and its three siblings: `make`'s stdout is inherited and
/// its stderr is discarded; the proxy's second `make contest` prints no warning on failure.
pub(super) fn restart_stacks(root: &Path, sink: &mut Sink) {
    for ((target, warning), label) in MAKES.iter().zip(MAKE_LABELS) {
        sink.info(label);
        let status = Command::new("make")
            .arg(target)
            .current_dir(root)
            .stderr(Stdio::null())
            .stdout(Stdio::inherit())
            .status();
        if !status.is_ok_and(|status| status.success()) && !warning.is_empty() {
            sink.warn(warning);
        }
    }
}

/// `_check_remote_worker_ref`: every `.env` registry entry whose host is not this box, warned in
/// `sort -u` order, then the push reminder or the safe-to-rotate line. The awk keeps the value text
/// after its first `=` and `cut -d: -f1` takes the host before the first `:`.
pub(super) fn remote_worker_ref(root: &Path, sink: &mut Sink) {
    sink.blank();
    sink.info("Remote worker RPC check");
    let env = fs::read_to_string(root.join(".env")).unwrap_or_default();
    let mut hosts: Vec<String> = Vec::new();
    for line in env.lines() {
        let Some((name, value)) = line.split_once('=') else {
            continue;
        };
        let Some(suffix) = name.strip_prefix("WORKER_") else {
            continue;
        };
        if suffix.is_empty() || !suffix.bytes().all(|byte| byte.is_ascii_digit()) {
            continue;
        }
        let host = value.split(':').next().unwrap_or("");
        if host.is_empty() || host == "0.0.0.0" || host == "localhost" || host.starts_with("127.") {
            continue;
        }
        hosts.push(host.to_owned());
    }
    hosts.sort();
    hosts.dedup();
    for host in &hosts {
        sink.raw_err(&format!(
            "[WARN]   fleet references remote {host} — push new secrets or RPC breaks\n"
        ));
    }
    if hosts.is_empty() {
        sink.raw_out("[INFO]   No remote worker references found — rotation is safe\n");
    } else {
        sink.raw_err("[WARN]   After rotation, push to each remote: --push user@host:/remote/repo/path (repeatable)\n");
    }
}
