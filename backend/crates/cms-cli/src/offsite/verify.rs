//! `verify_encrypted`'s byte-level checks: the gzip magic, and the sha256 of a file or of gpg's
//! decrypted stdout — the script's `od -An -tx1 -N2 | tr -d ' \n'` and `sha256sum | awk '{print $1}'`.

use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};

use super::gpg::common_args;

/// `od -An -tx1 -N2 -- <dst> | tr -d ' \n'` == `1f8b`.
pub fn begins_with_gzip(path: &Path) -> bool {
    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut head = [0u8; 2];
    file.read_exact(&mut head).is_ok() && head == [0x1f, 0x8b]
}

/// `sha256sum -- <src> | awk '{print $1}'`, empty when the file cannot be read or hashed.
pub fn sha256_file(path: &Path) -> String {
    let Ok(bytes) = std::fs::read(path) else {
        return String::new();
    };
    sha256_stdin(&bytes)
}

/// `gpg <common> --decrypt --passphrase-fd 3 -- <dst> | sha256sum | awk '{print $1}'`; a failed
/// gpg leaves an empty digest (`dec_sha=""` on the right of `||`).
pub fn decrypt_sha(key: &str, dst: &Path) -> String {
    let mut args = common_args(key);
    args.extend(["--decrypt", "--passphrase-fd", "3", "--"].iter().map(|s| s.to_string()));
    args.push(dst.to_string_lossy().into_owned());
    match super::fd3::run_with_key("gpg", &args, key, true) {
        Ok(out) if out.status.success() => sha256_stdin(&out.stdout),
        _ => String::new(),
    }
}

/// The system `sha256sum` the script piped into — the same tool, so the hex is the same.
fn sha256_stdin(bytes: &[u8]) -> String {
    let Ok(mut child) = Command::new("sha256sum")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return String::new();
    };
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(bytes);
    }
    match child.wait_with_output() {
        Ok(out) if out.status.success() => {
            let line = String::from_utf8_lossy(&out.stdout);
            line.split_whitespace().next().unwrap_or("").to_owned()
        }
        _ => String::new(),
    }
}
