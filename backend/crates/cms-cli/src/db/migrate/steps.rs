//! `db migrate`'s step half, run here instead of through the deleted migrate script's `run_step`:
//! the two idempotent make targets in order, the script's blank-line and `== [name] ==` framing, its
//! `[INFO] <name> OK` line, and its one `[FAIL]` sentence when a target exits non-zero.

use std::io::Write;
use std::process::ExitCode;

/// The two targets `./cms`' own lifecycle runs, in that order: `cms-init` creates the core schema
/// when it is absent; `prisma-sync` bootstraps the roles, resolves the P3005 baseline, deploys the
/// migration history (which is where ENABLE+FORCE RLS lands) and seeds permissions.
pub const STEPS: [(&str, &str); 2] = [
    ("cms-init", "cms-init (base schema)"),
    (
        "prisma-sync",
        "prisma-sync (roles, migration history, RLS, permissions)",
    ),
];

/// Runs each step in order and stops at the first failure. `make` inherits stdout and stderr, as
/// the script's bare `make "$target"` did.
pub fn run() -> ExitCode {
    let database = database();
    for (target, name) in STEPS {
        print!("\n== [{name}] ==\n");
        let _ = std::io::stdout().flush();
        if !succeeded(std::process::Command::new("make").arg(target).status()) {
            eprintln!("[FAIL] {}", failure(target, &database));
            return ExitCode::from(1);
        }
        println!("[INFO] {name} OK");
    }
    ExitCode::SUCCESS
}

/// The sentence a failed target prints: the step that ran, the database it was migrating, and the
/// fact that a fix may be re-run from the start because both steps are idempotent.
pub fn failure(target: &str, database: &str) -> String {
    format!(
        "\"make {target}\" failed — {database} may be PARTIALLY migrated. Re-run after fixing the \
         error; both steps are idempotent."
    )
}

fn succeeded(result: std::io::Result<std::process::ExitStatus>) -> bool {
    result.is_ok_and(|status| status.success())
}

fn database() -> String {
    let text = std::fs::read_to_string(".env").unwrap_or_default();
    crate::dotenv::value_or(&text, "POSTGRES_DB", "cmsdb")
}
