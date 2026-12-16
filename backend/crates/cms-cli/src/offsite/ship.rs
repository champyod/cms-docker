//! `ship_archive` — encrypt, verify, transfer one archive; 0 only if it landed — and the stage
//! directory the ciphertext waits in (700, under `${TMPDIR:-/tmp}/cms-offsite.XXXXXX`, removed on
//! exit and per archive once the rsync succeeded).

use std::path::{Path, PathBuf};
use std::process::Command;

use super::{Run, basename, gpg, warn};
use crate::offsite_text as t;

/// The stage directory `make_stage_dir` creates: one per run, removed when it goes out of scope,
/// the way the script's `trap cleanup_stage EXIT` did.
pub struct Stage {
    dir: Option<PathBuf>,
}

impl Stage {
    pub fn new() -> Self {
        Self { dir: None }
    }

    /// `STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/cms-offsite.XXXXXX")"; chmod 700`.
    fn make(&mut self) -> Option<&Path> {
        if self.dir.is_none() {
            let base = std::env::var("TMPDIR")
                .ok()
                .filter(|v| !v.is_empty())
                .unwrap_or_else(|| "/tmp".to_owned());
            let dir = unique_dir(&PathBuf::from(base), "cms-offsite.")?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
            }
            self.dir = Some(dir);
        }
        self.dir.as_deref()
    }
}

impl Drop for Stage {
    fn drop(&mut self) {
        if let Some(dir) = &self.dir {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// `mktemp -d <base>/<prefix>XXXXXX`: create the first name that does not exist yet.
fn unique_dir(base: &Path, prefix: &str) -> Option<PathBuf> {
    let seed = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    for attempt in 0..1000u64 {
        let name = format!("{prefix}{:06x}", (seed.wrapping_mul(2654435761) ^ attempt) % 0x100_0000);
        let candidate = base.join(name);
        if std::fs::create_dir(&candidate).is_ok() {
            return Some(candidate);
        }
    }
    None
}

/// `ship_archive <archive>`: 0 only when the archive reached `${NODE}:${REMOTE_DIR}/`.
pub fn ship_archive(run: &Run, stage: &mut Stage, src: &str) -> bool {
    let base = basename(Path::new(src));
    let mut transfer = src.to_owned();
    let mut shipped_name = base.clone();

    if run.encrypt {
        let Some(stage_dir) = stage.make().map(|d| d.to_path_buf()) else {
            warn(&format!("{}{}{}", t::ENCRYPT_FAILED_PREFIX, base, t::ENCRYPT_FAILED_SUFFIX));
            return false;
        };
        let cipher = stage_dir.join(format!("{base}.gpg"));
        transfer = cipher.to_string_lossy().into_owned();
        shipped_name = format!("{base}.gpg");
        if !gpg::encrypt_archive(&run.key, Path::new(src), &cipher) {
            warn(&format!("{}{}{}", t::ENCRYPT_FAILED_PREFIX, base, t::ENCRYPT_FAILED_SUFFIX));
            return false;
        }
        if !gpg::verify_encrypted(&run.key, Path::new(src), &cipher) {
            warn(&format!("{}{}{}", t::REFUSE_SEND_PREFIX, base, t::REFUSE_SEND_SUFFIX));
            return false;
        }
    }

    let status = Command::new("rsync")
        .arg("-avz")
        .arg("--")
        .arg(&transfer)
        .arg(run.dest_slash())
        .status();
    let code = match status {
        Ok(s) => s.code().unwrap_or(1),
        Err(_) => 127,
    };
    if code != 0 {
        warn(&format!(
            "{}{}{}{} (status {code})",
            t::RSYNC_FAILED_PREFIX,
            shipped_name,
            t::RSYNC_FAILED_MID,
            run.dest_slash()
        ));
        return false;
    }
    if run.encrypt {
        let _ = std::fs::remove_file(&transfer);
    }
    true
}
