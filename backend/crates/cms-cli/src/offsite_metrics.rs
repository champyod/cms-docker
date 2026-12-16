//! `scripts/__lib/common.sh`'s backup metrics side — `backup_metrics_dir`, `record_offsite_ship` and
//! `publish_backup_metrics` — in Rust. The textfile and the state file are the observable output a
//! scrape reads, so every line is the shell's line and the write is the same mkdir + mktemp + 0644 +
//! rename, which is what makes the two writers produce the same bytes for the same tree.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const BACKUP_METRICS_FILE: &str = "cms_backup.prom";
pub const BACKUP_METRICS_SUCCESS_FILE: &str = "last-backup-success";
pub const BACKUP_METRICS_OFFSITE_FILE: &str = "offsite-last-ship.env";
pub const BACKUP_METRICS_STALE_DEFAULT_HOURS: u64 = 26;

pub fn backup_metrics_dir(root: &str) -> String {
    format!("{}/metrics", root.trim_end_matches('/'))
}

fn epoch() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// `_metrics_state_read <file> <KEY>`: the text after the first `=` of the line that starts `KEY=`.
fn state_read(file: &Path, key: &str) -> Option<String> {
    let text = std::fs::read_to_string(file).ok()?;
    text.lines().find_map(|line| {
        let rest = line.strip_prefix(key)?.strip_prefix('=')?;
        Some(rest.to_owned())
    })
}

fn state_u64(file: &Path, key: &str) -> u64 {
    state_read(file, key).and_then(|v| v.parse().ok()).unwrap_or(0)
}

/// `_metrics_write <file> <line>...`: mkdir -p, a temp in the same dir, `printf '%s\n'`, chmod 644,
/// rename over the target.
fn metrics_write(file: &Path, lines: &[String]) -> bool {
    let Some(dir) = file.parent() else {
        return false;
    };
    if std::fs::create_dir_all(dir).is_err() {
        return false;
    }
    let stem = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp_path = unique_temp(dir, &format!(".{stem}."));
    let mut body = String::new();
    for line in lines {
        body.push_str(line);
        body.push('\n');
    }
    if std::fs::write(&tmp_path, body.as_bytes()).is_err() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o644));
    }
    if std::fs::rename(&tmp_path, file).is_err() {
        let _ = std::fs::remove_file(&tmp_path);
        return false;
    }
    true
}

/// `mktemp "${dir}/.<name>.XXXXXX"`: a random suffix, created exclusively so two writers never share
/// a temp file.
fn unique_temp(dir: &Path, prefix: &str) -> PathBuf {
    let seed = epoch();
    for attempt in 0..1000u64 {
        let candidate = dir.join(format!("{prefix}{:06x}", (seed.wrapping_mul(2654435761) ^ attempt) % 0xffffff));
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(_) => return candidate,
            Err(_) => continue,
        }
    }
    dir.join(format!("{prefix}fallback"))
}

/// `record_offsite_ship <backup_root> <epoch> <encrypted 0|1> <archives> <destination>`: the four
/// state lines, refused when a field is not the shape the shell checked.
pub fn record_offsite_ship(root: &str, epoch: &str, encrypted: &str, archives: &str, destination: &str) -> bool {
    if !epoch.chars().all(|c| c.is_ascii_digit()) || epoch.is_empty() {
        return false;
    }
    if encrypted != "0" && encrypted != "1" {
        return false;
    }
    if !archives.chars().all(|c| c.is_ascii_digit()) || archives.is_empty() {
        return false;
    }
    let destination = if destination.is_empty() { "unknown" } else { destination };
    let dir = backup_metrics_dir(root);
    let lines = vec![
        format!("OFFSITE_LAST_SHIP_EPOCH={epoch}"),
        format!("OFFSITE_LAST_SHIP_ENCRYPTED={encrypted}"),
        format!("OFFSITE_LAST_SHIP_ARCHIVES={archives}"),
        format!("OFFSITE_LAST_SHIP_DESTINATION={destination}"),
    ];
    metrics_write(&Path::new(&dir).join(BACKUP_METRICS_OFFSITE_FILE), &lines)
}

/// `publish_backup_metrics <backup_root>` (no `last_run_exit_code`): the textfile rewritten from what
/// is on disk now. Timestamps that depend on the clock are read once, the way the shell reads `date
/// +%s` once.
pub fn publish_backup_metrics(root: &str) -> bool {
    let dir = backup_metrics_dir(root);
    let file = Path::new(&dir).join(BACKUP_METRICS_FILE);
    let now = epoch();
    let stale_after = std::env::var("BACKUP_STALE_HOURS")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(BACKUP_METRICS_STALE_DEFAULT_HOURS);

    let newest_dump = newest_cmsdb_dump(root.trim_end_matches('/'));
    let dump_epoch = newest_dump.as_ref().map(|p| mtime(p)).unwrap_or(0);
    let mut success_epoch = state_u64(&Path::new(&dir).join(BACKUP_METRICS_SUCCESS_FILE), "LAST_BACKUP_SUCCESS_EPOCH");
    if dump_epoch == 0 {
        success_epoch = 0;
    }
    let is_stale = success_epoch == 0
        || (now > success_epoch && (now - success_epoch) > stale_after * 3600);
    let stale = if is_stale { 1 } else { 0 };

    let mut lines: Vec<String> = vec![
        "# HELP cms_backup_last_success_timestamp_seconds Unix time of the newest backup run that reported success; 0 means no run has ever recorded one.".into(),
        "# TYPE cms_backup_last_success_timestamp_seconds gauge".into(),
        format!("cms_backup_last_success_timestamp_seconds {success_epoch}"),
        "# HELP cms_backup_last_success_age_seconds Age of that run in seconds as of the moment this file was written; without a recorded success it is the whole age of the box.".into(),
        "# TYPE cms_backup_last_success_age_seconds gauge".into(),
        format!("cms_backup_last_success_age_seconds {}", now.saturating_sub(success_epoch)),
        "# HELP cms_backup_stale 1 when the newest proven backup is older than BACKUP_STALE_HOURS or no backup has ever been proven.".into(),
        "# TYPE cms_backup_stale gauge".into(),
        format!("cms_backup_stale {stale}"),
        "# HELP cms_backup_newest_dump_timestamp_seconds Unix time of the newest cmsdb-*.dump on disk, whatever run wrote it; 0 means there is none.".into(),
        "# TYPE cms_backup_newest_dump_timestamp_seconds gauge".into(),
        format!("cms_backup_newest_dump_timestamp_seconds {dump_epoch}"),
    ];

    let offsite_file = Path::new(&dir).join(BACKUP_METRICS_OFFSITE_FILE);
    if offsite_file.is_file() {
        let offsite_epoch = state_u64(&offsite_file, "OFFSITE_LAST_SHIP_EPOCH");
        let offsite_age = now.saturating_sub(offsite_epoch);
        let offsite_stale = if offsite_epoch == 0 || offsite_age > stale_after * 3600 { 1 } else { 0 };
        let encrypted = state_read(&offsite_file, "OFFSITE_LAST_SHIP_ENCRYPTED").unwrap_or_default();
        let archives = state_read(&offsite_file, "OFFSITE_LAST_SHIP_ARCHIVES").unwrap_or_default();
        lines.extend([
            "# HELP cms_offsite_last_ship_timestamp_seconds Unix time of the newest offsite sync that reported success; 0 means one has never succeeded.".into(),
            "# TYPE cms_offsite_last_ship_timestamp_seconds gauge".into(),
            format!("cms_offsite_last_ship_timestamp_seconds {offsite_epoch}"),
            "# HELP cms_offsite_last_ship_age_seconds Age of that sync in seconds as of the moment this file was written.".into(),
            "# TYPE cms_offsite_last_ship_age_seconds gauge".into(),
            format!("cms_offsite_last_ship_age_seconds {offsite_age}"),
            "# HELP cms_offsite_stale 1 when the newest offsite copy is older than BACKUP_STALE_HOURS.".into(),
            "# TYPE cms_offsite_stale gauge".into(),
            format!("cms_offsite_stale {offsite_stale}"),
            "# HELP cms_offsite_last_ship_encrypted 1 when the newest offsite copy was encrypted before transfer, 0 when it was shipped in the clear.".into(),
            "# TYPE cms_offsite_last_ship_encrypted gauge".into(),
            format!("cms_offsite_last_ship_encrypted {encrypted}"),
            "# HELP cms_offsite_last_ship_archives Number of archives in the newest offsite sync.".into(),
            "# TYPE cms_offsite_last_ship_archives gauge".into(),
            format!("cms_offsite_last_ship_archives {archives}"),
        ]);
    }

    lines.extend([
        "# HELP cms_backup_metrics_written_timestamp_seconds Unix time this file was written; if it stops advancing nothing is publishing backup ages any more.".into(),
        "# TYPE cms_backup_metrics_written_timestamp_seconds gauge".into(),
        format!("cms_backup_metrics_written_timestamp_seconds {now}"),
    ]);
    metrics_write(&file, &lines)
}

/// `ls -1t "${root%/}/db"/cmsdb-*.dump | head -n 1`: the newest dump by mtime.
fn newest_cmsdb_dump(root: &str) -> Option<PathBuf> {
    newest_matching(&Path::new(root).join("db"), "cmsdb-", ".dump")
}

/// `ls -1t "BACKUP_DIR"/*.tar.gz`: every `*.tar.gz` directly in the backup dir, newest mtime first
/// (a tie falls to the name; `ls -1t` falls to the directory order — an approximation).
pub fn tar_gz_by_mtime(dir: &str) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<(u64, String, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.ends_with(".tar.gz") {
                return None;
            }
            let path = entry.path();
            let m = mtime(&path);
            Some((m, name, path))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    found.into_iter().map(|(_, _, path)| path).collect()
}

/// The newest file in `dir` named `<prefix>*<suffix>` by mtime (a tie falls to the name, where `ls
/// -1t` falls to the directory order).
pub fn newest_matching(dir: &Path, prefix: &str, suffix: &str) -> Option<PathBuf> {
    let mut best: Option<(u64, String, PathBuf)> = None;
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with(prefix) || !name.ends_with(suffix) {
            continue;
        }
        let mtime = mtime(&entry.path());
        let key_better = match &best {
            None => true,
            Some((best_mtime, best_name, _)) => {
                mtime > *best_mtime || (mtime == *best_mtime && name < *best_name)
            }
        };
        if key_better {
            best = Some((mtime, name, entry.path()));
        }
    }
    best.map(|(_, _, path)| path)
}

fn mtime(path: &Path) -> u64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_metrics_dir_trims_a_trailing_slash() {
        assert_eq!(backup_metrics_dir("/srv/backups/"), "/srv/backups/metrics");
        assert_eq!(backup_metrics_dir("/srv/backups"), "/srv/backups/metrics");
    }
}
