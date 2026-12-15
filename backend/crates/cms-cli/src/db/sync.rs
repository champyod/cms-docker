//! `db sync`'s whole flow, run here instead of through `make prisma-sync` and the scripts it ran: the
//! role bootstrap the recipe's first step performed, the migration history the Rust set owns, and the
//! permission seed, whose tool this binary resolves itself. The bootstrap's and the seed's calls are the
//! shell's, argument for argument; the deploy applies `cms_migrate::MIGRATIONS` and records them in
//! `_cms_migrations`, marking the whole set as applied when the database already carries the Prisma-built
//! schema — the baseline the shell resolved away with P3005.

use std::io::Write;
use std::path::Path;
use std::process::{Command, ExitCode, ExitStatus, Output, Stdio};

use cms_migrate::MIGRATIONS;

use crate::docker::exec_db;
use crate::dotenv;

const CONTAINER: &str = "cms-database";
const SQL_DIR: &str = "admin-panel/prisma/sql";
const PANEL_DIR: &str = "admin-panel";
const PANEL_CONTAINER: &str = "cms-admin-panel-next";
const PANEL_CONTAINER_B: &str = "cms-admin-panel-next-b";
const PANEL_BIN: &str = "admin-panel/node_modules/.bin/tsx";
const PANEL_BIN_IN_CONTAINER: &str = "/repo-root/admin-panel/node_modules/.bin/tsx";
const SEED_FILE: &str = "prisma/seed-permissions.ts";
const TOOL: &str = "tsx";
const TOOL_PACKAGE: &str = "tsx@4";
const GENERATED_ROLES: &str = "20260820110000_generated_roles.sql";
const IMAGE_PREFIX: &str = "ghcr.io/champyod/cms-docker-admin-panel:";
const APPLY: &[&str] = &["-v", "ON_ERROR_STOP=1", "-q"];
const READ: &[&str] = &["-v", "ON_ERROR_STOP=1", "-tA"];

const MEMBERSHIP_QUERY: &str = "SELECT count(*) FROM pg_auth_members am JOIN pg_roles granted ON \
granted.oid = am.roleid JOIN pg_roles member ON member.oid = am.member WHERE granted.rolname = \
'cmsuser' AND member.rolname = 'cms_backup';";

/// The shell's P3005 probe: a public schema full of tables with no Prisma history table is a database
/// Prisma built and never recorded.
const BASELINE_QUERY: &str = "SELECT (to_regclass('public._prisma_migrations') IS NULL AND EXISTS \
(SELECT 1 FROM information_schema.tables WHERE table_schema='public'))";

const SUPERUSER_QUERY: &str = "SELECT rolsuper FROM pg_roles WHERE rolname = current_user";

/// The shape `cms-migrate`'s runner creates; `db sync` records into the same table it reads.
const BOOKKEEPING: &str = "CREATE TABLE IF NOT EXISTS _cms_migrations (version TEXT PRIMARY KEY, \
applied_at TIMESTAMPTZ NOT NULL DEFAULT now());";

/// The bootstrap's heredoc, verbatim: the grants only a superuser can make on another role's objects.
const GRANT: &str = "\
GRANT SELECT ON ALL TABLES IN SCHEMA public TO cms_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cmsuser IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cmsuser IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_owner IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_owner IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_migrator IN SCHEMA public GRANT SELECT ON TABLES TO cms_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE cms_platform_migrator IN SCHEMA public GRANT SELECT ON SEQUENCES TO cms_backup;
";

pub fn run() -> ExitCode {
    let settings = match Settings::load() {
        Ok(settings) => settings,
        Err(answer) => return answer,
    };
    println!("Synchronizing Admin Panel schema via the Rust migration set...");
    if let Err(answer) = bootstrap(&settings) {
        eprintln!(
            "REFUSED: role bootstrap failed — cms_backup's read-only state is unproven, so prisma-sync \
             stops before migrate. Fix the role bootstrap (start the database / run the one-time \
             superuser revoke) and re-run."
        );
        return answer;
    }
    let seed = match resolve_seed() {
        Ok(seed) => seed,
        Err(answer) => return answer,
    };
    println!(
        "  Permission seed: {} {} (cwd {}, {})",
        seed.command, SEED_FILE, seed.dir, seed.place
    );
    if let Err(answer) = deploy(&settings) {
        return answer;
    }
    println!("Seeding permission groups and permissions...");
    seed_run(&settings, &seed)
}

struct Settings {
    user: String,
    password: String,
    database: String,
    backup_password: String,
    login_password: String,
    read_password: String,
    security_password: String,
    migrate_password: String,
    migrate_user: String,
    bind_ip: String,
    external_port: String,
    image: String,
}

impl Settings {
    fn load() -> Result<Self, ExitCode> {
        let Ok(text) = std::fs::read_to_string(".env") else {
            eprintln!("[FAIL] .env not found — run 'make env' or './cms config sync' first.");
            return Err(ExitCode::from(1));
        };
        let password = dotenv::value(&text, "POSTGRES_PASSWORD").unwrap_or_default();
        if password.is_empty() {
            eprintln!("[FAIL] POSTGRES_PASSWORD is empty or missing in .env");
            return Err(ExitCode::from(1));
        }
        let backup_password = dotenv::value(&text, "POSTGRES_BACKUP_PASSWORD").unwrap_or_default();
        if backup_password.is_empty() {
            eprintln!(
                "[WARN] POSTGRES_BACKUP_PASSWORD empty — run './cms config sync' to generate it; \
                 continuing with available values"
            );
        }
        let login_password = dotenv::value(&text, "ADMIN_LOGIN_PASSWORD").unwrap_or_default();
        let read_password = dotenv::value(&text, "ADMIN_READ_PASSWORD").unwrap_or_default();
        let security_password = dotenv::value(&text, "ADMIN_SECURITY_PASSWORD").unwrap_or_default();
        let migrate_password = dotenv::value(&text, "ADMIN_MIGRATE_PASSWORD").unwrap_or_default();
        if login_password.is_empty()
            || read_password.is_empty()
            || security_password.is_empty()
            || migrate_password.is_empty()
        {
            eprintln!(
                "[WARN] ADMIN_*_PASSWORD empty — run './cms config sync' to generate them; those \
                 roles keep PASSWORD NULL"
            );
        }
        Ok(Self {
            user: dotenv::value_or(&text, "POSTGRES_USER", "cmsuser"),
            password,
            database: dotenv::value_or(&text, "POSTGRES_DB", "cmsdb"),
            backup_password,
            login_password,
            read_password,
            security_password,
            migrate_password,
            migrate_user: dotenv::value_or(&text, "POSTGRES_MIGRATE_USER", "cms_platform_migrator"),
            bind_ip: dotenv::value_or(&text, "DB_BIND_IP", "127.0.0.1"),
            external_port: dotenv::value_or(&text, "POSTGRES_PORT_EXTERNAL", "5432"),
            image: image_of(&text),
        })
    }

    fn password_var(&self, name: &str) -> String {
        let value = match name {
            "cms_backup_password" => &self.backup_password,
            "admin_login_password" => &self.login_password,
            "admin_read_password" => &self.read_password,
            "admin_security_password" => &self.security_password,
            _ => &self.migrate_password,
        };
        format!("{name}={value}")
    }
}

fn image_of(text: &str) -> String {
    dotenv::value(text, "ADMIN_IMAGE")
        .filter(|value| !value.is_empty())
        .or_else(|| std::env::var("ADMIN_IMAGE").ok())
        .unwrap_or_default()
}

// --- the role bootstrap ------------------------------------------------------

/// The shell's `--bootstrap-roles` gate and file selection, an exit code when it refuses: a container it
/// cannot see, a role set it cannot apply, a grant that failed, or an unproven `cms_backup` (WS-76).
fn bootstrap(settings: &Settings) -> Result<(), ExitCode> {
    if !container_running(CONTAINER) {
        eprintln!(
            "[FAIL] database container '{CONTAINER}' is not running — cannot bootstrap roles; start it \
             with 'make core' and re-run (prisma-sync will not migrate without a proven cms_backup role)."
        );
        return Err(ExitCode::from(1));
    }
    let Some(files) = role_files() else {
        return Ok(());
    };
    let as_postgres = bootstrap_identity(settings)?;
    let bootstrap_user = if as_postgres { "postgres" } else { settings.user.as_str() };
    println!(
        "[INFO] applying {} role SQL file(s) to {} via {CONTAINER} as {bootstrap_user} (bootstrap)...",
        files.len(),
        settings.database
    );
    for path in &files {
        println!("[INFO] → {}", path.display());
        let sql = std::fs::read_to_string(path).unwrap_or_default();
        if !apply_role_file(settings, as_postgres, &sql) {
            eprintln!(
                "[WARN] failed to apply {} — continuing; the membership check below decides whether \
                 the bootstrap may report success",
                path.display()
            );
        }
    }
    println!(
        "[INFO] granting cms_backup read access on every public table and sequence, whichever role \
         owns it..."
    );
    if !grant_backup(settings, as_postgres) {
        eprintln!(
            "[FAIL] could not grant cms_backup read access — the pre-update dump would fail on a table \
             cmsuser does not own (do cms_platform_owner and cms_platform_migrator exist in {}?)",
            settings.database
        );
        return Err(ExitCode::from(1));
    }
    prove_backup_is_read_only(settings, as_postgres)
}

/// A local postgres role is what runs the role DDL; without one the bootstrap may still run as the owner,
/// but only while that owner is a superuser.
fn bootstrap_identity(settings: &Settings) -> Result<bool, ExitCode> {
    if answers(&superuser_args(settings, &["-tAc", "SELECT 1"])) {
        return Ok(true);
    }
    let rolsuper = exec_db(
        &settings.password,
        &[],
        &user_psql(settings, &["-tAc", SUPERUSER_QUERY]),
        None,
    );
    if rolsuper.is_ok_and(|out| {
        out.status.success()
            && String::from_utf8_lossy(&out.stdout)
                .lines()
                .any(|line| line.trim_end() == "t")
    }) {
        eprintln!(
            "[WARN] no local postgres superuser in {CONTAINER} — {} is still superuser; applying role \
             files as {}",
            settings.user, settings.user
        );
        return Ok(false);
    }
    eprintln!(
        "[FAIL] no local postgres superuser in {CONTAINER} and {} is NOCREATEROLE; refusing role \
         bootstrap (start cms-database with its postgres OS user or restore a superuser).",
        settings.user
    );
    Err(ExitCode::from(1))
}

/// The catalog decides, not the REVOKE: on a demoted connection the REVOKE is refused and only warns, so
/// a `cms_backup` that is still the owner 's member would otherwise pass.
fn prove_backup_is_read_only(settings: &Settings, as_postgres: bool) -> Result<(), ExitCode> {
    let tail = ["-X", "-tA", "-v", "ON_ERROR_STOP=1", "-c", MEMBERSHIP_QUERY];
    let Ok(out) = run_psql(settings, as_postgres, &tail, None) else {
        eprintln!("[FAIL] could not read pg_auth_members — cannot prove cms_backup is read-only:");
        return Err(ExitCode::from(1));
    };
    let answer = format!(
        "{}{}",
        String::from_utf8_lossy(&out.stderr),
        String::from_utf8_lossy(&out.stdout)
    );
    if !out.status.success() {
        eprintln!(
            "[FAIL] could not read pg_auth_members — cannot prove cms_backup is read-only: {}",
            answer.trim_end()
        );
        return Err(ExitCode::from(1));
    }
    if answer.chars().filter(|c| !c.is_whitespace()).collect::<String>() != "0" {
        eprintln!(
            "[FAIL] cms_backup is still a member of cmsuser (WS-76): a member of the owner inherits its \
             UPDATE and DDL on every object cmsuser owns. REVOKE needs a superuser or ADMIN OPTION on \
             cmsuser — run the one-time revoke as a superuser (scripts/__db_admin.sh documents the \
             postgres --single route) and re-run the bootstrap. Dumps are unaffected: cms_backup keeps \
             BYPASSRLS and its SELECT grants."
        );
        return Err(ExitCode::from(1));
    }
    println!("[INFO] cms_backup holds no membership in cmsuser (WS-76: the backup role is SELECT-only).");
    println!("[INFO] role bootstrap complete.");
    Ok(())
}

/// `find admin-panel/prisma/sql -maxdepth 1 -name '*.sql' | sort`, filtered the way the bootstrap does: a
/// file carries `CREATE ROLE` or the `superuser-only` header, and an active RLS policy keeps it out unless
/// it is the role catalog the bootstrap applies as postgres anyway.
fn role_files() -> Option<Vec<std::path::PathBuf>> {
    let directory = Path::new(SQL_DIR);
    if !directory.is_dir() {
        println!("[INFO] no {SQL_DIR} directory — nothing to apply");
        return None;
    }
    let mut all: Vec<std::path::PathBuf> = std::fs::read_dir(directory)
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.is_file() && path.extension().is_some_and(|ext| ext == "sql"))
        .collect();
    all.sort();
    if all.is_empty() {
        println!("[INFO] no .sql files in {SQL_DIR} — nothing to apply");
        return None;
    }
    let mut selected: Vec<std::path::PathBuf> = Vec::new();
    for path in all {
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        if !text.contains("CREATE ROLE") && !superuser_only(&text) {
            println!("[INFO] skipping non-role file {}", path.display());
            continue;
        }
        let name = path.file_name().and_then(|name| name.to_str()).unwrap_or_default();
        if name != GENERATED_ROLES && active_rls_policy(&text) {
            println!(
                "[INFO] skipping RLS-related file {} (contains active RLS policy)",
                path.display()
            );
            continue;
        }
        selected.push(path);
    }
    if selected.is_empty() {
        println!("[INFO] no role SQL files in {SQL_DIR} — nothing to apply");
        return None;
    }
    Some(selected)
}

fn superuser_only(text: &str) -> bool {
    text.lines().any(|line| {
        let Some(head) = line.strip_prefix("--") else {
            return false;
        };
        head.trim_start_matches([' ', '\t'])
            .strip_prefix("superuser-only")
            .is_some_and(|rest| rest.is_empty() || rest.starts_with([' ', '\t']))
    })
}

/// A comment naming a policy is not a policy: the shell strips comment lines before asking.
fn active_rls_policy(text: &str) -> bool {
    text.lines()
        .filter(|line| !line.trim_start().starts_with("--"))
        .any(|line| {
            line.contains("CREATE POLICY")
                || line.contains("ENABLE ROW LEVEL SECURITY")
                || line.contains("FORCE ROW LEVEL SECURITY")
        })
}

fn apply_role_file(settings: &Settings, as_postgres: bool, sql: &str) -> bool {
    let mut tail = vec!["-v".to_owned(), "ON_ERROR_STOP=1".to_owned()];
    for name in [
        "cms_backup_password",
        "admin_login_password",
        "admin_read_password",
        "admin_security_password",
        "admin_migrate_password",
    ] {
        tail.push("-v".to_owned());
        tail.push(settings.password_var(name));
    }
    tail.push("-f".to_owned());
    tail.push("-".to_owned());
    let tail: Vec<&str> = tail.iter().map(String::as_str).collect();
    run_psql(settings, as_postgres, &tail, Some(sql)).is_ok_and(|out| out.status.success())
}

fn grant_backup(settings: &Settings, as_postgres: bool) -> bool {
    run_psql(settings, as_postgres, &["-v", "ON_ERROR_STOP=1", "-f", "-"], Some(GRANT))
        .is_ok_and(|out| out.status.success())
}

// --- the migration history ---------------------------------------------------

fn deploy(settings: &Settings) -> Result<(), ExitCode> {
    println!("Checking if baseline is needed (P3005 mitigation)...");
    if baseline_needed(settings) {
        println!("Baseline needed — recording the Rust migration set as applied...");
        if let Err(status) = mark_baselined(settings) {
            eprintln!("Baseline resolve failed — check logs above");
            return Err(status.map_or(ExitCode::from(1), exit_code_of));
        }
    } else {
        println!("Baseline not needed (empty DB or already migrated)");
    }
    println!("Running the Rust migration set (owner credentials)...");
    if let Err(status) = apply_migrations(settings) {
        eprintln!("Migration deploy failed — check logs above");
        return Err(status.map_or(ExitCode::from(1), exit_code_of));
    }
    Ok(())
}

fn baseline_needed(settings: &Settings) -> bool {
    exec_db(
        &settings.password,
        &[],
        &user_psql(settings, &["-tAc", BASELINE_QUERY]),
        None,
    )
    .is_ok_and(|out| out.status.success() && String::from_utf8_lossy(&out.stdout).contains('t'))
}

/// The set is recorded as already applied, DDL and all: a database that holds the Prisma-built schema
/// cannot take `0001_core_schema`.
fn mark_baselined(settings: &Settings) -> Result<(), Option<ExitStatus>> {
    let versions: Vec<String> = MIGRATIONS
        .iter()
        .map(|(version, _)| format!("('{version}')"))
        .collect();
    let sql = format!(
        "{BOOKKEEPING}\nINSERT INTO _cms_migrations (version) VALUES {} ON CONFLICT DO NOTHING;\n",
        versions.join(", ")
    );
    let out = owner_call(settings, APPLY, Some(&sql)).ok_or(None)?;
    if out.status.success() {
        Ok(())
    } else {
        Err(Some(out.status))
    }
}

fn apply_migrations(settings: &Settings) -> Result<(), Option<ExitStatus>> {
    let read = format!("{BOOKKEEPING}\nSELECT version FROM _cms_migrations;\n");
    let out = owner_call(settings, READ, Some(&read)).ok_or(None)?;
    if !out.status.success() {
        return Err(Some(out.status));
    }
    let applied: Vec<String> = String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|line| line.trim().to_owned())
        .filter(|line| !line.is_empty())
        .collect();
    for (version, sql) in MIGRATIONS {
        if applied.iter().any(|done| done == version) {
            continue;
        }
        let body = format!(
            "BEGIN;\n{sql}\nINSERT INTO _cms_migrations (version) VALUES ('{version}');\nCOMMIT;\n"
        );
        let out = owner_call(settings, APPLY, Some(&body)).ok_or(None)?;
        if !out.status.success() {
            return Err(Some(out.status));
        }
    }
    Ok(())
}

fn owner_call(settings: &Settings, tail: &[&str], input: Option<&str>) -> Option<Output> {
    exec_db(
        &settings.migrate_password,
        &[],
        &owner_psql(settings, tail),
        input,
    )
    .ok()
}

// --- the permission seed -----------------------------------------------------

struct Seed {
    place: &'static str,
    dir: String,
    command: String,
}

impl Seed {
    fn new(place: &'static str, dir: &str, command: &str) -> Self {
        Self {
            place,
            dir: dir.to_owned(),
            command: command.to_owned(),
        }
    }
}

/// The host-vs-container `tsx` lookup, resolved here: the container's tools first, then this host's, and
/// the first candidate that both runs and can see the seed file wins.
fn resolve_seed() -> Result<Seed, ExitCode> {
    let local_budget = env_or("CMS_PROBE_TIMEOUT", "15");
    let fetch_budget = env_or("CMS_FETCH_PROBE_TIMEOUT", "180");
    let container = admin_container();
    let mut tried: Vec<String> = Vec::new();
    let up = docker(&["ps", "--format", "{{.Names}}"], None).is_ok_and(|out| {
        out.status.success()
            && String::from_utf8_lossy(&out.stdout)
                .lines()
                .any(|line| line.trim_end() == container)
    });
    if up {
        if let Some(seed) = container_seed(&container, &local_budget, &fetch_budget, &mut tried) {
            return Ok(seed);
        }
    }
    if let Some(seed) = host_seed(&local_budget, &fetch_budget, &mut tried) {
        return Ok(seed);
    }
    report_no_tool(&tried, up);
    Err(ExitCode::from(1))
}

fn container_seed(
    container: &str,
    local: &str,
    fetch: &str,
    tried: &mut Vec<String>,
) -> Option<Seed> {
    let dir = if answers(&["exec", container, "test", "-f", &format!("/app/{SEED_FILE}")]) {
        "/app".to_owned()
    } else {
        "/repo-root/admin-panel".to_owned()
    };
    let local_bin = format!("{dir}/node_modules/.bin/{TOOL}");
    if let Some(seed) = try_container(container, &dir, &local_bin, local, tried) {
        return Some(seed);
    }
    if let Some(seed) = try_container(container, &dir, PANEL_BIN_IN_CONTAINER, local, tried) {
        return Some(seed);
    }
    if in_container(container, TOOL) {
        if let Some(seed) = try_container(container, &dir, TOOL, local, tried) {
            return Some(seed);
        }
    } else {
        tried.push(format!("container:{dir}: {TOOL} (not on PATH)"));
    }
    if in_container(container, "pnpm") {
        let exec = format!("pnpm exec {TOOL}");
        if let Some(seed) = try_container(container, &dir, &exec, local, tried) {
            return Some(seed);
        }
        let dlx = format!("pnpm dlx {TOOL_PACKAGE}");
        if let Some(seed) = try_container(container, &dir, &dlx, fetch, tried) {
            return Some(seed);
        }
    } else {
        tried.push(format!("container:{dir}: pnpm (not installed)"));
    }
    for tool in ["bun", "npx"] {
        if !in_container(container, tool) {
            tried.push(format!("container:{dir}: {tool} (not installed)"));
            continue;
        }
        let command = if tool == "bun" {
            format!("bun x {TOOL_PACKAGE}")
        } else {
            format!("npx --yes {TOOL_PACKAGE}")
        };
        if let Some(seed) = try_container(container, &dir, &command, fetch, tried) {
            return Some(seed);
        }
    }
    None
}

fn host_seed(local: &str, fetch: &str, tried: &mut Vec<String>) -> Option<Seed> {
    if let Some(seed) = try_host(&format!("{PANEL_DIR}/node_modules/.bin/{TOOL}"), local, tried) {
        return Some(seed);
    }
    if on_path(TOOL) {
        if let Some(seed) = try_host(TOOL, local, tried) {
            return Some(seed);
        }
    } else {
        tried.push(format!("host:{PANEL_DIR}: {TOOL} (not on PATH)"));
    }
    let home = format!("{}/.bun/bin/{TOOL}", std::env::var("HOME").unwrap_or_default());
    if is_executable(Path::new(&home)) {
        if let Some(seed) = try_host(&home, local, tried) {
            return Some(seed);
        }
    }
    if on_path("pnpm") {
        let exec = format!("pnpm exec {TOOL}");
        if let Some(seed) = try_host(&exec, local, tried) {
            return Some(seed);
        }
        let dlx = format!("pnpm dlx {TOOL_PACKAGE}");
        if let Some(seed) = try_host(&dlx, fetch, tried) {
            return Some(seed);
        }
    }
    for tool in ["bun", "npx"] {
        if !on_path(tool) {
            continue;
        }
        let command = if tool == "bun" {
            format!("bun x {TOOL_PACKAGE}")
        } else {
            format!("npx --yes {TOOL_PACKAGE}")
        };
        if let Some(seed) = try_host(&command, fetch, tried) {
            return Some(seed);
        }
    }
    None
}

fn try_container(
    container: &str,
    dir: &str,
    command: &str,
    budget: &str,
    tried: &mut Vec<String>,
) -> Option<Seed> {
    tried.push(format!("container:{dir}: {command}"));
    let script = format!("cd '{dir}' 2>/dev/null && [ -f '{SEED_FILE}' ] && {command} --version");
    let mut probe = Command::new("timeout");
    probe.args([budget, "docker", "exec", container, "sh", "-lc", &script]);
    let answered = probe
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    answered.then(|| Seed::new("container", dir, command))
}

fn try_host(command: &str, budget: &str, tried: &mut Vec<String>) -> Option<Seed> {
    tried.push(format!("host:{PANEL_DIR}: {command}"));
    let script =
        format!("cd {PANEL_DIR} 2>/dev/null && [ -f {SEED_FILE} ] && timeout {budget} {command} --version");
    let answered = Command::new("sh")
        .args(["-lc", &script])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success());
    answered.then(|| Seed::new("host", PANEL_DIR, command))
}

fn in_container(container: &str, tool: &str) -> bool {
    answers(&["exec", container, "sh", "-lc", &format!("command -v {tool}")])
}

fn on_path(tool: &str) -> bool {
    Command::new("sh")
        .args(["-lc", &format!("command -v {tool}")])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path).is_ok_and(|meta| meta.permissions().mode() & 0o111 != 0)
}

fn report_no_tool(tried: &[String], up: bool) {
    eprintln!("ERROR: no usable '{TOOL}' found for the migration path.");
    eprintln!("  Tried, in order:");
    for entry in tried {
        eprintln!("    - {entry}");
    }
    if up {
        eprintln!("  Most likely fix: rebuild the admin image so it ships the tool");
        eprintln!("    (docker compose --profile core --profile admin up -d --build {PANEL_CONTAINER}),");
        eprintln!("  or pull a newer admin image tag.");
        return;
    }
    eprintln!("  The admin container is not running. Start the stack, or install the");
    eprintln!("    panel dependencies on this host (cd admin-panel && bun install).");
}

fn seed_run(settings: &Settings, seed: &Seed) -> ExitCode {
    let local_url = owner_url(settings, false);
    if seed.place == "host" && !is_executable(Path::new(PANEL_BIN)) {
        return seed_in_image(settings, &local_url);
    }
    let status = if seed.place == "container" {
        let args = vec![
            "exec".to_owned(),
            "-e".to_owned(),
            format!("DATABASE_URL={}", owner_url(settings, true)),
            admin_container(),
            "sh".to_owned(),
            "-lc".to_owned(),
            seed_body(seed),
        ];
        Command::new("docker").args(&args).status()
    } else {
        Command::new("sh")
            .args(["-lc", &seed_body(seed)])
            .env("DATABASE_URL", &local_url)
            .status()
    };
    match status {
        Ok(status) if status.success() => ExitCode::SUCCESS,
        Ok(status) => {
            seed_failed();
            exit_code_of(status)
        }
        Err(_) => {
            seed_failed();
            ExitCode::from(127)
        }
    }
}

/// The host has no panel dependencies to run the seed with, so the admin image runs it, as the shell's
/// seed step did when its tool resolved to a host command the panel directory does not carry.
fn seed_in_image(settings: &Settings, url: &str) -> ExitCode {
    let image = panel_image(settings);
    if image.is_empty() {
        eprintln!("[FAIL] seed-permissions: no admin panel image found");
        return ExitCode::from(1);
    }
    let script = format!("cd /app && node_modules/.bin/{TOOL} {SEED_FILE}");
    let args = vec![
        "run".to_owned(),
        "--rm".to_owned(),
        "--network".to_owned(),
        "host".to_owned(),
        "-e".to_owned(),
        format!("DATABASE_URL={url}"),
        image,
        "/bin/sh".to_owned(),
        "-lc".to_owned(),
        script,
    ];
    match Command::new("docker").args(&args).status() {
        Ok(status) if status.success() => ExitCode::SUCCESS,
        Ok(status) => {
            seed_failed();
            exit_code_of(status)
        }
        Err(_) => {
            seed_failed();
            ExitCode::from(127)
        }
    }
}

fn panel_image(settings: &Settings) -> String {
    if !settings.image.is_empty() {
        return settings.image.clone();
    }
    let inspected = docker(&["inspect", "-f", "{{.Config.Image}}", PANEL_CONTAINER], None)
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned())
        .unwrap_or_default();
    if !inspected.is_empty() {
        return inspected;
    }
    docker(&["image", "ls", "--format", "{{.Repository}}:{{.Tag}}"], None)
        .map(|out| {
            String::from_utf8_lossy(&out.stdout)
                .lines()
                .find(|line| line.starts_with(IMAGE_PREFIX))
                .unwrap_or_default()
                .to_owned()
        })
        .unwrap_or_default()
}

fn seed_failed() {
    eprintln!(
        "Permission seed failed — admins have no effective permissions until seeding succeeds; check \
         logs above and rerun make prisma-sync."
    );
}

fn seed_body(seed: &Seed) -> String {
    format!("cd {} && {} {SEED_FILE}", seed.dir, seed.command)
}

fn owner_url(settings: &Settings, in_network: bool) -> String {
    if in_network {
        return format!(
            "postgresql://{}:{}@database:5432/{}",
            settings.migrate_user, settings.migrate_password, settings.database
        );
    }
    format!(
        "postgresql://{}:{}@{}:{}/{}",
        settings.migrate_user, settings.migrate_password, settings.bind_ip, settings.external_port,
        settings.database
    )
}

fn admin_container() -> String {
    if let Ok(name) = std::env::var("CMS_ADMIN_CONTAINER") {
        if !name.trim().is_empty() {
            return name.trim().to_owned();
        }
    }
    let running = docker(&["ps", "--format", "{{.Names}}"], None)
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default();
    for candidate in [PANEL_CONTAINER, PANEL_CONTAINER_B] {
        if running.lines().any(|line| line.trim_end() == candidate) {
            return candidate.to_owned();
        }
    }
    PANEL_CONTAINER.to_owned()
}

fn container_running(name: &str) -> bool {
    docker(&["ps", "--format", "{{.Names}}"], None).is_ok_and(|out| {
        out.status.success() && String::from_utf8_lossy(&out.stdout).lines().any(|line| line.trim_end() == name)
    })
}

// --- processes ---------------------------------------------------------------

fn answers(args: &[&str]) -> bool {
    docker(args, None).is_ok_and(|out| out.status.success())
}

fn docker(args: &[&str], input: Option<&str>) -> std::io::Result<Output> {
    let mut command = Command::new("docker");
    command.args(args);
    match input {
        Some(text) => pipe(&mut command, text),
        None => command.stdin(Stdio::inherit()).output(),
    }
}

/// The shell hands psql the SQL on stdin; the container is the only place the client's `PGPASSWORD` is
/// needed, so the `-u postgres` calls carry no password at all.
fn run_psql(
    settings: &Settings,
    as_postgres: bool,
    tail: &[&str],
    input: Option<&str>,
) -> std::io::Result<Output> {
    if as_postgres {
        return docker(&superuser_args(settings, tail), input);
    }
    exec_db(&settings.password, &[], &user_psql(settings, tail), input)
}

fn user_psql<'a>(settings: &'a Settings, tail: &[&'a str]) -> Vec<&'a str> {
    let mut args = vec![
        "-i",
        CONTAINER,
        "psql",
        "-U",
        settings.user.as_str(),
        "-d",
        settings.database.as_str(),
    ];
    args.extend_from_slice(tail);
    args
}

fn owner_psql<'a>(settings: &'a Settings, tail: &[&'a str]) -> Vec<&'a str> {
    let mut args = vec![
        "-i",
        CONTAINER,
        "psql",
        "-U",
        settings.migrate_user.as_str(),
        "-d",
        settings.database.as_str(),
    ];
    args.extend_from_slice(tail);
    args
}

fn superuser_args<'a>(settings: &'a Settings, tail: &[&'a str]) -> Vec<&'a str> {
    let mut args = vec![
        "exec",
        "-u",
        "postgres",
        "-i",
        CONTAINER,
        "psql",
        "-U",
        "postgres",
        "-d",
        settings.database.as_str(),
    ];
    args.extend_from_slice(tail);
    args
}

fn pipe(command: &mut Command, text: &str) -> std::io::Result<Output> {
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin.write_all(text.as_bytes())?;
    }
    child.wait_with_output()
}

fn env_or(name: &str, fallback: &str) -> String {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| fallback.to_owned())
}

fn exit_code_of(status: ExitStatus) -> ExitCode {
    ExitCode::from(
        status
            .code()
            .and_then(|code| u8::try_from(code).ok())
            .unwrap_or(1),
    )
}
