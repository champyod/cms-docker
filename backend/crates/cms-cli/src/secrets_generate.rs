//! `__secrets-rotate.sh --generate`: the same openssl argv, the same filters on its output, the same
//! heredoc bytes and the same log lines, so the file the operator reviews is the file the script
//! wrote. The ranking credential the script got from `__ranking_credentials.sh generate` is built
//! here from the same three steps that script runs.

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use crate::secrets::MIN_PASSWORD_LENGTH;
use crate::secrets_openssl::{filtered, hex32, htpasswd, on_path};

/// The script's `cd "$REPO_ROOT"` before `cmd_generate`: a relative `--out` lands in the tree.
pub struct Request {
    pub root: PathBuf,
    pub outfile: String,
    pub funnel_user: String,
    pub ranking_user: String,
}

pub struct Answer {
    pub out: String,
    pub err: String,
    pub code: ExitCode,
}

/// The variables the script reads from its environment; `GENERATE_OUT` is the default `--out`.
pub fn request(root: &Path, out: Option<String>) -> Request {
    request_from(root, out, |name| std::env::var(name).ok())
}

/// The same request, with the caller's own variable lookup: `--apply`'s offered generate runs inside
/// the script's environment, which carries the checkout `.env` (and the generated file) on top of
/// the process environment.
pub fn request_from(root: &Path, out: Option<String>, var: impl Fn(&str) -> Option<String>) -> Request {
    Request {
        root: root.to_path_buf(),
        outfile: out.or_else(|| var("GENERATE_OUT")).unwrap_or_else(|| ".env.new".to_owned()),
        funnel_user: var("FUNNEL_USER").unwrap_or_else(|| "admin".to_owned()),
        ranking_user: var("CMS_RANKING_USERNAME").unwrap_or_else(|| "cms-ranking".to_owned()),
    }
}

pub fn generate(request: &Request) -> Answer {
    let mut out = format!("[INFO] Generating new secrets to {}\n", request.outfile);
    let root = request.root.as_path();
    // `postgres_password="$(openssl …)"` has no `|| true`: a missing openssl stops the script with
    // bash's own line and exit 127, before its first line of output is followed by anything.
    let postgres = match require(root, &["rand", "-base64", "24"], 32) {
        Ok(value) => value,
        Err(message) => return stopped(out, message),
    };
    let cms_secret = hex32(root);
    let auth_secret = hex32(root);
    let secret_key = hex32(root);
    let ranking = match ranking(request) {
        Ok(text) => text,
        Err(message) => return failed(out, message),
    };
    let funnel_pass = filtered(root, &["rand", "-base64", "12"], 16);
    let hash = htpasswd(root, &funnel_pass);
    let values = [&postgres, &cms_secret, &auth_secret, &secret_key, &funnel_pass];
    let body = secrets_file(request, &values, &ranking);
    let mut err = String::new();
    if let Err(message) = write_out(request, &hash, &body, &mut out, &mut err) {
        return failed(out, format!("{err}{message}"));
    }
    out.push_str(&format!(
        "[INFO] New secrets generated in {}\n[INFO] Review the file, then apply with: --apply\n",
        request.outfile
    ));
    Answer { out, err, code: ExitCode::SUCCESS }
}

/// The script's `log_die` exits 1, its message on stderr.
fn failed(out: String, err: String) -> Answer {
    Answer { out, err, code: ExitCode::from(1) }
}

/// `set -e` after a command substitution whose command was not found: bash names the script and its
/// line on stderr and exits 127, with nothing further printed.
fn stopped(out: String, err: String) -> Answer {
    Answer { out, err, code: ExitCode::from(127) }
}

/// `ranking_generated="$(bash scripts/__ranking_credentials.sh generate 2>/dev/null)" || log_die …`
/// and, inside that script, `command -v openssl || log_die`, the 24-character password and its length
/// floor. That script's stderr is discarded and the `||` means its non-zero exit never stops the
/// outer script, so every failure of it is the outer `log_die` line.
fn ranking(request: &Request) -> Result<String, String> {
    let failed = "[FAIL] could not generate a ranking credential — \
                  scripts/__ranking_credentials.sh failed\n";
    if !on_path("openssl") {
        return Err(failed.to_owned());
    }
    let pass = filtered(request.root.as_path(), &["rand", "-base64", "24"], 24);
    if pass.chars().count() < MIN_PASSWORD_LENGTH {
        return Err(failed.to_owned());
    }
    let header = "# Ranking credential — export both, then run: scripts/__ranking_credentials.sh render";
    Ok(format!(
        "{header}\nCMS_RANKING_USERNAME={}\nCMS_RANKING_PASSWORD={pass}\n",
        request.ranking_user
    ))
}

/// The script's heredoc, from its first line through `${ranking_generated}`. The ranking block
/// follows `FUNNEL_PASS` with no blank line, as the variable's own leading newline gives it.
fn secrets_file(request: &Request, values: &[&String; 5], ranking: &str) -> String {
    let [postgres, cms_secret, auth, secret, funnel_pass] = values;
    let mut text = format!("# Generated secrets — {}\n", timestamp());
    text.push_str("# Review these values, then run: ./cms secrets rotate\n\n");
    text.push_str("# Database password (.env)\n");
    text.push_str(&format!("POSTGRES_PASSWORD={postgres}\n\n"));
    text.push_str("# CMS secret key (config/cms.toml)\n");
    text.push_str(&format!("CMS_SECRET_KEY={cms_secret}\n\n"));
    text.push_str("# Next.js admin panel secrets (.env + admin-panel/.env)\n");
    text.push_str(&format!("AUTH_SECRET={auth}\nSECRET_KEY={secret}\n\n"));
    text.push_str("# Funnel htpasswd credentials\n");
    text.push_str(&format!("FUNNEL_USER={}\n", request.funnel_user));
    text.push_str(&format!("FUNNEL_PASS={funnel_pass}\n"));
    text.push_str(ranking);
    text
}

/// `echo "${funnel_user}:${htpasswd_hash}" > "${outfile}.htpasswd"`, `chmod 600` both files, and the
/// line that reports which one happened.
fn write_out(
    request: &Request,
    hash: &str,
    body: &str,
    out: &mut String,
    err: &mut String,
) -> Result<(), String> {
    let root = request.root.as_path();
    write_file(root, &request.outfile, body.as_bytes())?;
    if hash.is_empty() {
        err.push_str("[WARN] openssl passwd unavailable — cannot generate htpasswd\n");
        return Ok(());
    }
    let htpasswd = format!("{}.htpasswd", request.outfile);
    write_file(root, &htpasswd, format!("{}:{hash}\n", request.funnel_user).as_bytes())?;
    out.push_str(&format!("[INFO] htpasswd written to {htpasswd}\n"));
    Ok(())
}

/// `fs::write` then `chmod 600`; a failed write is bash's own `script: line N: path: message`.
fn write_file(root: &Path, name: &str, bytes: &[u8]) -> Result<(), String> {
    let path = root.join(name);
    fs::write(&path, bytes).map_err(|error| format!("bash: line 1: {}: {error}\n", path.display()))?;
    let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    Ok(())
}

/// `$(openssl rand -base64 N | tr -dc … | head -c LEN)` where the script wrote no `|| true`: a
/// command not found stops the script at line 271 with bash's own line and exit 127.
fn require(root: &Path, args: &[&str], take: usize) -> Result<String, String> {
    if !on_path("openssl") {
        return Err(format!(
            "{}/scripts/__secrets-rotate.sh: line 271: openssl: command not found\n",
            root.display()
        ));
    }
    Ok(filtered(root, args, take))
}

/// `$(date -u +%Y-%m-%dT%H:%M:%SZ)`.
fn timestamp() -> String {
    crate::secrets_clock::iso_utc_now()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(outfile: &str) -> Request {
        Request {
            root: PathBuf::from("/nonexistent"),
            outfile: outfile.to_owned(),
            funnel_user: "admin".to_owned(),
            ranking_user: "cms-ranking".to_owned(),
        }
    }

    #[test]
    fn the_secrets_file_is_the_scripts_heredoc_line_for_line() {
        let values = [
            &"pg".to_owned(),
            &"cms".to_owned(),
            &"auth".to_owned(),
            &"key".to_owned(),
            &"funnel".to_owned(),
        ];
        let ranking = "# Ranking credential — export both\nCMS_RANKING_USERNAME=u\nCMS_RANKING_PASSWORD=pw\n";
        let text = secrets_file(&request(".env.new"), &values, ranking);
        assert!(text.starts_with("# Generated secrets — "));
        assert!(text.contains("# Review these values, then run: ./cms secrets rotate\n\n"));
        assert!(text.contains("POSTGRES_PASSWORD=pg\n\n# CMS secret key (config/cms.toml)\n"));
        assert!(text.contains("CMS_SECRET_KEY=cms\n\n# Next.js admin panel secrets"));
        assert!(text.contains("AUTH_SECRET=auth\nSECRET_KEY=key\n\n# Funnel htpasswd credentials\n"));
        assert!(text.contains("FUNNEL_USER=admin\nFUNNEL_PASS=funnel\n# Ranking credential — "));
        assert!(text.ends_with("CMS_RANKING_PASSWORD=pw\n"));
    }
}
