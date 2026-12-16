//! `ensure_ranking_paths_perms` and `ensure_generated_dir_perms`: the ranking paths handed to the
//! panel uid and the generated directory handed to the exposure reconciler.

use std::fs;
use std::path::Path;

use crate::log;
use crate::perms::{current_gid, env_number, privileged, run, stat};

/// `ensure_ranking_paths_perms`: the ranking volume, the logo mirror and config.toml's group.
pub fn ensure_ranking_paths_perms(root: &Path) {
    let uid = env_number("PANEL_UID", 1000);
    if run(&["docker", "info"]) {
        let _ = run(&["docker", "volume", "create", "cms-ranking-data"]);
        let script = format!("chown -R {uid}:{uid} /data && chmod -R u+rwX,go+rX /data");
        let ok = run(&[
            "docker",
            "run",
            "--rm",
            "-v",
            "cms-ranking-data:/data",
            "alpine",
            "sh",
            "-c",
            &script,
        ]);
        if !ok {
            log::warn(&format!(
                "cms-ranking-data may stay unwritable by the panel (uid {uid})"
            ));
        }
    } else {
        log::warn(&format!(
            "docker unreachable — cms-ranking-data was not handed to the panel (uid {uid})"
        ));
    }
    let mirror = root.join("config/assets");
    let _ = fs::create_dir_all(&mirror);
    let pair = format!("{uid}:{uid}");
    let text = mirror.display().to_string();
    if !run(&["chown", "-R", &pair, &text]) && !privileged(&["chown", "-R", &pair, &text]) {
        log::warn(&format!(
            "config/assets may stay unwritable by the panel (uid {uid})"
        ));
    }
    let toml = root.join("config.toml");
    if toml.is_file() {
        let text = toml.display().to_string();
        let group = uid.to_string();
        if !run(&["chgrp", &group, &text]) {
            let _ = privileged(&["chgrp", &group, &text]);
        }
        if !run(&["chmod", "g+w", &text]) {
            let _ = privileged(&["chmod", "g+w", &text]);
        }
    }
}

/// `ensure_generated_dir_perms`: the directory the exposure reconciler writes as the panel uid.
pub fn ensure_generated_dir_perms(root: &Path) {
    let uid = env_number("PANEL_UID", 1000);
    let gid = env_number("PANEL_GID", current_gid());
    let dir = root.join("config/generated");
    let _ = fs::create_dir_all(&dir);
    let text = dir.display().to_string();
    if let Some((owner, group, mode)) = stat(&dir)
        && owner == uid
        && group == gid
        && mode == 0o775
    {
        return;
    }
    let script = format!("chown -R {uid}:{gid} /g && chmod -R u+rwX,g+rwX /g");
    if run(&["docker", "info"]) {
        let ok = run(&[
            "docker",
            "run",
            "--rm",
            "--user",
            "0:0",
            "-v",
            &format!("{text}:/g"),
            "alpine",
            "sh",
            "-c",
            &script,
        ]);
        if !ok {
            log::warn(&format!(
                "config/generated may stay unwritable by the reconciler (uid {uid})"
            ));
        }
        return;
    }
    let pair = format!("{uid}:{gid}");
    if !run(&["chown", "-R", &pair, &text]) && !privileged(&["chown", "-R", &pair, &text]) {
        log::warn(&format!(
            "config/generated may stay unwritable by the reconciler (uid {uid})"
        ));
    }
    let _ = run(&["chmod", "-R", "u+rwX,g+rwX", &text]);
}
