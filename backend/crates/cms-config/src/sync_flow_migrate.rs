//! The four migrations and the two drops, in the reference's order, as the whole sync runs them.

use std::fs;
use std::path::Path;

use crate::doc::Doc;
use crate::log;
use crate::{db_migrate, missing, retired, stale, sync_log, sync_log_data, sync_missing};

const EXAMPLE: &str = "config.toml.example";

/// `Err` is a refusal that stops the run; its lines were already printed.
pub fn migrate(root: &Path, text: &mut String, flags: &crate::sync_flow::Flags) -> Result<(), u8> {
    if flags.dry_run {
        sync_log::dry_run_db(text)?;
        sync_log::dry_run_retired(text)?;
        let example = fs::read_to_string(root.join(EXAMPLE)).unwrap_or_default();
        sync_missing::missing_keys(text, &example, true);
        sync_log::dead_keys(text, true);
        sync_log::stale_copies(text);
        return Ok(());
    }
    let keys = sync_log::moved_db_keys(text);
    if let Err(message) = db_migrate::migrate(&Doc::parse(text), text) {
        return Err(log::die(&message, 1));
    }
    sync_log::real_db_keys(&keys);
    let before_retired = text.clone();
    if let Err(message) = retired::migrate(&Doc::parse(text), text) {
        return Err(log::die(&message, 1));
    }
    if *text != before_retired && sync_log_data::real_retired(&before_retired, text).is_err() {
        return Err(1);
    }
    let example = fs::read_to_string(root.join(EXAMPLE)).unwrap_or_default();
    sync_missing::missing_keys(text, &example, false);
    let added = missing::migrate(text, &example);
    if added.1 > 0 {
        *text = added.0;
    }
    sync_log::dead_keys(text, false);
    retired::retire_dead(text);
    sync_log::stale_copies(text);
    stale::drop_copies(text);
    Ok(())
}
