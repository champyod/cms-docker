//! The fixed text and the registry readers of `./cms worker`, as `scripts/__worker_tui.sh` wrote them:
//! the log lines, the list header and row format, the status cells, the usage and TUI refusal lines,
//! the `row_value` decoder and the section-scoped key read both registries go through (config.toml
//! `[worker]` as the source, the flat `.env` as its render).

/// The rendered tree keys: `.env` (the copy `__config_sync.sh` writes) and `config.toml` (the source).
pub const ENV_FILE: &str = ".env";
pub const CONFIG_TOML: &str = "config.toml";
/// The config.toml section the fleet registry rows live under.
pub const WORKER_SECTION: &str = "worker";
/// The key regex a registry row matches (`WORKER_[0-9]+`), as the script's awk receives it.
pub const WORKER_KEY: &str = "WORKER_[0-9]+";
/// The defaults `fleet_load` fills in when neither the shard nor the worker-wide key names a value.
pub const DEFAULT_MEMORY: &str = "512M";
pub const DEFAULT_CPU: &str = "0.5";
/// The keys whose value names the worker-wide memory and cpu limits.
pub const WORKER_MEMORY_LIMIT: &str = "WORKER_MEMORY_LIMIT";
pub const WORKER_CPU_LIMIT: &str = "WORKER_CPU_LIMIT";
/// The usage line the script printed with its own `$0`; the captures say `./cms worker`.
pub const USAGE_VERB: &str =
    "usage: ./cms worker [tui|attach [spec host port-spec]|deploy [all|shard|spec]|stop [all|shard|spec]|list]";
/// The bare `worker` refusal without a terminal, re-baselined the same way.
pub const TUI_NEEDS_TTY: &str = "interactive TUI needs a terminal — use: ./cms worker deploy|stop|list";
/// The script file `cms-worker` relays to while the interactive TUI and the mutating sub-verbs
/// (`deploy`, `stop`, `attach`) stay on the shell path.
pub const WORKER_SCRIPT: &str = "scripts/__worker_tui.sh";

/// The list header: `shard host port scope memory cpus state`, each column padded by the script's own
/// `printf '%-6s %-24s %-6s %-7s %-10s %-6s %s\n'`.
pub const LIST_HEADER: &str = "shard  host                     port   scope   memory     cpus   state";

/// `require_env_files`: `.env` first, then `config.toml`, each with the sync hint.
pub const ENV_MISSING: &str = ".env missing — run ./cms config sync first";
pub const CONFIG_MISSING: &str = "config.toml missing — run ./cms config sync first";
/// `registry_rows`' drift banner and closing hint.
pub const DRIFT_BANNER: &str = "registry drift: .env and config.toml disagree - config.toml wins";
pub const DRIFT_RECONCILE: &str = "reconcile with: ./cms config sync";

/// The ANSI colours the list cells carry: dim, green, red, yellow, reset.
pub const C_DIM: &str = "\x1b[2m";
pub const C_G: &str = "\x1b[32m";
pub const C_R: &str = "\x1b[31m";
pub const C_Y: &str = "\x1b[33m";
pub const C_0: &str = "\x1b[0m";

/// `drift`: `shard <k> is in config.toml but not in the .env render — run ./cms config sync`.
pub fn drift_toml_only(key: &str) -> String {
    format!("shard {key} is in config.toml but not in the .env render — run ./cms config sync")
}

/// `drift`: `shard <k> exists only in .env (<val>) and no config.toml row backs it - not in the fleet`.
pub fn drift_env_only(key: &str, env_value: &str) -> String {
    format!(
        "shard {key} exists only in .env ({env_value}) and no config.toml row backs it - not in the fleet"
    )
}

/// `drift`: `shard <k>: .env=<e> vs config.toml=<t>`.
pub fn drift_mismatch(key: &str, env_value: &str, toml_value: &str) -> String {
    format!("shard {key}: .env={env_value} vs config.toml={toml_value}")
}

/// `fleet_load`: `skipping bad port: WORKER_<idx>=<hp>`.
pub fn bad_port(idx: &str, host_port: &str) -> String {
    format!("skipping bad port: WORKER_{idx}={host_port}")
}

/// The status cell the script prints for a container state and its health word (`worker_status`):
/// running is UP unless its health is starting or unhealthy, exited/dead is EXITED, an absent
/// container is the dim dash, and any other state word is printed as it came.
pub fn status_cell(state: &str, health: &str) -> String {
    let painted = |colour: &str, text: &str| format!("{colour}{text}{C_0}");
    match state {
        "running" => match health {
            "healthy" | "none" => painted(C_G, "● UP"),
            "starting" => painted(C_Y, "◐ STARTING"),
            "unhealthy" => painted(C_R, "▲ UNHEALTHY"),
            _ => painted(C_G, "● UP"),
        },
        "exited" | "dead" => painted(C_R, "▲ EXITED"),
        "absent" => painted(C_DIM, "○ -"),
        other => painted(C_Y, &format!("◐ {other}")),
    }
}

/// `list_plain`'s row: `printf '%-6s %-24s %-6s %-7s %-10s %-6s %b\n'` with the scope word from the
/// row's local flag and the status cell as the `%b` argument (its ESC bytes pass through unescaped).
pub fn list_row(row: &[String], state: &str, health: &str) -> String {
    let field = |i: usize| row.get(i).map(String::as_str).unwrap_or("");
    let scope = if field(3) == "1" { "local" } else { "remote" };
    format!(
        "{} {} {} {} {} {} {}",
        pad_right(field(0), 6),
        pad_right(field(1), 24),
        pad_right(field(2), 6),
        pad_right(scope, 7),
        pad_right(field(4), 10),
        pad_right(field(5), 6),
        status_cell(state, health)
    )
}

/// `printf '%-Ns'` pads on the right with spaces to N characters — the shell counts characters.
pub fn pad_right(text: &str, width: usize) -> String {
    let mut out = text.to_owned();
    for _ in text.chars().count()..width {
        out.push(' ');
    }
    out
}

/// `trim`: leading and trailing `[[:space:]]` stripped.
pub fn trim(text: &str) -> &str {
    text.trim_matches(|c: char| matches!(c, ' ' | '\t' | '\n' | '\r' | '\x0b' | '\x0c'))
}

/// `row_value`: trim, cut at the first `#`, trim, strip one layer of matching `"` or `'`, trim.
pub fn row_value(raw: &str) -> String {
    let trimmed = trim(raw);
    let before_comment = trimmed.split_once('#').map_or(trimmed, |(before, _)| before);
    trim(unquote(trim(before_comment))).to_owned()
}

/// One layer of matching quotes: `"…"` or `'…'` drops its first and last byte.
fn unquote(body: &str) -> &str {
    let quoted = (body.starts_with('"') && body.ends_with('"')) || (body.starts_with('\'') && body.ends_with('\''));
    if quoted && body.len() >= 2 {
        &body[1..body.len() - 1]
    } else {
        body
    }
}

/// `registry_keys FILE key-regex section`: `key<TAB>raw-value` per matching line, in file order.
/// With a non-empty section, a `[header]` line switches `inside` on only for the exact header
/// `[section]` (trailing blanks allowed) and every other header switches it off; `""` reads flat.
pub fn registry_keys(text: &str, key_regex: &str, section: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut inside = section.is_empty();
    for line in text.split('\n') {
        if !section.is_empty() && is_header(line) {
            inside = is_section_header(line, section);
            continue;
        }
        if !inside || !key_line_matches(line, key_regex) {
            continue;
        }
        if let Some(eq) = line.find('=') {
            let key = line[..eq].trim_matches([' ', '\t']).to_owned();
            out.push((key, line[eq + 1..].to_owned()));
        }
    }
    out
}

/// `^[ \t]*\[`: a line whose first non-blank character opens a section header.
fn is_header(line: &str) -> bool {
    line.trim_start_matches([' ', '\t']).starts_with('[')
}

/// `^[ \t]*\[<section>\][ \t]*$` with `<section>` taken literally.
fn is_section_header(line: &str, section: &str) -> bool {
    let body = line.trim_matches([' ', '\t']);
    body.strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .is_some_and(|name| name == section)
}

/// `^[ \t]*<key-regex>[ \t]*=`: the line after leading blanks begins with a key the regex matches
/// in full, then blanks, then `=`.
fn key_line_matches(line: &str, key_regex: &str) -> bool {
    let body = line.trim_start_matches([' ', '\t']);
    let Some(key_len) = key_match_len(body, key_regex) else {
        return false;
    };
    body[key_len..].trim_start_matches([' ', '\t']).starts_with('=')
}

/// The length of the longest prefix of `body` the regex matches in full, or `None` when the regex
/// accepts no prefix at all. Only the three shapes the script passes are understood: the registry
/// pattern `WORKER_[0-9]+`, and a literal key (`WORKER_SHARD<n>_<suffix>`, `WORKER_MEMORY_LIMIT`).
fn key_match_len(body: &str, key_regex: &str) -> Option<usize> {
    if key_regex == WORKER_KEY {
        let rest = body.strip_prefix("WORKER_")?;
        let digits = rest.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0 {
            return None;
        }
        return Some("WORKER_".len() + digits);
    }
    body.starts_with(key_regex).then_some(key_regex.len())
}
