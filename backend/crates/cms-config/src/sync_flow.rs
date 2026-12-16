//! `main()` of the config sync, in the reference's order: bootstrap, the four migrations, the
//! secret pass, profile resolution and validation, the wiring renders, the derived domains and
//! proxy cap, the two env files, the split-file migration, the logo, the injection and the ranking
//! credential, the permission fixes, the count and the warn-only preflight.

use std::path::Path;

use crate::doc::Doc;
use crate::sync_flow_after::{after_validate, validate};
use crate::sync_flow_boot::{bootstrap, ensure_cms_toml, resolve_profile, secrets};
use crate::sync_flow_migrate::migrate;
use crate::sync_log;

pub struct Flags {
    pub dry_run: bool,
    pub no_secrets: bool,
}

/// Runs the whole sync for the tree at `root` and answers the process exit code.
pub fn run(root: &Path, flags: &Flags) -> u8 {
    let Some(mut text) = bootstrap(root) else {
        return 1;
    };
    if let Err(code) = sync_log::abort_on_bind_mode(&text) {
        return code;
    }
    if let Err(code) = migrate(root, &mut text, flags) {
        return code;
    }
    let mut doc = Doc::parse_warn(&text);
    ensure_cms_toml(root);
    let generated = if flags.no_secrets {
        0
    } else {
        secrets(&mut doc, &mut text, flags)
    };
    if let Err(code) = resolve_profile(&mut doc, flags) {
        return code;
    }
    if let Err(code) = validate(root, &doc, flags) {
        return code;
    }
    after_validate(root, doc, text, flags, generated)
}
