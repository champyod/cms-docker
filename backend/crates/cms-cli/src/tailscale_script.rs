//! The fixed text and argv of `./cms tailscale`, as `scripts/__tailscale_serve.sh` wrote them: the
//! log lines, the three serve rows, the serve argv per verb, the config.toml bind rewrite and the
//! usage line (re-baselined to the command the operator types, like the doctor/secrets/funnel
//! classes).

/// The `.env` the `TS_HTTPS_*` and `*_PORT_EXTERNAL` keys are read from, relative to the repo root.
pub const ENV_FILE: &str = ".env";
/// The config the `--hide-ports` rewrite edits, relative to the repo root.
pub const CONFIG_TOML: &str = "config.toml";
/// The backend port the `ranking` row falls back to in `setup` when its `.env` key is empty.
pub const DEFAULT_RANKING_BACKEND: &str = "8891";
/// The three bind keys `--hide-ports` moves to loopback, in the script's order.
pub const HIDE_KEYS: [&str; 3] = ["ADMIN_NEXT_BIND_IP", "ADMIN_BIND_IP", "RANKING_BIND_IP"];
/// The usage line the script printed with its own `$0` (`<tree>/scripts/__tailscale_serve.sh`); the
/// captures say `./cms tailscale`, the command the operator types.
pub const USAGE_VERB: &str = "usage: ./cms tailscale [setup [--hide-ports] [--redeploy]|remove|status]";
/// `require_ts`'s first refusal: `command -v tailscale` found nothing.
pub const TAILSCALE_MISSING: &str =
    "tailscale CLI not found on host — install it and run 'tailscale up' first";
/// `require_ts`'s second refusal: `tailscale status` exited non-zero.
pub const DAEMON_DOWN: &str = "tailscale daemon not connected — run 'sudo tailscale up' first";
/// `cmd_setup`'s refusal when `config.toml` is absent under `--hide-ports`.
pub const CONFIG_MISSING: &str = "config.toml missing";
/// `cmd_setup`'s closing INFO when the bind keys were already loopback.
pub const ALREADY_LOOPBACK: &str = "raw ports already bound to loopback";
/// `cmd_setup`'s INFO after the rewrite and the config sync.
pub const BINDS_MOVED: &str = "bind addresses moved to 127.0.0.1 in config.toml";
/// The WARN when `./cms config sync --no-secrets` failed after the rewrite.
pub const SYNC_FAILED: &str = "config sync after bind update failed";
/// `cmd_setup`'s INFO before the redeploy `make`.
pub const RECREATING: &str = "Recreating admin stack with loopback binds ...";
/// `cmd_setup`'s closing INFO when `--redeploy` was not given.
pub const APPLY_HINT: &str = "Apply new binds with: ./cms deploy admin --img";
/// `cmd_status`'s refusal when neither tailscale serve status call succeeded.
pub const STATUS_UNAVAILABLE: &str = "unable to query tailscale serve status";
/// `cmd_status`'s header above the planned mapping.
pub const PLANNED_HEADER: &str = "Planned mapping:";

/// The `cmd_setup` INFO line for one row; the two spaces before `(` are the script's own.
pub fn serve_line(https_port: &str, backend_port: &str, label: &str) -> String {
    format!("tailscale serve --https={https_port} -> 127.0.0.1:{backend_port}  ({label})")
}

/// `cmd_setup`'s DRY_RUN line for one row.
pub fn would_serve(https_port: &str, backend_port: &str) -> String {
    format!("  would run: tailscale serve --bg --https={https_port} http://127.0.0.1:{backend_port}")
}

/// `cmd_setup`'s refusal when `ts_run serve --bg` failed for one row.
pub fn serve_failed(label: &str, https_port: &str) -> String {
    format!("failed to register serve for {label} (port {https_port})")
}

/// `cmd_setup`'s URL line: `$fqdn` had every dot stripped (`tr -d '.'`), and `${fqdn#.}` drops one
/// leading dot — a no-op once the dots are gone; kept here for the one shape it could still take.
pub fn url_base(fqdn: &str) -> String {
    format!("URL base: https://{}:<port> per mapping above", fqdn.strip_prefix('.').unwrap_or(fqdn))
}

/// `cmd_setup`'s refusal when a bind key is absent from `config.toml`.
pub fn key_absent(key: &str) -> String {
    format!("{key} is absent from config.toml — run './cms config sync' to add it, then retry --hide-ports")
}

/// The python rewrite's refusal when a key the `grep` saw is not found by its own pattern.
pub fn key_not_found(key: &str, path: &str) -> String {
    format!("{key} not found in {path} — refusing to append an unread key")
}

/// `cmd_remove`'s INFO line for one row.
pub fn removing(https_port: &str, label: &str) -> String {
    format!("removing serve on :{https_port} ({label})")
}

/// `cmd_remove`'s DRY_RUN line for one row.
pub fn would_off(https_port: &str) -> String {
    format!("  would run: tailscale serve --https={https_port} off")
}

/// `printf '  https://<node>.ts.net:%-6s -> 127.0.0.1:%-6s (%s)\n' <hp> <bp> <label>`: both ports
/// are left-justified in six columns, so an empty backend port prints six spaces.
pub fn planned(https_port: &str, backend_port: &str, label: &str) -> String {
    format!(
        "  https://<node>.ts.net:{https_port:<6} -> 127.0.0.1:{backend_port:<6} ({label})"
    )
}

/// `ts_run serve --bg --https="<hp>" "http://127.0.0.1:<bp>"`.
pub fn serve_up_args(https_port: &str, backend_port: &str) -> Vec<String> {
    vec![
        "serve".to_owned(),
        "--bg".to_owned(),
        format!("--https={https_port}"),
        format!("http://127.0.0.1:{backend_port}"),
    ]
}

/// `ts_run serve --https="<hp>" off`.
pub fn serve_off_args(https_port: &str) -> Vec<String> {
    vec![
        "serve".to_owned(),
        format!("--https={https_port}"),
        "off".to_owned(),
    ]
}

/// The two argv `ts_run` tries, in order: `tailscale <args>` then the privileged form
/// `sudo tailscale <args>` (as root the privileged form is `tailscale <args>` itself).
pub fn privileged_tailscale_args(args: &[String]) -> Vec<String> {
    let mut out = Vec::with_capacity(args.len() + 1);
    out.push("tailscale".to_owned());
    out.extend(args.iter().cloned());
    out
}

/// One row of `serve_map`: the public https port, the backend port it points at (which `setup`
/// fills with `DEFAULT_RANKING_BACKEND` when empty, and `status` prints empty as six spaces), and
/// the label.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Row {
    pub https_port: String,
    pub backend_port: String,
    pub label: &'static str,
}

/// `serve_map`: the three rows, each https port from `.env` with its default, each backend port
/// from `.env` raw (absent → empty).
pub fn serve_map(root: &std::path::Path, env_val: &dyn Fn(&str) -> Option<String>) -> Vec<Row> {
    let _ = root;
    let https_or = |key: &str, fallback: &str| {
        env_val(key)
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| fallback.to_owned())
    };
    let backend_of = |key: &str| env_val(key).unwrap_or_default();
    vec![
        Row {
            https_port: https_or("TS_HTTPS_PANEL", "8843"),
            backend_port: backend_of("ADMIN_NEXT_PORT_EXTERNAL"),
            label: "admin-panel",
        },
        Row {
            https_port: https_or("TS_HTTPS_CLASSIC", "8844"),
            backend_port: backend_of("ADMIN_PORT_EXTERNAL"),
            label: "classic-admin",
        },
        Row {
            https_port: https_or("TS_HTTPS_RANKING", "8845"),
            backend_port: backend_of("RANKING_PORT_EXTERNAL"),
            label: "ranking",
        },
    ]
}

/// `grep -qE "^${key}[[:space:]]*="` on one line.
pub fn line_has_key(line: &str, key: &str) -> bool {
    let Some(rest) = line.strip_prefix(key) else {
        return false;
    };
    rest.trim_start_matches(|c: char| c.is_ascii_whitespace()).starts_with('=')
}

/// `grep -qE "^${key}[[:space:]]*=[[:space:]]*\"127\.0\.0\.1\""` on one line.
pub fn line_is_loopback(line: &str, key: &str) -> bool {
    let Some(rest) = line.strip_prefix(key) else {
        return false;
    };
    let rest = rest.trim_start_matches(|c: char| c.is_ascii_whitespace());
    let Some(rest) = rest.strip_prefix('=') else {
        return false;
    };
    let rest = rest.trim_start_matches(|c: char| c.is_ascii_whitespace());
    rest.starts_with("\"127.0.0.1\"")
}

/// A `grep`-style search: any line of `text` matches `predicate`.
pub fn any_line(text: &str, predicate: impl Fn(&str) -> bool) -> bool {
    text.split('\n').any(predicate)
}

/// One `re.subn(rf'^{key}\s*=.*$', f'{key} = "127.0.0.1"', text, count=1, flags=re.MULTILINE)`:
/// Python's `^` is a line start, `\s` is `[ \t\n\r\f\v]` (so it may cross a line break), `.*` stops
/// before the next `\n`, and only the first match is replaced. `Err` when nothing matched.
pub fn rewrite_bind_key(text: &str, key: &str) -> Result<String, ()> {
    let bytes = text.as_bytes();
    let mut start = 0usize;
    while start <= bytes.len() {
        if text[start..].starts_with(key) {
            let mut at = start + key.len();
            while at < bytes.len() && matches!(bytes[at], b' ' | b'\t' | b'\n' | b'\r' | 0x0c | 0x0b) {
                at += 1;
            }
            if at < bytes.len() && bytes[at] == b'=' {
                let mut end = at;
                while end < bytes.len() && bytes[end] != b'\n' {
                    end += 1;
                }
                let replacement = format!("{key} = \"127.0.0.1\"");
                let mut out = String::with_capacity(text.len() + replacement.len());
                out.push_str(&text[..start]);
                out.push_str(&replacement);
                out.push_str(&text[end..]);
                return Ok(out);
            }
        }
        match bytes[start..].iter().position(|&b| b == b'\n') {
            Some(offset) => start = start + offset + 1,
            None => break,
        }
    }
    Err(())
}

/// The python pass over the whole text: each `HIDE_KEYS` entry rewritten in order; `Err(key)` is
/// the first key whose pattern matched nothing.
pub fn rewrite_bind_keys(text: &str) -> Result<String, &'static str> {
    let mut out = text.to_owned();
    for key in HIDE_KEYS {
        out = rewrite_bind_key(&out, key).map_err(|_| key)?;
    }
    Ok(out)
}

/// `re.subn` replaces the match with the replacement text literally; Python's `re` also expands
/// backslash escapes in a replacement — `"127.0.0.1"` carries none, so `rewrite_bind_key`'s plain
/// string push is exact.
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_serve_line_keeps_two_spaces_before_the_label() {
        assert_eq!(
            serve_line("8843", "8891", "admin-panel"),
            "tailscale serve --https=8843 -> 127.0.0.1:8891  (admin-panel)"
        );
    }

    #[test]
    fn the_planned_line_pads_both_ports_to_six_columns() {
        assert_eq!(
            planned("8843", "8891", "admin-panel"),
            "  https://<node>.ts.net:8843   -> 127.0.0.1:8891   (admin-panel)"
        );
        assert_eq!(
            planned("8845", "", "ranking"),
            "  https://<node>.ts.net:8845   -> 127.0.0.1:       (ranking)"
        );
    }

    #[test]
    fn the_url_base_drops_a_leading_dot() {
        assert_eq!(url_base("nodetsnet"), "URL base: https://nodetsnet:<port> per mapping above");
        assert_eq!(url_base(".nodetsnet"), "URL base: https://nodetsnet:<port> per mapping above");
    }

    #[test]
    fn the_key_checks_are_line_anchored() {
        assert!(line_has_key("ADMIN_BIND_IP = \"0.0.0.0\"", "ADMIN_BIND_IP"));
        assert!(line_has_key("ADMIN_BIND_IP=\"0.0.0.0\"", "ADMIN_BIND_IP"));
        assert!(!line_has_key(" ADMIN_BIND_IP = \"0.0.0.0\"", "ADMIN_BIND_IP"));
        assert!(!line_has_key("# ADMIN_BIND_IP = \"0.0.0.0\"", "ADMIN_BIND_IP"));
        assert!(line_is_loopback("ADMIN_BIND_IP = \"127.0.0.1\"", "ADMIN_BIND_IP"));
        assert!(!line_is_loopback("ADMIN_BIND_IP = \"0.0.0.0\"", "ADMIN_BIND_IP"));
        assert!(!line_is_loopback("ADMIN_BIND_IP = 127.0.0.1", "ADMIN_BIND_IP"));
    }

    #[test]
    fn the_rewrite_replaces_the_first_match_line_only() {
        let text = "a = 1\nADMIN_BIND_IP = \"0.0.0.0\" # csv\nb = 2\nADMIN_BIND_IP = \"0.0.0.0\"\n";
        assert_eq!(
            rewrite_bind_key(text, "ADMIN_BIND_IP").unwrap(),
            "a = 1\nADMIN_BIND_IP = \"127.0.0.1\"\nb = 2\nADMIN_BIND_IP = \"0.0.0.0\"\n"
        );
        assert!(rewrite_bind_key("xADMIN_BIND_IP = 1\n", "ADMIN_BIND_IP").is_err());
    }

    #[test]
    fn the_rewrite_lets_python_whitespace_cross_a_line_break() {
        let text = "k = 0\nADMIN_BIND_IP\n= \"0.0.0.0\"\nz = 1\n";
        assert_eq!(
            rewrite_bind_key(text, "ADMIN_BIND_IP").unwrap(),
            "k = 0\nADMIN_BIND_IP = \"127.0.0.1\"\nz = 1\n"
        );
    }

    #[test]
    fn the_rewrite_keeps_a_missing_trailing_newline() {
        let text = "ADMIN_NEXT_BIND_IP = \"0.0.0.0\"\nADMIN_BIND_IP = \"0.0.0.0\"\nRANKING_BIND_IP = \"0.0.0.0\"";
        assert_eq!(
            rewrite_bind_keys(text).unwrap(),
            "ADMIN_NEXT_BIND_IP = \"127.0.0.1\"\nADMIN_BIND_IP = \"127.0.0.1\"\nRANKING_BIND_IP = \"127.0.0.1\""
        );
    }
}
