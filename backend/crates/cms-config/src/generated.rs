//! The route artifacts under `config/generated/`: one line per front vhost and one placeholder file
//! per vhost, which the nginx front includes by exact name.

mod routes;

use std::path::Path;

use crate::doc::Doc;

/// The fragment a vhost includes by exact name when the registry names no exposure for it.
pub const PLACEHOLDER: &str = "# No registry exposure answers on this vhost. This file exists because the vhost includes it by exact name.\n";

/// The published map lines for the tree's own config.toml, with no environment lookup.
pub fn vhost_lines(root: &Path, doc: &Doc) -> Result<String, String> {
    routes::vhost_lines(root, doc)
}

pub fn write(root: &Path, doc: &Doc) -> Result<usize, String> {
    // One file on disk: the label that names a fragment and the paths it answers on cannot drift.
    let lines = routes::map::front_vhost_lines(root, doc)?;
    let dir = root.join("config/generated");
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("cannot create {}: {error}", dir.display()))?;
    write_file(&dir.join("front-vhosts.txt"), &format!("{lines}\n"))?;
    remove_locations(&dir)?;
    let mut written = 1;
    for line in lines.lines() {
        let (label, hostname) = label_and_hostname(line);
        if label.is_empty() || hostname.is_empty() {
            continue;
        }
        write_file(&dir.join(format!("locations-{label}.conf")), PLACEHOLDER)?;
        written += 1;
    }
    Ok(written)
}

fn label_and_hostname(line: &str) -> (&str, &str) {
    let mut fields = line.split('|');
    (
        fields.next().unwrap_or_default(),
        fields.next().unwrap_or_default(),
    )
}

/// A fragment for a vhost this config no longer maps would still be included by name, so the
/// previous run's files are cleared before the current ones are written.
fn remove_locations(dir: &Path) -> Result<(), String> {
    let entries = std::fs::read_dir(dir)
        .map_err(|error| format!("cannot read {}: {error}", dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|error| format!("cannot read {}: {error}", dir.display()))?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("locations-") && name.ends_with(".conf") {
            let path = entry.path();
            std::fs::remove_file(&path)
                .map_err(|error| format!("cannot remove {}: {error}", path.display()))?;
        }
    }
    Ok(())
}

fn write_file(path: &Path, body: &str) -> Result<(), String> {
    std::fs::write(path, body).map_err(|error| format!("cannot write {}: {error}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("cms-generated-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn every_mapped_vhost_gets_a_placeholder_beside_the_map() {
        let root = scratch("placeholders");
        let doc = Doc::parse(
            "[core]\nCMS_DOMAIN = \"cms.local\"\n[admin]\nADMIN_DOMAIN = \"admin.cms.local\"\nRANKING_DOMAIN = \"ranking.cms.local\"\n",
        );
        let written = write(&root, &doc).unwrap();
        let dir = root.join("config/generated");
        let map = std::fs::read_to_string(dir.join("front-vhosts.txt")).unwrap();
        let mapped = map
            .lines()
            .filter(|line| !label_and_hostname(line).1.is_empty())
            .count();
        assert_eq!(written, mapped + 1);
        for label in ["primary", "admin", "ranking"] {
            let path = dir.join(format!("locations-{label}.conf"));
            assert_eq!(std::fs::read_to_string(path).unwrap(), PLACEHOLDER);
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_leftover_fragment_is_cleared_before_the_new_ones_are_written() {
        let root = scratch("stale");
        let dir = root.join("config/generated");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("locations-dropped.conf"), "old\n").unwrap();
        let doc = Doc::parse("[core]\nCMS_DOMAIN = \"cms.local\"\n");
        write(&root, &doc).unwrap();
        assert!(!dir.join("locations-dropped.conf").exists());
        assert!(dir.join("locations-primary.conf").exists());
        std::fs::remove_dir_all(&root).unwrap();
    }
}
