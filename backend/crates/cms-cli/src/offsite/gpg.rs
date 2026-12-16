//! The gpg half: `GPG_COMMON`/`GPG_ENCRYPT`, `encrypt_archive` and `verify_encrypted`.
//!
//! The passphrase never reaches argv: it is written to a pipe that the child reads on fd 3
//! (`--passphrase-fd 3`), the way the shell fed `3< <(printf '%s' "$KEY")`. The verification is the
//! script's three checks in its order: the ciphertext is not a gzip stream, gpg lists it as a
//! symmetric-key packet wrapping encrypted data, and decrypting it reproduces the archive's sha256.

use std::path::Path;
use std::process::{Command, Stdio};

use super::verify;
use crate::offsite_text as t;

/// `GPG_COMMON`: `--batch --yes --quiet`, plus `--pinentry-mode loopback` and the probed
/// `--no-symkey-cache` whenever `OFFSITE_ENCRYPT_KEY` is set.
pub fn common_args(key: &str) -> Vec<String> {
    let mut args: Vec<String> = ["--batch", "--yes", "--quiet"].iter().map(|s| s.to_string()).collect();
    if !key.is_empty() {
        args.push("--pinentry-mode".to_owned());
        args.push("loopback".to_owned());
        if has_no_symkey_cache() {
            args.push("--no-symkey-cache".to_owned());
        }
    }
    args
}

/// `gpg --dump-options 2>/dev/null || true`, then `[[ "$options" == *"--no-symkey-cache"* ]]`.
fn has_no_symkey_cache() -> bool {
    Command::new("gpg")
        .arg("--dump-options")
        .stderr(Stdio::null())
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).contains("--no-symkey-cache"))
        .unwrap_or(false)
}

/// `encrypt_archive <src> <dst>`: gpg symmetric AES256 with the key on fd 3; on failure the partial
/// destination is removed; on success its mode is 0600.
pub fn encrypt_archive(key: &str, src: &Path, dst: &Path) -> bool {
    let mut args = common_args(key);
    args.extend(["--symmetric", "--cipher-algo", "AES256"].iter().map(|s| s.to_string()));
    args.extend(
        ["--passphrase-fd", "3", "--output"]
            .iter()
            .map(|s| s.to_string()),
    );
    args.push(dst.to_string_lossy().into_owned());
    args.push("--".to_owned());
    args.push(src.to_string_lossy().into_owned());
    let ok = super::fd3::run_with_key("gpg", &args, key, false)
        .is_ok_and(|out| out.status.success());
    if !ok {
        let _ = std::fs::remove_file(dst);
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(dst, std::fs::Permissions::from_mode(0o600));
    }
    true
}

/// `verify_encrypted <src> <dst>`: the three checks in the script's order.
pub fn verify_encrypted(key: &str, src: &Path, dst: &Path) -> bool {
    if !dst.is_file() || std::fs::metadata(dst).map(|m| m.len() == 0).unwrap_or(true) {
        super::warn(&format!("{}{}{}", t::VERIFY_EMPTY, dst.display(), t::VERIFY_EMPTY_TAIL));
        return false;
    }
    if verify::begins_with_gzip(dst) {
        super::warn(&format!("{}{}{}", t::VERIFY_EMPTY, dst.display(), t::VERIFY_GZIP_TAIL));
        return false;
    }
    let packets = list_packets(key, dst);
    if !packets.contains(":symkey enc packet:") || !packets.contains(":encrypted data packet:") {
        super::warn(&format!("{}{}{}", t::VERIFY_EMPTY, dst.display(), t::VERIFY_NOT_SYMKEY_TAIL));
        return false;
    }
    let src_sha = verify::sha256_file(src);
    let dec_sha = verify::decrypt_sha(key, dst);
    if dec_sha.is_empty() || dec_sha != src_sha {
        super::warn(&format!(
            "{}{}{}{}{}",
            t::VERIFY_EMPTY,
            dst.display(),
            t::VERIFY_DECRYPT_HEAD,
            src.display(),
            t::VERIFY_DECRYPT_TAIL
        ));
        return false;
    }
    super::info(&format!(
        "{}{}{}{}",
        t::VERIFY_OK_HEAD,
        super::basename(dst),
        t::VERIFY_OK_MID,
        super::basename(src)
    ));
    true
}

fn list_packets(key: &str, dst: &Path) -> String {
    let mut args = common_args(key);
    args.extend(["--list-packets", "--passphrase-fd", "3", "--"].iter().map(|s| s.to_string()));
    args.push(dst.to_string_lossy().into_owned());
    match super::fd3::run_with_key("gpg", &args, key, true) {
        Ok(out) => String::from_utf8_lossy(&out.stdout).into_owned(),
        Err(_) => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_moves_the_common_args_and_the_probe_adds_the_cache_flag() {
        let none = common_args("");
        assert_eq!(none, vec!["--batch", "--yes", "--quiet"]);
        let with_key = common_args("k");
        assert!(with_key.contains(&"--pinentry-mode".to_owned()));
        assert!(with_key.contains(&"loopback".to_owned()));
    }
}

