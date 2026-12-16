//! `--push`: `scripts/__lib/worker_secrets.sh`'s `push_worker_secrets "$target" ""` for each
//! target, with the fragment from `secrets_fragment` and the lib's `mktemp`/`scp -q`/`ssh -q` argv.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::{Request, Sink};
use crate::secrets_fragment;

/// `for target in "${PUSH_TARGETS[@]}"; do push_worker_secrets "$target" "" || log_warn …` when the
/// lib was sourced; a target the push refuses warns and the loop goes on to the next.
pub(super) fn push_targets(request: &Request, sink: &mut Sink) {
    if request.push.is_empty() || !request.push_lib {
        return;
    }
    for target in &request.push {
        if !push_worker_secrets(&request.root, target, sink) {
            sink.warn(&format!(
                "push to {target} failed — update it manually before restarting"
            ));
        }
    }
}

/// `scripts/__lib/worker_secrets.sh`'s `push_worker_secrets "$target" ""`: the empty repo path is
/// the script's own argument, and the ssh command string keeps its `cd '' && python3 - …` (the
/// remote refuses it), so the call fails where the script's call failed. `mktemp`, `scp -q` and
/// `ssh -q` are spawned with the lib's argv; the fragment comes from `secrets_fragment`.
fn push_worker_secrets(root: &Path, target: &str, sink: &mut Sink) -> bool {
    let userhost = target.split(':').next().unwrap_or(target);
    let fragment_path = match mktemp(root) {
        Ok(path) => path,
        Err(_) => return false,
    };
    let env_text = fs::read_to_string(root.join(".env")).unwrap_or_default();
    let fragment = secrets_fragment::build_secrets_fragment(&env_text);
    if fs::write(&fragment_path, &fragment).is_err() {
        return false;
    }
    if fragment.is_empty() {
        let _ = fs::remove_file(&fragment_path);
        sink.warn("no shared secrets in .env — nothing to push");
        return true;
    }
    let remote = format!("{userhost}:/tmp/cms-worker-secrets.env");
    let copied = Command::new("scp")
        .args(["-q"])
        .arg(&fragment_path)
        .arg(&remote)
        .status();
    let _ = fs::remove_file(&fragment_path);
    if !copied.is_ok_and(|status| status.success()) {
        return false;
    }
    let script = format!(
        "cd '' && python3 - /tmp/cms-worker-secrets.env <<'PYEOF'\n{MERGE_PY}\nPYEOF\n./cms config sync --no-secrets"
    );
    let merged = Command::new("ssh").args(["-q", userhost, &script]).status();
    if !merged.is_ok_and(|status| status.success()) {
        return false;
    }
    sink.info(&format!("secrets pushed to {target} and re-synced"));
    true
}

/// The heredoc body `push_worker_secrets` gives the remote `python3 -`: the same text, line for line.
const MERGE_PY: &str = "import sys\nfrom pathlib import Path\nfrag = Path(sys.argv[1]).read_text().splitlines()\ntoml = Path('config.toml')\ntext = toml.read_text() if toml.exists() else '[worker]\\n'\nvals = {}\nfor line in frag:\n    if '=' in line:\n        k, v = line.split('=', 1)\n        vals[k.strip()] = v.strip()\nlines = text.splitlines()\nseen = set()\nout = []\nfor line in lines:\n    s = line.strip()\n    key = s.split('=')[0].strip() if '=' in s else ''\n    if key in vals and not s.startswith('#'):\n        out.append(f'{key} = {vals[key]}')\n        seen.add(key)\n    else:\n        out.append(line)\nfor key, val in vals.items():\n    if key not in seen:\n        out.append(f'{key} = {val}')\ntoml.write_text('\\n'.join(out) + '\\n')";

/// `frag="$(mktemp)"`: `mktemp` is spawned so a row that stubs it sees the call; the file it names
/// is the fragment.
fn mktemp(root: &Path) -> std::io::Result<PathBuf> {
    let output = Command::new("mktemp").current_dir(root).output()?;
    if !output.status.success() {
        return Err(std::io::Error::other("mktemp failed"));
    }
    let name = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    if name.is_empty() {
        return Err(std::io::Error::other("mktemp named nothing"));
    }
    Ok(PathBuf::from(name))
}
