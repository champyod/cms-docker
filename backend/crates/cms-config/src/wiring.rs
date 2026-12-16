//! `render_wiring_artifacts` and `render_registry_compose_from_db`: the registry rows the database
//! authors become the generated compose files and the front-vhost map. Each guard returns early
//! exactly where the reference's does, so a box without the database renders only the map.

use std::fs;
use std::path::Path;
use std::process::Command;

use crate::base_compose;
use crate::doc::Doc;
use crate::log;
use crate::wiring_db::{self, sql};

use crate::wiring_parse;

pub const OUT_DIR: &str = "config/generated";
const RENDERER: &str = "admin-panel/src/lib/service-wiring-cli.ts";
const REGISTRY_COMPOSE: &str = "docker-compose.registry.generated.yml";

/// `render_wiring_artifacts`. An `Err` stops the sync.
pub fn render_artifacts(root: &Path, doc: &mut Doc, dry_run: bool) -> Result<(), String> {
    publish_placeholders(root, doc, dry_run)?;
    let Some(exposed) = crate::wiring_files::exposures(doc)? else {
        return Ok(());
    };
    let Some(()) = render_exposed(root, doc, &exposed, dry_run)? else {
        return Ok(());
    };
    log::info(&format!(
        "Rendered {exposed} contest route(s) into {OUT_DIR}/"
    ));
    Ok(())
}

/// The renderer step for a database that has exposure rows: `Ok(None)` when a dry run stops here or
/// the schema predates the column the artifacts need.
fn render_exposed(
    root: &Path,
    doc: &Doc,
    exposed: &str,
    dry_run: bool,
) -> Result<Option<()>, String> {
    let Some(bun) = resolve_bun() else {
        eprintln!(
            "[ERROR] service wiring has {exposed} exposure row(s) but bun is not installed, so the route renderer cannot run."
        );
        return Err("bun missing".to_string());
    };
    if !root.join(RENDERER).is_file() {
        eprintln!("[ERROR] missing wiring renderer: {RENDERER}");
        return Err("renderer missing".to_string());
    }
    if dry_run {
        log::info(&format!(
            "Would render {exposed} contest route(s) into {OUT_DIR}/"
        ));
        return Ok(None);
    }
    let Some(lineage) = crate::wiring_files::lineage(doc)? else {
        return Ok(None);
    };
    let report = render_routes(root, doc, &bun, &lineage)?;
    let changed = report
        .lines()
        .filter(|line| {
            line.contains("\"status\": \"added\"")
                || line.contains("\"status\": \"changed\"")
                || line.contains("\"status\": \"removed\"")
        })
        .count();
    if changed > 0 {
        log::info(&format!(
            "Rewrote {changed} generated route artifact(s) in {OUT_DIR}/"
        ));
    }
    write_tailnet(root, doc)?;
    Ok(Some(()))
}

fn render_routes(root: &Path, doc: &Doc, bun: &str, lineage: &str) -> Result<String, String> {
    let payload = crate::wiring_files::payload(doc)?;
    let _ = fs::create_dir_all(root.join(OUT_DIR));
    let lines = wiring_parse::front_vhost_lines(root, doc)?;
    run_renderer(bun, root, &payload, lineage, &lines.replace('\n', ","))
}

fn write_tailnet(root: &Path, doc: &Doc) -> Result<(), String> {
    crate::wiring_files::write_tailnet(root, doc, &tailscale_compose)
}

fn publish_placeholders(root: &Path, doc: &Doc, dry_run: bool) -> Result<(), String> {
    if dry_run {
        log::info(&format!(
            "Would publish a front-vhost fragment placeholder for every mapped vhost in {OUT_DIR}/"
        ));
        return Ok(());
    }
    crate::wiring_files::write_vhosts(root, doc)
}

fn run_renderer(
    bun: &str,
    root: &Path,
    payload: &str,
    lineage: &str,
    front_vhosts: &str,
) -> Result<String, String> {
    use std::io::Write;
    use std::process::Stdio;
    let cert = format!("/etc/letsencrypt/live/{lineage}/fullchain.pem");
    let key = format!("/etc/letsencrypt/live/{lineage}/privkey.pem");
    let mut child = Command::new(bun)
        .current_dir(root)
        .args([RENDERER, "apply", OUT_DIR])
        .args(["--cert", &cert, "--key", &key])
        .args(["--ssl-include", "/etc/nginx/conf.d/nginx-ssl.conf"])
        .args(["--front-vhosts", front_vhosts])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|error| format!("cannot run the wiring renderer: {error}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(payload.as_bytes());
    }
    let out = child
        .wait_with_output()
        .map_err(|error| format!("cannot read the wiring renderer: {error}"))?;
    if !out.status.success() {
        eprintln!(
            "[ERROR] the wiring renderer refused the registry; fix the rows rather than deploy a partial route table."
        );
        return Err("renderer refused".to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// `resolve_bun`: PATH first, then the two installer locations a non-interactive shell never has.
fn resolve_bun() -> Option<String> {
    let path = first_line("command -v bun");
    path.or_else(|| {
        ["BUN_INSTALL", "HOME"]
            .iter()
            .filter_map(|name| std::env::var(name).ok())
            .map(|dir| format!("{dir}/bin/bun"))
            .find(|candidate| Path::new(candidate).is_file())
    })
}

fn first_line(command: &str) -> Option<String> {
    let output = Command::new("sh").args(["-c", command]).output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!text.is_empty()).then_some(text)
}

fn tailscale_compose(nodes: &str) -> String {
    base_compose::tailscale_compose(nodes, OUT_DIR)
}

/// `render_registry_compose_from_db`: one container per enabled service row, minus the names the
/// base compose already declares.
pub fn render_registry_compose(root: &Path, doc: &Doc, dry_run: bool) -> Result<(), String> {
    if !wiring_db::container_running() {
        return Ok(());
    }
    let Some(present) = wiring_db::query(doc, sql::TABLE) else {
        return Err("services table check failed".to_string());
    };
    if present != "t" {
        return Ok(());
    }
    let Some(raw_rows) = wiring_db::query(doc, sql::REGISTRY_ROWS) else {
        return Err("registry rows query failed".to_string());
    };
    let rows = crate::wiring_files::drop_declared(root, &raw_rows);
    if dry_run {
        if !rows.is_empty() {
            log::info(&format!(
                "Would generate {REGISTRY_COMPOSE} from the service registry."
            ));
        }
        return Ok(());
    }
    if rows.is_empty() {
        let _ = fs::remove_file(root.join(REGISTRY_COMPOSE));
        return Ok(());
    }
    crate::wiring_files::write_registry(root, &rows)?;
    log::info(&format!(
        "Generated {REGISTRY_COMPOSE} from the service registry."
    ));
    Ok(())
}
