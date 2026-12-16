//! The files `render_wiring_artifacts` and `render_registry_compose_from_db` write: the front-vhost
//! map with one placeholder fragment per mapped vhost, the registry compose and its `docker compose
//! config` check.

use std::fs;
use std::path::Path;
use std::process::Command;

use crate::base_compose;
use crate::doc::Doc;
use crate::generated;
use crate::log;
use crate::wiring::OUT_DIR;
use crate::wiring_db::{self, sql};
use crate::wiring_parse;

pub const REGISTRY_COMPOSE: &str = "docker-compose.registry.generated.yml";
pub const COMPOSE: &str = "docker-compose.tailscale.generated.yml";

/// `publish_front_vhost_placeholders`: the map first, then one placeholder per mapped vhost, the
/// previous run's fragments cleared first.
/// The guards before the renderer: no database, no services table, no exposure row — or a schema
/// that predates `contest_exposures.service_id` — all answer `Ok(None)` (nothing to render).
pub fn exposures(doc: &Doc) -> Result<Option<String>, String> {
    if !wiring_db::container_running() {
        return Ok(None);
    }
    let Some(present) = wiring_db::query(doc, sql::TABLE) else {
        return Err("services table check failed".to_string());
    };
    if present != "t" {
        return Ok(None);
    }
    let Some(exposed) = wiring_db::query(doc, sql::EXPOSURE_COUNT) else {
        return Err("exposure count query failed".to_string());
    };
    if exposed.is_empty() || exposed == "0" {
        return Ok(None);
    }
    Ok(Some(exposed))
}

/// The certificate lineage the rendered TLS paths name; `Ok(None)` when the schema is too old.
pub fn lineage(doc: &Doc) -> Result<Option<String>, String> {
    let mut lineage = doc
        .get("admin", "CERT_LINEAGE_DOMAIN")
        .unwrap_or("")
        .to_string();
    if lineage.is_empty() {
        lineage = doc.get("admin", "DOMAIN_NAME").unwrap_or("").to_string();
    }
    if lineage.is_empty() {
        lineage = doc
            .get("contest", "CONTEST_DOMAIN")
            .unwrap_or("")
            .to_string();
    }
    let Some(tls_exposed) = wiring_db::query(doc, sql::TLS_COUNT) else {
        return Err("tls exposure query failed".to_string());
    };
    if !tls_exposed.is_empty() && tls_exposed != "0" && lineage.is_empty() {
        eprintln!(
            "[ERROR] {tls_exposed} exposure(s) need TLS but no certificate lineage is configured; set [admin] CERT_LINEAGE_DOMAIN or DOMAIN_NAME."
        );
        return Err("tls lineage missing".to_string());
    }
    if lineage.is_empty() {
        lineage = doc
            .get("core", "CMS_DOMAIN")
            .unwrap_or("cms.local")
            .to_string();
    }
    let Some(schema) = wiring_db::query(doc, sql::SCHEMA_COLUMN) else {
        return Err("schema column query failed".to_string());
    };
    if schema != "1" {
        log::warn(
            "the registry artifacts need migration 20261014140000 (contest_exposures.service_id) — skipping them; './cms update-server' renders them after it syncs the schema",
        );
        return Ok(None);
    }
    Ok(Some(lineage))
}

pub fn write_vhosts(root: &Path, doc: &Doc) -> Result<(), String> {
    let lines = wiring_parse::front_vhost_lines(root, doc)?;
    let dir = root.join(OUT_DIR);
    fs::create_dir_all(&dir).map_err(|error| format!("cannot create {OUT_DIR}: {error}"))?;
    fs::write(dir.join("front-vhosts.txt"), format!("{lines}\n"))
        .map_err(|error| format!("cannot write front-vhosts.txt: {error}"))?;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with("locations-") && name.ends_with(".conf") {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    for line in lines.lines() {
        let mut fields = line.split('|');
        let label = fields.next().unwrap_or("");
        let hostname = fields.next().unwrap_or("");
        if label.is_empty() || hostname.is_empty() {
            continue;
        }
        let body = format!("{}\n", generated::PLACEHOLDER);
        fs::write(dir.join(format!("locations-{label}.conf")), body)
            .map_err(|error| format!("cannot write locations-{label}.conf: {error}"))?;
    }
    Ok(())
}

/// `render_registry_compose` then `docker compose config --quiet` when docker is installed: an
/// invalid generated file fails the whole project on the next `up`.
pub fn write_registry(root: &Path, rows: &str) -> Result<(), String> {
    let body = base_compose::registry_compose(root, rows)?;
    fs::write(root.join(REGISTRY_COMPOSE), body)
        .map_err(|error| format!("cannot write {REGISTRY_COMPOSE}: {error}"))?;
    if !command_exists("docker") {
        return Ok(());
    }
    let ok = Command::new("docker")
        .args(["compose", "-f", REGISTRY_COMPOSE, "config", "--quiet"])
        .current_dir(root)
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false);
    if ok {
        return Ok(());
    }
    eprintln!("[ERROR] the generated registry compose is invalid: {REGISTRY_COMPOSE}");
    Err("registry compose invalid".to_string())
}

fn command_exists(name: &str) -> bool {
    Command::new("sh")
        .args(["-c", &format!("command -v {name}")])
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false)
}

/// `wiring_payload_json`: the one query the renderer reads, refused when it answers nothing.
pub fn payload(doc: &Doc) -> Result<String, String> {
    match wiring_db::query(doc, sql::PAYLOAD) {
        Some(text) if !text.is_empty() => Ok(text),
        Some(_) => Err("wiring payload empty".to_string()),
        None => Err("wiring payload query failed".to_string()),
    }
}

/// The tailnet sidecar file and the TLS host list the renderer leaves behind.
pub fn write_tailnet(
    root: &Path,
    doc: &Doc,
    compose: &dyn Fn(&str) -> String,
) -> Result<(), String> {
    match wiring_db::query(doc, sql::TAILNET) {
        None => return Err("tailnet query failed".to_string()),
        Some(nodes) if nodes.is_empty() => {
            let _ = fs::remove_file(root.join(COMPOSE));
        }
        Some(nodes) => {
            fs::write(root.join(COMPOSE), compose(&nodes))
                .map_err(|error| format!("cannot write {COMPOSE}: {error}"))?;
        }
    }
    let Some(hosts) = wiring_db::query(doc, sql::TLS_HOSTS) else {
        return Err("tls host query failed".to_string());
    };
    fs::write(
        root.join(OUT_DIR).join("exposed-hosts.txt"),
        format!("{hosts}\n"),
    )
    .map_err(|error| format!("cannot write exposed-hosts.txt: {error}"))
}

/// The rows the base compose already declares by `container_name` are dropped: a generated file
/// claiming one would fail on a name conflict instead of leaving the declared container in place.
pub fn drop_declared(root: &Path, rows: &str) -> String {
    let declared = base_compose::declared_names(root);
    if declared.is_empty() {
        return rows.to_string();
    }
    rows.lines()
        .filter(|line| {
            !declared
                .iter()
                .any(|name| line.starts_with(&format!("{name}|")))
        })
        .collect::<Vec<_>>()
        .join("\n")
}
