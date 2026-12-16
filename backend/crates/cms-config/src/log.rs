//! The sync's own log lines: `[INFO]` and `[WARN]` on stdout and stderr exactly as `__lib/common.sh`
//! prints them, so the binary's answer can be compared byte for byte with the script's.

pub fn info(line: &str) {
    println!("[INFO] {line}");
}

pub fn warn(line: &str) {
    eprintln!("[WARN] {line}");
}

pub fn error(line: &str) {
    eprintln!("[ERROR] {line}");
}

/// `log_die`: the `[FAIL]` line on stderr, then the exit code the caller named.
pub fn die(line: &str, code: u8) -> u8 {
    eprintln!("[FAIL] {line}");
    code
}
