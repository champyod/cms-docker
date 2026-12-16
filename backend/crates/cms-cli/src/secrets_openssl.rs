//! The `openssl` calls `__secrets-rotate.sh --generate` makes, in the script's own argv, and the
//! pipeline filters it puts on their output (`tr -dc 'a-zA-Z0-9' | head -c N`).

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// `$(openssl …)`: a failing or missing openssl prints nothing and the `$( … || true)` shapes keep
/// going. Callers that the script writes without `|| true` check `on_path` first and stop.
pub fn run(root: &Path, args: &[&str]) -> String {
    let output = Command::new("openssl")
        .args(args)
        .current_dir(root)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output();
    match output {
        Ok(output) if output.status.success() => String::from_utf8_lossy(&output.stdout).into_owned(),
        _ => String::new(),
    }
}

/// `$(openssl rand -hex 32)`: the command substitution's own trailing-newline strip.
pub fn hex32(root: &Path) -> String {
    strip_newlines(&run(root, &["rand", "-hex", "32"])).to_owned()
}

/// `$(openssl rand -base64 N | tr -dc 'a-zA-Z0-9' | head -c LEN)`: the pipeline's own filter.
pub fn filtered(root: &Path, args: &[&str], take: usize) -> String {
    let kept: String = run(root, args)
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    strip_newlines(&kept).chars().take(take).collect()
}

/// `$(openssl passwd -apr1 "$funnel_pass" 2>/dev/null || true)`, taken only when `command -v openssl`
/// found one.
pub fn htpasswd(root: &Path, funnel_pass: &str) -> String {
    if !on_path("openssl") {
        return String::new();
    }
    strip_newlines(&run(root, &["passwd", "-apr1", funnel_pass])).to_owned()
}

/// `command -v openssl`: the search `execvp` runs, in `PATH` order, an empty entry being the cwd as
/// POSIX reads it. A file that exists but cannot be executed is found, as `command -v` finds it.
pub fn on_path(program: &str) -> bool {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let path = std::env::var_os("PATH").unwrap_or_default();
    path.to_string_lossy()
        .split(':')
        .map(|dir| match dir {
            "" => cwd.join(program),
            other => Path::new(other).join(program),
        })
        .any(|candidate| candidate.is_file())
}

fn strip_newlines(text: &str) -> &str {
    text.trim_end_matches('\n')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_filter_keeps_alphanumerics_and_takes_the_length_the_script_takes() {
        let kept: String = "ab-=+cd/12\n".chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        assert_eq!(strip_newlines(&kept), "abcd12");
        assert_eq!(strip_newlines("abc\n\n"), "abc");
        assert_eq!(strip_newlines("ab\ncd"), "ab\ncd");
    }
}
