//! The DB reads and docker calls `render_wiring_artifacts` makes. Every query string and every
//! docker argv is the reference's own: `docker ps --format '{{.Names}}'` filters on the running DB
//! container, and the SQL reaches `psql` inside it through `docker exec -e PGPASSWORD -e PGOPTIONS`.

use std::process::Command;

use crate::doc::Doc;

pub const DB_CONTAINER: &str = "cms-database";
pub const PGOPTIONS: &str = "-c cms.actor=system:migration";
const DB_ACTOR: &str = "PGOPTIONS";

pub mod sql {
    /// The queries `render_wiring_artifacts` and `render_registry_compose_from_db` send.
    pub const TABLE: &str = "SELECT to_regclass('public.services') IS NOT NULL;";
    pub const PROFILES: &str = "SELECT DISTINCT db_profile FROM services WHERE enabled;";
    pub const EXPOSURE_COUNT: &str = "SELECT count(*) FROM contest_exposures;";
    pub const TLS_COUNT: &str = "SELECT count(*) FROM contest_exposures WHERE tls;";
    pub const SCHEMA_COLUMN: &str = "SELECT count(*) FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'contest_exposures' AND column_name = 'service_id';";
    pub const TAILNET: &str = "SELECT DISTINCT tailnet FROM contest_exposures WHERE tailnet IS NOT NULL ORDER BY tailnet;";
    pub const TLS_HOSTS: &str =
        "SELECT DISTINCT hostname FROM contest_exposures WHERE tls ORDER BY hostname;";
    pub const REGISTRY_ROWS: &str = "SELECT name, role, shard, host, COALESCE(http_port::text, ''), COALESCE(rpc_port::text, ''), db_profile, COALESCE(image, ''), pull_policy FROM services WHERE enabled AND role IN ('ContestWebServer', 'EvaluationService', 'ProxyService') ORDER BY role, shard, id;";
    pub const PAYLOAD: &str = "SELECT json_build_object(
        'services', COALESCE((SELECT json_agg(row_to_json(s)) FROM (
            SELECT id, name, role, shard, host, http_port, rpc_port, db_profile, contest_id, enabled
            FROM services) s), '[]'::json),
        'wirings', COALESCE((SELECT json_agg(row_to_json(w)) FROM (
            SELECT from_service_id, to_service_id, relation, enabled
            FROM wirings) w), '[]'::json),
        'exposures', COALESCE((SELECT json_agg(row_to_json(e)) FROM (
            SELECT service_id, hostname, path, tls, tailnet
            FROM contest_exposures ORDER BY id) e), '[]'::json))::text;";
}

pub fn container_running() -> bool {
    Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default()
        .lines()
        .any(|line| line == DB_CONTAINER)
}

/// `db_query`: `docker_exec_db` with the password in the docker client's environment and the
/// actor as `-e PGOPTIONS`, `-tA -v ON_ERROR_STOP=1 -c <sql>` for psql. The reference discarded
/// psql's stderr; this keeps its stdout only. `None` is a failed query.
pub fn query(doc: &Doc, sql: &str) -> Option<String> {
    let password = doc.get("core", "POSTGRES_PASSWORD").unwrap_or("");
    let user = doc.get("core", "POSTGRES_USER").unwrap_or("cmsuser");
    let db = doc.get("core", "POSTGRES_DB").unwrap_or("cmsdb");
    let output = Command::new("docker")
        .args([
            "exec",
            "-e",
            "PGPASSWORD",
            "-e",
            DB_ACTOR,
            "-i",
            DB_CONTAINER,
            "psql",
            "-U",
            user,
            "-d",
            db,
            "-tA",
            "-v",
            "ON_ERROR_STOP=1",
            "-c",
            sql,
        ])
        .env("PGPASSWORD", password)
        .env(DB_ACTOR, PGOPTIONS)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    Some(
        String::from_utf8_lossy(&output.stdout)
            .trim_end_matches('\n')
            .to_string(),
    )
}

/// `validate_service_db_profiles`: every enabled service's profile must be the active one or name
/// a `[db_<profile>]` section with `POSTGRES_*` keys.
pub fn validate_profiles(doc: &Doc) -> Result<(), String> {
    if !container_running() {
        return Ok(());
    }
    let Some(present) = query(doc, sql::TABLE) else {
        return Err("services table check failed".to_string());
    };
    if present != "t" {
        return Ok(());
    }
    let Some(profiles) = query(doc, sql::PROFILES) else {
        return Err("service profile query failed".to_string());
    };
    let active = doc.get("core", "ACTIVE_DATABASE").unwrap_or("default");
    for profile in profiles.lines() {
        if profile.is_empty() || profile == active || has_profile(doc, profile) {
            continue;
        }
        eprintln!(
            "[ERROR] services.db_profile names \"{profile}\" but config.toml has no [db_{profile}] section with POSTGRES_* keys; add it or correct the service row."
        );
        return Err("unknown service db profile".to_string());
    }
    Ok(())
}

pub fn has_profile(doc: &Doc, name: &str) -> bool {
    doc.keys_of(&format!("db_{name}"))
        .any(|key| key.name.starts_with("POSTGRES_"))
}

/// `resolve_vhost_domain`: the key's own value, else the base domain, else `cms.local`.
pub fn resolve_vhost_domain(doc: &mut Doc, section: &str, key: &str) -> String {
    let current = doc.get(section, key).unwrap_or("").to_string();
    let resolved = if current.is_empty() {
        doc.get("core", "CMS_DOMAIN")
            .unwrap_or("cms.local")
            .to_string()
    } else {
        current
    };
    doc.set(section, key, &resolved);
    resolved
}
