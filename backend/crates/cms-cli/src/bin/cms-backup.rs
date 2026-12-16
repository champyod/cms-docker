//! `./cms backup`: the `make backup` dispatcher — a running `cms-monitor` container takes the
//! backup through `docker exec`, otherwise the repo's `scripts/__backup.sh` runs directly under
//! `BACKUP_HOST_DIR` (default `<repo>/backups`), otherwise the recipe's refusal, exit 1.

use std::process::ExitCode;

fn main() -> ExitCode {
    let root = cms_cli::backup::repo_root();
    ExitCode::from(cms_cli::backup::run(&root))
}
