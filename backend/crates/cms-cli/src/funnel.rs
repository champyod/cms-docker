//! `./cms funnel setup|remove|status|passwd <user> [password]`: `scripts/__funnel.sh` answered here.
//! The `.env` funnel ports and the `FUNNEL_ENABLED` switch, the basic-auth file, the tailscale
//! calls (`tailscale` then the privileged form only when the first fails), the openssl hash with
//! the `httpd:alpine` fallback, and the client-identity read of the rendered nginx config — in
//! the script's own order, with the script's own bytes. The two usage lines say `./cms funnel`
//! (the command the operator types) where the script printed its own `$0`.

use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Output, Stdio};

use crate::funnel_script::{
    self as s, ENV_FILE, HTPASSWD, NO_CREDENTIALS, NO_CREDENTIALS_YET, NOT_ENABLED, PASSWORD_SHORT,
    Row, TAILSCALE_MISSING, USAGE_PASSWD, USAGE_VERB,
};

/// Where the `.env`, `config/funnel.htpasswd` and `config/` live: `CMS_REPO_ROOT` (the shim pins
/// it to its own directory), else the directory the binary was started in — the shell `cd`'d to
/// its own repo root, so a run in a throwaway tree reads that tree.
pub fn repo_root() -> PathBuf {
    match std::env::var("CMS_REPO_ROOT") {
        Ok(root) if !root.is_empty() => PathBuf::from(root),
        _ => std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")),
    }
}

/// The entry: `args` is what the operator typed after `funnel` (`["setup"]`, `["passwd", user]`,
/// or empty for `status`). An unknown verb is the script's usage refusal, exit 1.
pub fn run(root: &Path, args: &[String]) -> ExitCode {
    let verb = args.first().map(String::as_str).unwrap_or("status");
    match verb {
        "setup" => cmd_setup(root),
        "remove" => cmd_remove(root),
        "status" => cmd_status(root),
        "passwd" => cmd_passwd(root, args.get(1), args.get(2)),
        _ => die(USAGE_VERB),
    }
}

/// `log_die "<message>"`: `[FAIL] <message>` on stderr, exit 1.
pub fn die(message: &str) -> ExitCode {
    let _ = writeln!(io::stderr(), "[FAIL] {message}");
    ExitCode::from(1)
}

/// `log_info`: `[INFO] <message>` on stdout.
pub fn info(message: &str) {
    println!("[INFO] {message}");
}

/// `log_warn`: `[WARN] <message>` on stderr.
pub fn warn(message: &str) {
    let _ = writeln!(io::stderr(), "[WARN] {message}");
}

/// `env_val FILE KEY`: the first line whose text before the first `=` is exactly `KEY`, the raw
/// value with leading/trailing spaces, tabs and a trailing CR trimmed — this script reads `.env`
/// raw, never through `env_unquote`.
pub fn env_val(root: &Path, key: &str) -> Option<String> {
    let text = std::fs::read_to_string(root.join(ENV_FILE)).ok()?;
    raw_env_value(&text, key)
}

/// The `env_val` read on text: first `KEY=` line wins, value trimmed of `[ \t\r]` at both ends.
pub fn raw_env_value(text: &str, key: &str) -> Option<String> {
    for line in text.split('\n') {
        let Some((name, value)) = line.split_once('=') else {
            continue;
        };
        if name != key {
            continue;
        }
        let trimmed = value.trim_matches(|c: char| c == ' ' || c == '\t' || c == '\r');
        return Some(trimmed.to_owned());
    }
    None
}

/// `funnel_ports`: the two rows, defaults filled in per key (`|| echo 8443` — an empty value is the
/// shell's `:-` default).
pub fn funnel_ports(root: &Path) -> Vec<Row> {
    let default_or = |key: &str, fallback: &str| {
        env_val(root, key)
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| fallback.to_owned())
    };
    vec![
        Row {
            public_port: default_or("FUNNEL_PUBLIC_ADMIN_PORT", "8443"),
            listen: default_or("FUNNEL_PANEL_LISTEN", "8892"),
            label: "admin-panel",
        },
        Row {
            public_port: default_or("FUNNEL_PUBLIC_RANKING_PORT", "10000"),
            listen: default_or("FUNNEL_RANKING_LISTEN", "8893"),
            label: "ranking",
        },
    ]
}

/// `command -v tailscale`: a search of `PATH` for an existing file (the shell's `command -v`
/// also finds a non-executable file; an empty entry is the cwd).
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

/// `require_ready`: the tailscale CLI on PATH, then `FUNNEL_ENABLED=true` in `.env`.
fn require_ready(root: &Path) -> Result<(), ExitCode> {
    if !on_path("tailscale") {
        return Err(die(TAILSCALE_MISSING));
    }
    if env_val(root, "FUNNEL_ENABLED").as_deref() != Some("true") {
        return Err(die(NOT_ENABLED));
    }
    Ok(())
}

/// The htpasswd text when the file carries at least one `user:` line, else `None` (missing,
/// empty or invalid — all three are `ensure_htpasswd`'s refusal).
fn valid_htpasswd(root: &Path) -> Option<String> {
    let text = std::fs::read_to_string(root.join(HTPASSWD)).ok()?;
    if text.is_empty() || !s::has_valid_line(&text) {
        return None;
    }
    Some(text)
}

/// `ensure_htpasswd`: a non-empty file with one `^[a-zA-Z0-9_.]+:` line.
fn ensure_htpasswd(root: &Path) -> Result<(), ExitCode> {
    if valid_htpasswd(root).is_none() {
        return Err(die(NO_CREDENTIALS));
    }
    Ok(())
}

/// `is_root` in `scripts/__lib/common.sh`: the uid read as a string, `0` alone is root.
pub fn is_root() -> bool {
    Command::new("id")
        .arg("-u")
        .stderr(Stdio::null())
        .output()
        .is_ok_and(|out| String::from_utf8_lossy(&out.stdout).trim() == "0")
}

/// One `tailscale <args>` spawn with stderr discarded: the plain call, or `sudo tailscale` when
/// `privileged` and not root. `None` when the process cannot be spawned at all.
fn spawn_tailscale(args: &[String], privileged: bool) -> Option<Output> {
    let output = if privileged && !is_root() {
        Command::new("sudo")
            .arg("tailscale")
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output()
    } else {
        Command::new("tailscale")
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output()
    };
    output.ok()
}

/// `run_tailscale`: `tailscale "$@" 2>/dev/null || run_privileged tailscale "$@"`. The privileged
/// fallback is `tailscale` directly as root or `sudo tailscale` otherwise; when neither is
/// possible the shell's helper warns and fails. True when the call succeeded.
pub fn ts_run(args: &[String]) -> bool {
    if spawn_tailscale(args, false).is_some_and(|out| out.status.success()) {
        return true;
    }
    if is_root() {
        return spawn_tailscale(args, true).is_some_and(|out| out.status.success());
    }
    if on_path("sudo") {
        return spawn_tailscale(args, true).is_some_and(|out| out.status.success());
    }
    warn(&format!(
        "not root and sudo is not installed — run this as root yourself: tailscale {}",
        args.join(" ")
    ));
    false
}

/// `tailscale status --json 2>/dev/null | grep -o '"DNSName": *"[^"]*"' | head -1 | sed … | tr -d
/// '.'`: the first DNSName occurrence's value with dots removed; empty when tailscale fails or
/// prints no DNSName line.
fn first_dns_name() -> String {
    let Some(out) = spawn_tailscale(&["status".to_owned(), "--json".to_owned()], false) else {
        return String::new();
    };
    let text = String::from_utf8_lossy(&out.stdout);
    s::dns_names_in(&text)
        .into_iter()
        .next()
        .map(|name| name.replace('.', ""))
        .unwrap_or_default()
}

/// `cmd_setup`: ready check, htpasswd check, one `tailscale funnel --bg` per row, then the public
/// URLs when the node's DNSName was readable, then the Portainer note.
fn cmd_setup(root: &Path) -> ExitCode {
    if let Err(answer) = require_ready(root) {
        return answer;
    }
    if let Err(answer) = ensure_htpasswd(root) {
        return answer;
    }
    let rows = funnel_ports(root);
    let fqdn = first_dns_name();
    for row in &rows {
        info(&s::funnel_line(&row.public_port, &row.listen, row.label));
        if !ts_run(&s::funnel_up_args(&row.public_port, &row.listen)) {
            return die(&s::registration_failed(row.label));
        }
    }
    if !fqdn.is_empty() {
        info("Public URLs:");
        for row in &rows {
            println!("{}", row.public_url(&fqdn));
        }
    }
    info(s::PORTAINER_NOTE);
    ExitCode::SUCCESS
}

/// `cmd_remove`: one `tailscale funnel --https="<fp>" off` per row, failure tolerated.
fn cmd_remove(root: &Path) -> ExitCode {
    for row in funnel_ports(root) {
        info(&s::removing(&row.public_port, row.label));
        let _ = ts_run(&s::funnel_off_args(&row.public_port));
    }
    ExitCode::SUCCESS
}

/// One line from stdin: a closed stdin reads as the empty line, as bash's `read` does.
fn read_line() -> String {
    let mut buffer = String::new();
    let _ = io::stdin().lock().read_line(&mut buffer);
    buffer
}

/// `cmd_passwd user pass`: the usage and colon refusals, the `config/` mkdir, the 8-character
/// floor (with the 3-attempt prompt loop when no password was given), the openssl hash with the
/// `httpd:alpine` fallback, then the file, `chmod 600` and the two closing lines.
fn cmd_passwd(root: &Path, user: Option<&String>, pass: Option<&String>) -> ExitCode {
    let user = user.map(String::as_str).unwrap_or("");
    if user.is_empty() {
        return die(USAGE_PASSWD);
    }
    if user.contains(':') {
        return die(&s::colon_user(user));
    }
    if let Err(error) = std::fs::create_dir_all(root.join("config")) {
        return die(&format!("cannot create config: {error}"));
    }
    let given = pass.map(String::as_str).unwrap_or("");
    let password = if given.is_empty() {
        match prompt_password(user) {
            Ok(value) => value,
            Err(answer) => return answer,
        }
    } else if given.chars().count() >= 8 {
        given.to_owned()
    } else {
        return die(PASSWORD_SHORT);
    };
    let (hash, status) = hash_password(root, user, &password);
    if status != ExitCode::SUCCESS {
        // `hash="$(docker … | cut …)"` under `set -e`: a non-zero pipeline aborts the script
        // before the file is written, so the two closing lines never print.
        return status;
    }
    let path = root.join(HTPASSWD);
    if let Err(error) = std::fs::write(&path, format!("{user}:{hash}\n")) {
        return die(&format!("cannot write {HTPASSWD}: {error}"));
    }
    chmod_600(&path);
    info(&s::written(user));
    info(s::recreate_proxy());
    ExitCode::SUCCESS
}

/// The empty-password loop: up to 3 reads; each short answer warns `(attempt N/3)` and the third
/// short answer is the length refusal. `read -rs` takes one line from stdin without echo and the
/// script then prints the newline itself; an EOF yields the empty answer.
fn prompt_password(user: &str) -> Result<String, ExitCode> {
    for attempt in 1..=3u32 {
        print!("{}", s::password_prompt(user));
        let _ = io::stdout().flush();
        let value = silent_line(read_line());
        println!();
        if value.chars().count() >= 8 {
            return Ok(value);
        }
        if attempt >= 3 {
            return Err(die(PASSWORD_SHORT));
        }
        warn(&s::attempt_warning(attempt));
    }
    Err(die(PASSWORD_SHORT))
}

/// One line from a raw read: bash's `read -r` yields the text without the closing newline, and a
/// CRLF terminal's `\r` is not part of the password.
fn silent_line(raw: String) -> String {
    let mut line = raw;
    if line.ends_with('\n') {
        line.pop();
    }
    if line.ends_with('\r') {
        line.pop();
    }
    line
}

/// `openssl passwd -apr1 "$pass" 2>/dev/null || true`; when it answers nothing the script warns
/// and uses `docker run --rm httpd:alpine htpasswd -nb "$user" "$pass" | cut -d: -f2-`.
fn hash_password(root: &Path, user: &str, pass: &str) -> (String, ExitCode) {
    if let Ok(out) = Command::new("openssl")
        .current_dir(root)
        .args(["passwd", "-apr1", pass])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
    {
        if out.status.success() {
            let stdout = String::from_utf8_lossy(&out.stdout);
            let hash = stdout.trim_end_matches('\n');
            if !hash.is_empty() {
                return (hash.to_owned(), ExitCode::SUCCESS);
            }
        }
    }
    warn(s::OPENSSL_FALLBACK);
    docker_htpasswd(root, user, pass)
}

/// `docker run --rm httpd:alpine htpasswd -nb <password> | cut -d: -f2-`: the container prints
/// `user:hash`, the cut keeps everything after the first colon, and the command substitution strips
/// the trailing newlines.
fn docker_htpasswd(root: &Path, user: &str, pass: &str) -> (String, ExitCode) {
    let out = Command::new("docker")
        .current_dir(root)
        .args(["run", "--rm", "httpd:alpine", "htpasswd", "-nb", user, pass])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output();
    let Ok(out) = out else {
        return (String::new(), ExitCode::from(127));
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let lines: Vec<&str> = text
        .split('\n')
        .filter(|line| !line.is_empty())
        .map(|line| line.split_once(':').map_or("", |(_, rest)| rest))
        .collect();
    let hash = lines.join("\n").trim_end_matches('\n').to_owned();
    let status = match out.status.code().and_then(|code| u8::try_from(code).ok()) {
        Some(code) => ExitCode::from(code),
        None => ExitCode::from(1),
    };
    (hash, status)
}

#[cfg(unix)]
fn chmod_600(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn chmod_600(_path: &Path) {}

/// `_log_client_identity`: `docker exec <container> cat /etc/nginx/conf.d/default.conf 2>/dev/null`,
/// an empty answer is UNKNOWN, a config without `listen 8892` is NOT RENDERED, and otherwise the
/// awk pass decides PASS or WARN.
fn log_client_identity(root: &Path) {
    let container = std::env::var("FUNNEL_PROXY_CONTAINER")
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| s::DEFAULT_PROXY_CONTAINER.to_owned());
    let text = Command::new("docker")
        .current_dir(root)
        .args(["exec", &container, "cat", "/etc/nginx/conf.d/default.conf"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default();
    // Command substitution strips every trailing newline: a newline-only answer is empty.
    let config = text.trim_end_matches('\n');
    if config.is_empty() {
        println!("{}", s::identity_unknown_line(&container));
        return;
    }
    println!("{}", s::identity_for_config(config));
}

/// `cmd_status`: the serve status table, the planned mapping, the client-identity line and the
/// htpasswd presence line. The script's `tailscale serve status 2>/dev/null || … || true` line
/// ends with `echo "--- planned …"`: an empty first substitution is still `echo`'d as one blank
/// line, and a non-empty answer that ended in newlines had them stripped by the substitution
/// (the `echo` adds one back).
fn cmd_status(root: &Path) -> ExitCode {
    // The script's `tailscale serve status 2>/dev/null || … || true` line: an empty expansion is
    // still an empty command line, so nothing prints before the `echo`.
    let status = serve_status();
    if !status.is_empty() {
        println!("{status}");
    }
    println!("{}", s::MAPPING_HEADER);
    for row in funnel_ports(root) {
        println!("{}", row.planned());
    }
    log_client_identity(root);
    match valid_htpasswd(root) {
        Some(text) => info(&s::htpasswd_present(s::first_user(&text))),
        None => warn(NO_CREDENTIALS_YET),
    }
    ExitCode::SUCCESS
}

/// `tailscale serve status 2>/dev/null || run_tailscale serve status 2>/dev/null || true`: the
/// first answer that succeeds is printed verbatim, and `echo` adds its newline when the answer did
/// not end in one (a trailing newline is stripped by the command substitution); a failure prints
/// nothing.
fn serve_status() -> String {
    let trimmed = |out: Output| -> Option<String> {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            return Some(text.trim_end_matches('\n').to_owned());
        }
        None
    };
    if let Some(text) = spawn_tailscale(&["serve".to_owned(), "status".to_owned()], false)
        .and_then(trimmed)
    {
        return text;
    }
    if is_root() || on_path("sudo") {
        if let Some(text) = spawn_tailscale(&["serve".to_owned(), "status".to_owned()], true)
            .and_then(trimmed)
        {
            return text;
        }
    }
    String::new()
}

#[cfg(test)]
#[path = "funnel_tests.rs"]
mod tests;
