//! `./cms tool admin-container`: which admin-panel container the migration path may exec into.
//! `scripts/__admin_container.sh`'s answer, in its order: the `CMS_ADMIN_CONTAINER` override, the
//! running container so a blue-green colour B is picked while colour A is stopped, and the default
//! name so callers can explain themselves when nothing runs.

use std::process::{Command, Stdio};

/// The compose names a running admin container can have, in the order the script tries them: colour
/// A first, so a stack with both running keeps the name it had before the swap.
pub const CANDIDATES: [&str; 2] = ["cms-admin-panel-next", "cms-admin-panel-next-b"];

pub fn answer() -> String {
    if let Some(name) = non_empty("CMS_ADMIN_CONTAINER") {
        return name;
    }
    let running = running_names();
    for candidate in CANDIDATES {
        if running.lines().any(|line| line == candidate) {
            return candidate.to_owned();
        }
    }
    CANDIDATES[0].to_owned()
}

fn non_empty(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|value| !value.is_empty())
}

fn running_names() -> String {
    Command::new("docker")
        .args(["ps", "--format", "{{.Names}}"])
        .stderr(Stdio::null())
        .output()
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_running_candidate_list_tries_colour_a_before_colour_b() {
        assert_eq!(CANDIDATES, ["cms-admin-panel-next", "cms-admin-panel-next-b"]);
    }
}
