//! The fixed text and argv of `./cms funnel`, as `scripts/__funnel.sh` wrote them: the log lines,
//! the usage lines (re-baselined to the command the operator types), the two funnel rows, the
//! tailscale argv each verb spawns and the awk program that reads the rendered nginx config.

/// The `.env` the funnel settings are read from, relative to the repo root.
pub const ENV_FILE: &str = ".env";
/// The basic-auth file the proxy reads, relative to the repo root.
pub const HTPASSWD: &str = "config/funnel.htpasswd";
/// `FUNNEL_PROXY_CONTAINER`'s default: the container whose rendered config `status` reads.
pub const DEFAULT_PROXY_CONTAINER: &str = "cms-nginx-contest";
/// The usage lines the script printed with its own `$0` (`<tree>/scripts/__funnel.sh`); the
/// captures say `./cms funnel`, the command the operator types, like the doctor/secrets classes.
pub const USAGE_PASSWD: &str = "usage: ./cms funnel passwd <user> [password]";
pub const USAGE_VERB: &str = "usage: ./cms funnel [setup|remove|status|passwd <user> [pw]]";
/// `require_ready`'s first refusal: `command -v tailscale` found nothing.
pub const TAILSCALE_MISSING: &str = "tailscale CLI missing";
/// `require_ready`'s second refusal; `$ADMIN_ENV` is `ENV_FILE`.
pub const NOT_ENABLED: &str = "set FUNNEL_ENABLED=true in .env first";
/// `ensure_htpasswd`'s refusal; `$HTPASSWD` is `HTPASSWD`.
pub const NO_CREDENTIALS: &str = "no valid credentials in config/funnel.htpasswd — run: ./cms funnel passwd <user>";
/// The password floor and the retry line the prompt loop prints after a short answer.
pub const PASSWORD_SHORT: &str = "password must be at least 8 characters";
/// The fallback warning when the host `openssl passwd -apr1` answered nothing.
pub const OPENSSL_FALLBACK: &str = "host openssl unavailable — using httpd:alpine container";
/// `cmd_setup`'s closing note.
pub const PORTAINER_NOTE: &str = "note: funnel serves only ports 443/8443/10000 — 443 is typically Portainer's";
/// `cmd_status`'s header above the planned mapping.
pub const MAPPING_HEADER: &str = "--- planned funnel mapping ---";
/// `_log_client_identity`'s label, padded to 28 columns by the caller.
pub const CLIENT_IDENTITY: &str = "client identity:";

/// `cmd_passwd`'s two closing lines after the file is written.
pub fn written(user: &str) -> String {
    format!("credentials written to {HTPASSWD} (user: {user})")
}

/// The `cmd_setup` registration line for one row.
pub fn funnel_line(public_port: &str, listen: &str, label: &str) -> String {
    format!("funnel :{public_port} -> 127.0.0.1:{listen} ({label}, basic-auth protected)")
}

/// `log_die`'s message for a failed `ts_run funnel --bg`: `$label` and the ACL advice.
pub fn registration_failed(label: &str) -> String {
    format!("funnel registration failed for {label} — check that funnel is allowed in your tailnet ACL policy")
}

/// `cmd_remove`'s line for one row.
pub fn removing(public_port: &str, label: &str) -> String {
    format!("removing funnel on :{public_port} ({label})")
}

/// `cmd_passwd`'s ending hint.
pub fn recreate_proxy() -> &'static str {
    "recreate the proxy to pick them up: ./cms deploy contest --img"
}

/// `log_die`'s message for a username carrying a colon.
pub fn colon_user(user: &str) -> String {
    format!("htpasswd forbids ':' in username: {user}")
}

/// The prompt loop's warning: the attempt count is how many have been tried so far.
pub fn attempt_warning(attempts: u32) -> String {
    format!("{PASSWORD_SHORT} (attempt {attempts}/3)")
}

/// The prompt printed before one silent read.
pub fn password_prompt(user: &str) -> String {
    format!("Password for {user}: ")
}

/// `cmd_status`'s `htpasswd present (<user>)` line; `user` is the first field before `:`.
pub fn htpasswd_present(user: &str) -> String {
    format!("htpasswd present ({user})")
}

/// `cmd_status`'s warning when the file has no valid line.
pub const NO_CREDENTIALS_YET: &str = "no credentials yet: ./cms funnel passwd <user>";

/// The three non-pass client-identity verdicts, verbatim.
pub fn identity_unknown(container: &str) -> String {
    format!("UNKNOWN (cannot read the rendered config from {container})")
}
pub const IDENTITY_NOT_RENDERED: &str =
    "NOT RENDERED (FUNNEL_ENABLED is false, so no funnel gateway exists)";
pub const IDENTITY_PASS: &str = "PASS (both funnel gateways rewrite the client from the trusted hop)";
/// The WARN prefix; the caller appends the offending listen lines with spaces removed and newlines
/// turned into single spaces.
pub const IDENTITY_WARN_PREFIX: &str = "WARN (a funnel gateway keeps the shared peer address: ";

/// `ts_run funnel --bg --https="<fp>" "http://127.0.0.1:<lp>"`.
pub fn funnel_up_args(public_port: &str, listen: &str) -> Vec<String> {
    vec![
        "funnel".to_owned(),
        "--bg".to_owned(),
        format!("--https={public_port}"),
        format!("http://127.0.0.1:{listen}"),
    ]
}

/// `ts_run funnel --https="<fp>" off`.
pub fn funnel_off_args(public_port: &str) -> Vec<String> {
    vec![
        "funnel".to_owned(),
        format!("--https={public_port}"),
        "off".to_owned(),
    ]
}

/// One row of `funnel_ports`: the public port, the loopback port it points at, and the label.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Row {
    pub public_port: String,
    pub listen: String,
    pub label: &'static str,
}

impl Row {
    /// `printf '  https://%s:%-6s %s\n' "${fqdn#.}" "$fp" "$label"`: the port is left-justified in
    /// six columns, so the label starts at column 26 for a 4-digit port.
    pub fn public_url(&self, fqdn: &str) -> String {
        let bare = fqdn.trim_start_matches('.');
        format!("  https://{bare}:{:<6} {}", self.public_port, self.label)
    }

    /// `printf '  https://<node>.ts.net:%-6s -> 127.0.0.1:%-6s (%s)\n' "$fp" "$lp" "$label"`.
    pub fn planned(&self) -> String {
        format!(
            "  https://<node>.ts.net:{:<6} -> 127.0.0.1:{:<6} ({})",
            self.public_port, self.listen, self.label
        )
    }
}

/// The `  %-28s` prefix every client-identity line starts with: the label left-justified in 28
/// columns after two leading spaces (bash `printf` pads to the width, never truncates).
pub fn identity_label() -> String {
    format!("  {CLIENT_IDENTITY:<28}")
}

/// `grep -qE '^[a-zA-Z0-9_.]+:'` over the whole text: a line whose user-name run is followed by
/// a colon. `ensure_htpasswd`'s `[ -s ] && grep -qE` and `cmd_status`'s first-line read both use it.
pub fn has_valid_line(text: &str) -> bool {
    text.split('\n').any(valid_line)
}

/// The `cut -d: -f1 | head -1` user: the text before the first colon of the first line.
pub fn first_user(text: &str) -> &str {
    let line = text.split('\n').next().unwrap_or("");
    line.split(':').next().unwrap_or("")
}

/// One line against `^[a-zA-Z0-9_.]+:`: a non-empty run of word characters (`[A-Za-z0-9_]` or `.`)
/// immediately followed by a colon.
pub fn valid_line(line: &str) -> bool {
    let line = line.strip_suffix('\r').unwrap_or(line);
    let run = line
        .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '.'))
        .unwrap_or(line.len());
    run > 0 && line[run..].starts_with(':')
}

/// `grep -o '"DNSName": *"[^"]*"'` on one line: every occurrence, in order, of the literal
/// `"DNSName":`, zero or more spaces, then a double-quoted value.
pub fn dns_names_in(line: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = line;
    while let Some(at) = rest.find("\"DNSName\":") {
        let after = &rest[at + "\"DNSName\":".len()..];
        let trimmed = after.trim_start_matches(' ');
        if let Some(quoted) = trimmed.strip_prefix('"') {
            if let Some(end) = quoted.find('"') {
                found.push(quoted[..end].to_owned());
                rest = &quoted[end + 1..];
                continue;
            }
        }
        rest = after;
    }
    found
}

/// The awk program `_log_client_identity` feeds the rendered config, line for line: it starts at
/// each `server {` line, remembers the last `listen 889[23];` line inside the block, counts every
/// brace in the block, and at depth 0 prints the remembered line when the block body carries no
/// `real_ip_header`.
pub fn unrewritten_listens(config: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut in_block = false;
    let mut depth: i32 = 0;
    let mut body = String::new();
    let mut port = String::new();
    for line in config.split('\n') {
        if is_server_start_line(line) {
            in_block = true;
            depth = 0;
            body.clear();
            port.clear();
        }
        if !in_block {
            continue;
        }
        if is_listen_port_line(line) {
            port = line.to_owned();
        }
        for ch in line.chars() {
            match ch {
                '{' => depth += 1,
                '}' => depth -= 1,
                _ => {}
            }
        }
        body.push('\n');
        body.push_str(line);
        if depth == 0 {
            if !port.is_empty() && !body.contains("real_ip_header") {
                out.push(port.clone());
            }
            in_block = false;
        }
    }
    out
}

/// `/server[[:space:]]*\{/` on one line: the literal `server`, whitespace (which the line's own
/// newline is on a complete line), then `{`.
fn is_server_start_line(line: &str) -> bool {
    let Some(at) = line.find("server") else {
        return false;
    };
    let rest = &line[at + "server".len()..];
    rest.trim_start_matches([' ', '\t', '\r']).starts_with('{')
}

/// `/listen[[:space:]]+889[23][;[:space:]]/` anywhere in the line.
fn is_listen_port_line(line: &str) -> bool {
    let Some(at) = line.find("listen") else {
        return false;
    };
    let after = &line[at + "listen".len()..];
    let digits = after.trim_start_matches([' ', '\t', '\n', '\r']);
    if digits.len() == after.len() {
        return false;
    }
    let rest = ["8892", "8893"]
        .iter()
        .find_map(|port| digits.strip_prefix(port));
    rest.is_some_and(|tail| tail.starts_with(|c: char| c == ';' || c.is_ascii_whitespace()))
}

/// `tr -d ' ' | tr '\n' ' '`: the WARN's list of offending lines, spaces dropped and line breaks
/// turned into single spaces.
pub fn warn_list(lines: &[String]) -> String {
    let joined = lines.join("\n");
    joined.replace(' ', "").replace('\n', " ")
}

/// The whole client-identity line (label + verdict) for a rendered config: NOT RENDERED when the
/// config lacks `listen 8892`, PASS when every funnel block rewrites the client, else WARN with
/// the offending listen lines (spaces dropped, newlines as spaces).
pub fn identity_for_config(config: &str) -> String {
    let label = identity_label();
    if !config.contains("listen 8892") {
        return format!("{label}{IDENTITY_NOT_RENDERED}");
    }
    let offending = unrewritten_listens(config);
    if offending.is_empty() {
        return format!("{label}{IDENTITY_PASS}");
    }
    format!("{label}{IDENTITY_WARN_PREFIX}{})", warn_list(&offending))
}

/// The `docker exec … cat /etc/nginx/conf.d/default.conf` read the identity check makes; an empty
/// answer is the script's UNKNOWN arm.
pub fn identity_unknown_line(container: &str) -> String {
    format!("{}{}", identity_label(), identity_unknown(container))
}
