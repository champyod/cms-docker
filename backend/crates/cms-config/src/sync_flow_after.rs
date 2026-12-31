//! The tail of the flow: the two domains and the proxy cap, the two env files, the split-file
//! migration, the logo, the injection and the ranking credential, the permission fixes, the count
//! and the warn-only preflight.

use std::fs;
use std::path::Path;

use crate::doc::Doc;
use crate::log;
use crate::perms_ranking::{ensure_generated_dir_perms, ensure_ranking_paths_perms};
use crate::sync_flow_relay::relay;
use crate::{logo, perms, prepare, sync_env, sync_split, wiring, wiring_db};

const LIMITS: &str = "admin-panel/src/lib/testcase-limits.ts";

pub fn after_validate(
    root: &Path,
    mut doc: Doc,
    mut text: String,
    flags: &crate::sync_flow::Flags,
    generated: usize,
) -> u8 {
    wiring_db::resolve_vhost_domain(&mut doc, "contest", "CONTEST_DOMAIN");
    wiring_db::resolve_vhost_domain(&mut doc, "admin", "DOMAIN_NAME");
    if let Err(code) = prepare::prepare(&mut doc, &limits(root)) {
        return log::die(&code, 1);
    }
    let mut env_text = sync_env::render(&doc);
    let panel_text = sync_env::render_admin(&doc);
    if let Err(code) = write_env(
        root,
        &mut doc,
        &mut text,
        &mut env_text,
        &panel_text,
        flags,
        generated,
    ) {
        return code;
    }
    logo::sync(root, &doc, flags.dry_run);
    if let Err(code) = inject(root, flags) {
        return code;
    }
    if flags.dry_run {
        return 0;
    }
    permissions(root, &doc);
    if root.join("scripts/__preflight.sh").is_file() {
        log::info("Running preflight checks...");
        if relay(root, "__preflight.sh", &[]) != 0 {
            log::warn("Preflight reported issues");
        }
    }
    report_external_proxy(&doc);
    0
}

fn report_external_proxy(doc: &Doc) {
    if doc.get("infra", "PROXY_MODE") != Some("external") {
        return;
    }
    log::info("PROXY_MODE=external — external proxy header contract:");
    log::info("  Host: <original host>");
    log::info("  X-Forwarded-For: <client IP>");
    log::info("  X-Forwarded-Proto: <http|https>");
    log::info("  X-CMS-Trusted-Proxy: <FORWARDED_TRUST_MARKER>");
    let ports = [
        ("contest", "contest", "CONTEST_PORT_EXTERNAL", "8888"),
        ("admin", "admin", "ADMIN_NEXT_PORT_EXTERNAL", "8891"),
        ("classic", "admin", "ADMIN_PORT_EXTERNAL", "8889"),
        ("ranking", "admin", "RANKING_PORT_EXTERNAL", "8890"),
    ];
    for (name, section, key, default) in ports {
        let port = doc.get(section, key).unwrap_or(default);
        log::info(&format!("  {name}: http://127.0.0.1:{port}"));
    }
}

fn limits(root: &Path) -> String {
    fs::read_to_string(root.join(LIMITS)).unwrap_or_default()
}

fn permissions(root: &Path, doc: &Doc) {
    if !perms::ensure_backup_dir_perms(root) {
        log::warn("monitor may not be able to write backups");
    }
    ensure_ranking_paths_perms(root);
    ensure_generated_dir_perms(root);
    let total = sync_env::total_vars(doc);
    perms::chmod_600(&root.join(".env"));
    perms::chmod_600(&root.join("admin-panel/.env"));
    log::info(&format!("Synced {total} vars from config.toml → .env"));
}

fn write_env(
    root: &Path,
    doc: &mut Doc,
    text: &mut String,
    env_text: &mut String,
    panel_text: &str,
    flags: &crate::sync_flow::Flags,
    generated: usize,
) -> Result<(), u8> {
    if flags.dry_run {
        println!("Would write unified .env from config.toml (all sections)");
        for file in sync_split::present(root) {
            let Ok(contents) = fs::read_to_string(root.join(file)) else {
                continue;
            };
            let pairs = sync_split::collect(&contents, env_text);
            sync_split::report_dry_run(file, text, &pairs);
        }
        println!("Would write admin-panel/.env: DATABASE_URL=postgresql://...");
        return Ok(());
    }
    write_root(root, ".env", env_text, true)?;
    sync_split::migrate(root, doc, text, env_text);
    crate::sync_flow::persist(root, text, flags);
    write_root(root, "admin-panel/.env", panel_text, true)?;
    let _ = generated;
    Ok(())
}

fn write_root(root: &Path, rel: &str, body: &str, secret: bool) -> Result<(), u8> {
    let path = root.join(rel);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if fs::write(&path, body).is_err() {
        return Err(log::die(&format!("cannot write {rel}"), 1));
    }
    if secret {
        perms::chmod_600(&path);
    }
    Ok(())
}

/// `bash scripts/__inject_config.sh` then `bash scripts/__ranking_credentials.sh render-core`, with
/// the reference's fail-closed `.env` restore.
fn inject(root: &Path, flags: &crate::sync_flow::Flags) -> Result<(), u8> {
    if flags.dry_run {
        log::info("Would run: bash scripts/__inject_config.sh");
        return Ok(());
    }
    log::info("Running config injection...");
    if !root.join("scripts/__inject_config.sh").is_file() {
        log::warn("__inject_config.sh not found — skipping cms.toml generation");
        return Ok(());
    }
    let backup = root
        .join(".env")
        .is_file()
        .then(|| fs::read_to_string(root.join(".env")).unwrap_or_default());
    if relay(root, "__inject_config.sh", &[]) != 0 {
        return Err(failed_inject(root, backup));
    }
    if !root.join("config/cms.toml").is_file() {
        return Err(log::die(
            "config/cms.toml was not produced — nothing to render the ranking URL into",
            1,
        ));
    }
    if relay(root, "__ranking_credentials.sh", &["render-core"]) != 0 {
        return Err(log::die(
            "the ranking credential could not be rendered into config/cms.toml: set CMS_RANKING_USERNAME and CMS_RANKING_PASSWORD (scripts/__ranking_credentials.sh generate prints a fresh pair) and re-run ./cms config sync",
            1,
        ));
    }
    Ok(())
}

fn failed_inject(root: &Path, backup: Option<String>) -> u8 {
    log::error("Config injection failed");
    if let Some(saved) = backup {
        let _ = fs::write(root.join(".env"), saved);
        log::warn("Restored previous .env — cms.toml generation aborted, .env unchanged");
    }
    1
}

/// The wiring renders read the document the migrations left on disk.
pub fn doc_text(doc: &Doc) -> String {
    let mut text = String::new();
    for section in [
        "core",
        "admin",
        "contest",
        "worker",
        "infra",
        "tailscale",
        "rpc",
        "backup",
    ] {
        text.push_str(&format!("[{section}]\n"));
        for key in doc.keys_of(section) {
            text.push_str(&format!("{} = \"{}\"\n", key.name, key.value));
        }
    }
    if let Some(active) = doc.get("core", "ACTIVE_DATABASE") {
        text.push_str(&format!("[db_{active}]\n"));
        for key in doc.keys_of(&format!("db_{active}")) {
            text.push_str(&format!("{} = \"{}\"\n", key.name, key.value));
        }
    }
    text
}

pub fn validate(root: &Path, doc: &Doc, flags: &crate::sync_flow::Flags) -> Result<(), u8> {
    if wiring_db::validate_profiles(doc).is_err() {
        return Err(1);
    }
    let mut wiring_doc = Doc::parse(&doc_text(doc));
    if wiring::render_artifacts(root, &mut wiring_doc, flags.dry_run).is_err() {
        log::error("could not render the registry artifacts");
        return Err(1);
    }
    if wiring::render_registry_compose(root, doc, flags.dry_run).is_err() {
        log::error("could not render the registry compose");
        return Err(1);
    }
    Ok(())
}
