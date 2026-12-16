//! `./cms config sync` in Rust: read `config.toml`, derive the values the writer owns, and write the
//! files the stack reads — `.env`, `admin-panel/.env`, `config/cms.toml` and `config/generated/`.

pub mod base_compose;
pub mod cms_toml;
pub mod db_migrate;
pub mod doc;
pub mod env;
pub mod generated;
pub mod log;
pub mod logo;
pub mod logo_volume;
pub mod missing;
pub mod perms;
pub mod perms_ranking;
pub mod prepare;
pub mod quote;
pub mod retired;
pub mod secrets;
pub mod split_env;
pub mod stale;
pub mod sync_env;
pub mod sync_flow;
pub mod sync_flow_after;
pub mod sync_flow_boot;
pub mod sync_flow_migrate;
pub mod sync_flow_relay;
pub mod sync_log;
pub mod sync_log_data;
pub mod sync_missing;
pub mod sync_secrets;
pub mod sync_split;
pub mod toml_lines;
pub mod wiring;
pub mod wiring_db;
pub mod wiring_files;
pub mod wiring_parse;

use std::fs;
use std::path::Path;

pub struct Report {
    pub env_bytes: usize,
    pub panel_env_bytes: usize,
    pub cms_toml_bytes: usize,
    pub generated_files: usize,
}

pub fn sync(root: &Path, dry_run: bool) -> Result<Report, String> {
    let config = root.join("config.toml");
    let mut text = fs::read_to_string(&config)
        .map_err(|error| format!("cannot read {}: {error}", config.display()))?;
    let limits = root.join("admin-panel/src/lib/testcase-limits.ts");
    let limits_src = fs::read_to_string(&limits).unwrap_or_default();
    let mut doc = doc::Doc::parse(&text);
    let moved = db_migrate::migrate(&doc, &mut text)?;
    let retired = retired::migrate(&doc, &mut text)?;
    let example = fs::read_to_string(root.join("config.toml.example")).unwrap_or_default();
    let (merged, added) = missing::migrate(&text, &example);
    if added > 0 {
        text = merged;
    }
    if moved > 0 || retired > 0 || added > 0 {
        doc = doc::Doc::parse(&text);
    }
    let dead = retired::retire_dead(&mut text);
    let stale = stale::drop_copies(&mut text);
    if dead > 0 || stale > 0 {
        doc = doc::Doc::parse(&text);
    }
    let generated = secrets::generate(&mut doc, &mut text)?;
    prepare::prepare(&mut doc, &limits_src)?;
    let mut env_text = env::render_env(&doc);
    let migrated = split_env::migrate(root, &doc, &mut text, &mut env_text)?;
    if migrated > 0 {
        doc = doc::Doc::parse(&text);
    }
    let panel_text = env::render_admin_env(&doc);
    let cms_toml_text = cms_toml::render(root, &doc)?;
    let mut generated_files = 0;
    if !dry_run {
        write_secret(&root.join(".env"), &env_text)?;
        if moved > 0
            || retired > 0
            || added > 0
            || dead > 0
            || stale > 0
            || migrated > 0
            || generated > 0
        {
            write(&config, &text)?;
        }
        write_secret(&root.join("admin-panel/.env"), &panel_text)?;
        write(&root.join("config/cms.toml"), &cms_toml_text)?;
        generated_files = generated::write(root, &doc)?;
    }
    Ok(Report {
        env_bytes: env_text.len(),
        panel_env_bytes: panel_text.len(),
        cms_toml_bytes: cms_toml_text.len(),
        generated_files,
    })
}

fn write_secret(path: &Path, body: &str) -> Result<(), String> {
    write(path, body)?;
    set_owner_only(path)
}

fn write(path: &Path, body: &str) -> Result<(), String> {
    fs::write(path, body).map_err(|error| format!("cannot write {}: {error}", path.display()))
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
