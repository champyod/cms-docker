//! `./cms config sync` in Rust: read `config.toml`, derive the values the writer owns, and write the
//! two env files the stack reads. The remaining artifacts (config/cms.toml, config/generated) are not
//! ported yet; the corpus in verify/config holds them so their absence stays visible.

pub mod doc;
pub mod env;
pub mod prepare;
pub mod quote;

use std::fs;
use std::path::Path;

pub struct Report {
    pub env_bytes: usize,
    pub panel_env_bytes: usize,
}

pub fn sync(root: &Path, dry_run: bool) -> Result<Report, String> {
    let config = root.join("config.toml");
    let text = fs::read_to_string(&config)
        .map_err(|error| format!("cannot read {}: {error}", config.display()))?;
    let limits = root.join("admin-panel/src/lib/testcase-limits.ts");
    let limits_src = fs::read_to_string(&limits).unwrap_or_default();
    let mut doc = doc::Doc::parse(&text);
    prepare::prepare(&mut doc, &limits_src)?;
    let env_text = env::render_env(&doc);
    let panel_text = env::render_admin_env(&doc);
    if !dry_run {
        write_secret(&root.join(".env"), &env_text)?;
        write_secret(&root.join("admin-panel/.env"), &panel_text)?;
    }
    Ok(Report {
        env_bytes: env_text.len(),
        panel_env_bytes: panel_text.len(),
    })
}

fn write_secret(path: &Path, body: &str) -> Result<(), String> {
    fs::write(path, body).map_err(|error| format!("cannot write {}: {error}", path.display()))?;
    set_owner_only(path)
}

#[cfg(unix)]
fn set_owner_only(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let mode = fs::Permissions::from_mode(0o600);
    fs::set_permissions(path, mode)
        .map_err(|error| format!("cannot set mode 600 on {}: {error}", path.display()))
}

#[cfg(not(unix))]
fn set_owner_only(_path: &Path) -> Result<(), String> {
    Ok(())
}
