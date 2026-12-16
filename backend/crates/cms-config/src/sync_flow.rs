//! `main()` of the config sync, in the reference's order: bootstrap, the four migrations, the
//! secret pass, profile resolution and validation, the wiring renders, the derived domains and
//! proxy cap, the two env files, the split-file migration, the logo, the injection and the ranking
//! credential, the permission fixes, the count and the warn-only preflight.

use std::fs;
use std::path::{Path, PathBuf};

use crate::doc::Doc;
use crate::sync_flow_after::{after_validate, validate};
use crate::sync_flow_boot::{bootstrap, ensure_cms_toml, resolve_profile, secrets};
use crate::sync_flow_migrate::migrate;
use crate::sync_log;

pub struct Flags {
    pub dry_run: bool,
    pub no_secrets: bool,
}

/// Writes the migrated document back to `config.toml` when it differs from what is on disk, the
/// way the reference rewrote the file at each migration step. A dry run never writes.
pub fn persist(root: &Path, text: &str, flags: &Flags) {
    if flags.dry_run {
        return;
    }
    let path: PathBuf = root.join("config.toml");
    if fs::read_to_string(&path).is_ok_and(|current| current == text) {
        return;
    }
    if fs::write(&path, text).is_err() {
        crate::log::error("cannot write config.toml");
    }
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
    persist(root, &text, flags);
    let mut doc = Doc::parse_warn(&text);
    ensure_cms_toml(root);
    let generated = if flags.no_secrets {
        0
    } else {
        secrets(&mut doc, &mut text, flags)
    };
    persist(root, &text, flags);
    if let Err(code) = resolve_profile(&mut doc, flags) {
        return code;
    }
    if let Err(code) = validate(root, &doc, flags) {
        return code;
    }
    after_validate(root, doc, text, flags, generated)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn real_run() -> Flags {
        Flags {
            dry_run: false,
            no_secrets: true,
        }
    }

    #[test]
    fn a_real_run_writes_the_migrated_document_back() {
        let dir =
            std::env::temp_dir().join(format!("cms_sync_flow_persist_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("config.toml"), "[core]\nA = \"1\"\n").unwrap();
        persist(&dir, "[core]\nA = \"2\"\n", &real_run());
        assert_eq!(
            fs::read_to_string(dir.join("config.toml")).unwrap(),
            "[core]\nA = \"2\"\n"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_dry_run_never_writes_the_document() {
        let dir = std::env::temp_dir().join(format!("cms_sync_flow_dry_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("config.toml"), "[core]\nA = \"1\"\n").unwrap();
        let flags = Flags {
            dry_run: true,
            no_secrets: true,
        };
        persist(&dir, "[core]\nA = \"2\"\n", &flags);
        assert_eq!(
            fs::read_to_string(dir.join("config.toml")).unwrap(),
            "[core]\nA = \"1\"\n"
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
