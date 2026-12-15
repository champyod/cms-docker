use std::fs::File;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// LogService's layout: one file per service named by its start epoch, under `<log_dir>/cms`,
/// with `last.log` pointing at the current one.
pub struct EpochLog {
    file: File,
    path: PathBuf,
}

impl EpochLog {
    pub fn open(log_dir: &Path, epoch_seconds: u64) -> io::Result<Self> {
        let directory = log_dir.join("cms");
        std::fs::create_dir_all(&directory)?;
        let path = directory.join(format!("{epoch_seconds}.log"));
        let file = File::create(&path)?;
        let last = directory.join("last.log");
        let _ = std::fs::remove_file(&last);
        #[cfg(unix)]
        let _ = std::os::unix::fs::symlink(format!("{epoch_seconds}.log"), &last);
        Ok(Self { file, path })
    }

    pub fn open_now(log_dir: &Path) -> io::Result<Self> {
        Self::open(log_dir, epoch_of(SystemTime::now()))
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn write_line(&mut self, line: &str) -> io::Result<()> {
        writeln!(self.file, "{line}")?;
        self.file.flush()
    }
}

fn epoch_of(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0)
}
