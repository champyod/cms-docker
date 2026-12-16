//! The helper-container and volume-mountpoint fallback of `sync_ranking_logo`: the alpine copy into
//! the `cms-ranking-data` volume, then the mountpoint copy when the helper could not run.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::log;
use crate::logo::{Settings, quiet};

const VOLUME: &str = "cms-ranking-data";
const ALLOWED: [&str; 4] = ["png", "jpg", "gif", "bmp"];

pub fn fallback(settings: &Settings) {
    let info = Command::new("docker")
        .arg("info")
        .status()
        .is_ok_and(|status| status.success());
    let dest_name = format!("logo.{}", settings.ext);
    if !info {
        log::warn("Docker daemon not reachable — logo staged, will sync when docker available");
        return;
    }
    let _ = quiet(["volume", "create", VOLUME].iter().copied());
    let src_path = PathBuf::from(&settings.src);
    let src_dir = src_path
        .parent()
        .map(|p| p.display().to_string())
        .unwrap_or_default();
    let src_base = src_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if helper_copy(&src_dir, &src_base, &dest_name) {
        log::info(&format!(
            "Logo synced via helper container to volume {VOLUME}:/data/{dest_name} (old logo.* cleaned)"
        ));
        return;
    }
    let mp = mountpoint();
    let mp_path = Path::new(&mp);
    if mp.is_empty() || !mp_path.is_dir() || !writable(mp_path) {
        log::warn(
            "Helper container copy failed — run 'docker compose up -d ranking-web-server' will still see logo on next start if volume persists",
        );
        return;
    }
    for ext in ALLOWED {
        let _ = fs::remove_file(mp_path.join(format!("logo.{ext}")));
    }
    let target = mp_path.join(&dest_name);
    if fs::copy(&settings.src, &target).is_ok() {
        let _ = Command::new("chmod")
            .args(["644", &target.display().to_string()])
            .status();
    }
    log::info(&format!(
        "Logo synced via volume mountpoint {mp}/{dest_name} (helper fallback)"
    ));
}

fn helper_copy(src_dir: &str, src_base: &str, dest_name: &str) -> bool {
    let script = format!(
        "rm -f /data/logo.png /data/logo.jpg /data/logo.gif /data/logo.bmp 2>/dev/null; cp /src/{src_base} /data/{dest_name} && chmod 644 /data/{dest_name} && ls -lh /data/{dest_name}"
    );
    let mount = format!("{VOLUME}:/data");
    let bind = format!("{src_dir}:/src:ro");
    quiet(
        [
            "run", "--rm", "-v", &mount, "-v", &bind, "alpine", "sh", "-c", &script,
        ]
        .iter()
        .copied(),
    )
}

fn mountpoint() -> String {
    Command::new("docker")
        .args(["volume", "inspect", VOLUME, "--format", "{{.Mountpoint}}"])
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string())
        .unwrap_or_default()
}

fn writable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path)
        .map(|meta| meta.permissions().mode() & 0o200 != 0)
        .unwrap_or(false)
}
