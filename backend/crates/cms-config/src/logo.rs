//! `sync_ranking_logo`: the logo file `[admin] RANKING_LOGO_PATH` names is hot-swapped into the
//! ranking container with `docker cp`, or written into the `cms-ranking-data` volume through an
//! alpine helper. Every docker call is the reference's own argv.

use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use crate::log;

const CONTAINER: &str = "cms-ranking-web-server";
const DEFAULT_LIB_DIR: &str = "/var/local/lib/cms/ranking";
const MAX_BYTES: u64 = 5_242_880;
const ALLOWED: [&str; 4] = ["png", "jpg", "gif", "bmp"];

pub struct Settings {
    pub src: String,
    pub ext: String,
    pub lib_dir: String,
}

pub fn sync(root: &Path, doc: &crate::doc::Doc, dry_run: bool) {
    let raw = doc.get("admin", "RANKING_LOGO_PATH").unwrap_or("");
    if raw.is_empty() {
        log::info("RANKING_LOGO_PATH empty — skipping logo sync (fallback static logo)");
        return;
    }
    let src = resolve_source(root, raw);
    if dry_run {
        println!("Would sync ranking logo: {src} → ranking volume logo.* (overwrite, cleanup old)");
        return;
    }
    if !Path::new(&src).is_file() {
        log::warn(&format!(
            "RANKING_LOGO_PATH file not found: {src} — skipping logo sync"
        ));
        return;
    }
    let mut ext = src.rsplit('.').next().unwrap_or("").to_lowercase();
    if src.contains('/') && !src.rsplit('/').next().unwrap_or("").contains('.') {
        ext = String::new();
    }
    if ext == "jpeg" {
        ext = "jpg".to_string();
    }
    if !ALLOWED.contains(&ext.as_str()) {
        log::warn(&format!(
            "RANKING_LOGO_PATH unsupported extension '.{ext}' (allowed: png/jpg/gif/bmp) — skipping"
        ));
        return;
    }
    let size = fs::metadata(&src).map(|meta| meta.len()).unwrap_or(0);
    if size > MAX_BYTES {
        log::warn(&format!(
            "Logo file too large ({size} bytes > 5MB) — skipping"
        ));
        return;
    }
    let lib_dir = doc
        .get("admin", "CMS_RANKING_LIB_DIR")
        .filter(|value| !value.is_empty())
        .unwrap_or(DEFAULT_LIB_DIR)
        .to_string();
    let settings = Settings { src, ext, lib_dir };
    log::info(&format!(
        "Syncing ranking logo: {} → {}/logo.{} (hot-swap)",
        settings.src, settings.lib_dir, settings.ext
    ));
    if running() {
        copy_into_container(&settings);
    }
    if !running() || !exists_in_container(&settings) {
        crate::logo_volume::fallback(&settings);
    }
    log::info("Logo sync done — refresh Ranking page (hard reload) to verify /logo");
}

fn resolve_source(root: &Path, raw: &str) -> String {
    let expanded = match raw.strip_prefix('~') {
        Some(rest) => match std::env::var("HOME") {
            Ok(home) => format!("{home}{rest}"),
            Err(_) => raw.to_string(),
        },
        None => raw.to_string(),
    };
    if expanded.starts_with('/') {
        expanded
    } else {
        root.join(expanded).display().to_string()
    }
}

fn names() -> String {
    Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default()
}

fn running() -> bool {
    names().lines().any(|line| line == CONTAINER)
}

fn exists_in_container(settings: &Settings) -> bool {
    let target = format!("{}/logo.{}", settings.lib_dir, settings.ext);
    Command::new("docker")
        .args(["exec", CONTAINER, "test", "-f", &target])
        .status()
        .is_ok_and(|status| status.success())
}

fn copy_into_container(settings: &Settings) {
    let dir = &settings.lib_dir;
    let dest = format!("{CONTAINER}:{dir}/logo.{}", settings.ext);
    let _ = quiet(
        ["exec", CONTAINER, "sh", "-c", &rm_all(dir)]
            .iter()
            .copied(),
    );
    if quiet(["cp", &settings.src, &dest].iter().copied()) {
        let clean = keep_only(dir, &settings.ext);
        let _ = quiet(["exec", CONTAINER, "sh", "-c", &clean].iter().copied());
        log::info(&format!(
            "Logo hot-swapped via docker cp into {dest} (old logo.* cleaned)"
        ));
    } else {
        log::warn("docker cp failed — trying volume mountpoint fallback");
    }
}

fn rm_all(dir: &str) -> String {
    format!(
        "rm -f {dir}/logo.png {dir}/logo.jpg {dir}/logo.gif {dir}/logo.bmp 2>/dev/null; mkdir -p {dir}"
    )
}

fn keep_only(dir: &str, ext: &str) -> String {
    format!(
        "for f in {dir}/logo.png {dir}/logo.jpg {dir}/logo.gif {dir}/logo.bmp; do [ \"$f\" = \"{dir}/logo.{ext}\" ] || rm -f \"$f\"; done"
    )
}

pub(crate) fn quiet<'a>(args: impl Iterator<Item = &'a str>) -> bool {
    let output = Command::new("docker")
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    let _ = std::io::stdout().flush();
    output.is_ok_and(|status| status.success())
}
