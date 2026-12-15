//! `db init`'s whole flow, run here instead of in the bash script that ran it: the connectivity probe, the
//! password sync the probe falls back to, the `contests` check, the schema step and the Admin UI patch, in
//! that script's order. The schema step applies the Rust migration set, not the container's `cmsInitDB`
//! (the user's decision); its two INFO sentences are the operator's wording, every other line is verbatim.

use std::process::ExitCode;

use crate::docker::exec_db;
use crate::dotenv;

const CONTAINER: &str = "cms-database";
const PATCH: &str = "scripts/__fix_db_schema.sql";

/// The sync command, verbatim from that script's `bash -c` string: both values arrive in the container's
/// environment and `psql -v` interpolates them there, so neither is ever an argument of this process.
const SYNC: &str = "psql -v pwd=\"$CMS_DB_PWD\" -v dbuser=\"$CMS_DB_USER\" -U \"$CMS_DB_USER\" -d postgres \
-c \"ALTER USER :\\\"dbuser\\\" WITH PASSWORD :'pwd';\"";

pub fn run() -> ExitCode {
    let target = match Target::from_env_file() {
        Ok(target) => target,
        Err(answer) => return answer,
    };
    println!("[INFO] Database Maintenance: Starting robust initialization...");
    println!("[INFO] Checking database connectivity...");
    target.verify_connection();
    if !target.has_core_schema() {
        println!("[INFO] CMS Core Schema not found. Applying the Rust migration set...");
        if let Err(answer) = apply_schema(&target) {
            return answer;
        }
    } else {
        println!("[INFO] CMS Core Schema detected. Skipping schema creation.");
    }
    println!("[INFO] Applying Admin UI schema patches...");
    if !apply_patch(&target) {
        eprintln!("[FAIL] Failed to apply __fix_db_schema.sql");
        return ExitCode::from(1);
    }
    println!("[INFO] Database Maintenance: Complete.");
    ExitCode::SUCCESS
}

struct Target {
    user: String,
    name: String,
    password: String,
}

impl Target {
    fn from_env_file() -> Result<Self, ExitCode> {
        let text = match std::fs::read_to_string(".env") {
            Ok(text) => text,
            Err(_) => {
                eprintln!(
                    "[FAIL] Error: .env not found — run 'make env' or './cms config sync' first."
                );
                return Err(ExitCode::from(1));
            }
        };
        let password = dotenv::value(&text, "POSTGRES_PASSWORD").unwrap_or_default();
        if password.is_empty() {
            eprintln!("[FAIL] POSTGRES_PASSWORD is empty or missing in .env");
            return Err(ExitCode::from(1));
        }
        Ok(Self {
            user: dotenv::value_or(&text, "POSTGRES_USER", "cmsuser"),
            name: dotenv::value_or(&text, "POSTGRES_DB", "cmsdb"),
            password,
        })
    }

    fn verify_connection(&self) {
        if self.probe() {
            println!("[INFO] Database connection verified.");
            return;
        }
        eprintln!("[WARN] Authentication failed or DB unreachable. Attempting password sync...");
        if !self.sync_password() {
            eprintln!(
                "[WARN] Automatic password sync failed. If this is a fresh install, this is normal. \
                 Continuing to schema check."
            );
        }
    }

    /// `docker exec -e PGPASSWORD … psql …` with this target's database and user already spelled out.
    fn psql<'a>(&'a self, tail: &[&'a str]) -> Vec<&'a str> {
        let mut args = vec![
            "-i",
            CONTAINER,
            "psql",
            "-U",
            self.user.as_str(),
            "-d",
            self.name.as_str(),
        ];
        args.extend_from_slice(tail);
        args
    }

    fn probe(&self) -> bool {
        succeeded(exec_db(
            &self.password,
            &[],
            &self.psql(&["-c", "SELECT 1"]),
            None,
        ))
    }

    /// The script's own test: the probe must exit 0 *and* answer a `1`, which is what `grep -q "1"` under
    /// `pipefail` decides over that pipeline.
    fn has_core_schema(&self) -> bool {
        let query = "SELECT 1 FROM information_schema.tables WHERE table_name = 'contests'";
        match exec_db(&self.password, &[], &self.psql(&["-tAc", query]), None) {
            Ok(out) => {
                out.status.success() && String::from_utf8_lossy(&out.stdout).contains('1')
            }
            Err(_) => false,
        }
    }

    fn sync_password(&self) -> bool {
        succeeded(exec_db(
            &self.password,
            &[
                ("CMS_DB_PWD", self.password.as_str()),
                ("CMS_DB_USER", self.user.as_str()),
            ],
            &["-i", CONTAINER, "bash", "-c", SYNC],
            None,
        ))
    }
}

/// The schema step hard-fails on the first migration that fails, with that call's own exit status and no
/// sentence of its own — the bash script's schema step had none either.
fn apply_schema(target: &Target) -> Result<(), ExitCode> {
    for (_, sql) in cms_migrate::MIGRATIONS {
        let args = target.psql(&["-v", "ON_ERROR_STOP=1", "-q"]);
        match exec_db(&target.password, &[], &args, Some(sql)) {
            Ok(out) if out.status.success() => {}
            Ok(out) => return Err(exit_code_of(out.status)),
            Err(_) => return Err(ExitCode::from(1)),
        }
    }
    Ok(())
}

fn apply_patch(target: &Target) -> bool {
    let Ok(sql) = std::fs::read_to_string(PATCH) else {
        return false;
    };
    succeeded(exec_db(
        &target.password,
        &[],
        &target.psql(&[]),
        Some(&sql),
    ))
}

fn succeeded(result: std::io::Result<std::process::Output>) -> bool {
    result.is_ok_and(|out| out.status.success())
}

fn exit_code_of(status: std::process::ExitStatus) -> ExitCode {
    ExitCode::from(
        status
            .code()
            .and_then(|code| u8::try_from(code).ok())
            .unwrap_or(1),
    )
}
