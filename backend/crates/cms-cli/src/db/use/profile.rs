//! `config.toml` as `scripts/__db_use.sh` read and rewrote it: the `[db_<name>]` headings, a
//! `[core]` key's quoted value, a profile key, and the atomic `ACTIVE_DATABASE` rewrite.
//!
//! Line model: awk splits a file into records and `print` emits each with a newline, so a final line
//! without one still gets one, CRLF characters stay in the record, and a trailing newline does not
//! make an empty record. `records` is that split.

use std::fs;
use std::io::Write;
use std::path::Path;

pub(super) const ACTIVE_DATABASE: &str = "ACTIVE_DATABASE";

/// `grep -oE '^\[db_[^]]+\]' | sed 's/^\[db_(.+)\]$/\1/'`: the heading names, in file order, without
/// the brackets. grep only matches a line that starts with `[db_`.
pub(super) fn profile_names(config: &str) -> Vec<String> {
    records(config)
        .iter()
        .filter_map(|record| {
            let rest = record.strip_prefix("[db_")?;
            Some(rest.split(']').next()?.to_owned())
        })
        .collect()
}

/// `profile_active_name`: the first quoted string on the first `^ACTIVE_DATABASE[[:space:]]*=` line
/// of `[core]`, and empty when the key is absent or not a quoted string. `[core]` ends at the next
/// line that starts with `[`.
pub(super) fn core_value(config: &str) -> String {
    let mut in_core = false;
    for record in records(config) {
        if record.starts_with("[core]") {
            in_core = true;
        } else if record.starts_with('[') {
            in_core = false;
        }
        if !in_core || !key_line(&record, ACTIVE_DATABASE) {
            continue;
        }
        return quoted(&record).unwrap_or_default();
    }
    String::new()
}

/// `profile_key name KEY`: the first quoted string on the `^KEY[[:space:]]*=` line inside the exact
/// `[db_<name>]` section, which ends at the next line starting with `[`.
pub(super) fn profile_key(config: &str, name: &str, key: &str) -> String {
    let heading = format!("[db_{name}]");
    let mut in_section = false;
    for record in records(config) {
        if record == heading {
            in_section = true;
            continue;
        }
        if record.starts_with('[') {
            in_section = false;
        }
        if in_section && key_line(&record, key) {
            return quoted(&record).unwrap_or_default();
        }
    }
    String::new()
}

/// `switch_active_profile`'s rewrite: `sub(/"[^"]*"/, "\"" name "\"")` on every `^ACTIVE_DATABASE\s*=`
/// line inside `[core]` — the first quoted string on the line, so a trailing comment survives — and
/// every other line printed unchanged. Returns the new text and the record count awk prints.
pub(super) fn rewrite_active(text: &str, name: &str) -> (String, usize) {
    let mut out = String::with_capacity(text.len() + 8);
    let mut in_core = false;
    let records = records(text);
    for record in &records {
        if record.starts_with("[core]") {
            in_core = true;
        } else if record.starts_with('[') {
            in_core = false;
        }
        let line = if in_core && key_line(record, ACTIVE_DATABASE) {
            substitute_first_quoted(record, name)
        } else {
            record.clone()
        };
        out.push_str(&line);
        out.push('\n');
    }
    (out, records.len())
}

/// awk's `print` emits one newline per record, so a file without a trailing newline gains one and a
/// trailing newline does not add an empty record. `\r` stays in the record, as awk keeps it.
fn records(text: &str) -> Vec<String> {
    let mut parts: Vec<&str> = text.split('\n').collect();
    if parts.last() == Some(&"") {
        parts.pop();
    }
    parts.into_iter().map(str::to_owned).collect()
}

/// `^key[[:space:]]*=`: the key at the start of the line, then whitespace, then `=`.
fn key_line(record: &str, key: &str) -> bool {
    let Some(rest) = record.strip_prefix(key) else {
        return false;
    };
    rest.trim_start().starts_with('=')
}

/// `match($0, /"[^"]*"/)`: the first quote up to the next one. `None` when the line carries no quoted
/// string — awk's `substr($0, 1, -2)` is then empty.
fn quoted(record: &str) -> Option<String> {
    let open = record.find('"')?;
    let rest = &record[open + 1..];
    let close = rest.find('"')?;
    Some(rest[..close].to_owned())
}

/// `sub(/"[^"]*"/, "\"" name "\"")`: replace the first quoted string with `"name"`, once; a line
/// with no quoted string stays unchanged, as awk's `sub` leaves it.
fn substitute_first_quoted(record: &str, name: &str) -> String {
    let Some(open) = record.find('"') else {
        return record.to_owned();
    };
    let rest = &record[open + 1..];
    let Some(close) = rest.find('"') else {
        return record.to_owned();
    };
    format!(
        "{}\"{name}\"{}",
        &record[..open],
        &rest[close + 1..]
    )
}

/// The script's `tmp="$(mktemp)"` + `awk ... > "$tmp" && mv "$tmp" config.toml`: the temp file lives
/// beside `config.toml` so the rename is atomic on the same filesystem, and a failed write leaves
/// the original in place.
pub(super) fn write_config(path: &Path, text: &str) -> std::io::Result<()> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let tmp = dir.join(format!(".config.toml.{}.tmp", std::process::id()));
    let mut file = fs::File::create(&tmp)?;
    file.write_all(text.as_bytes())?;
    file.flush()?;
    drop(file);
    if let Err(error) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(error);
    }
    Ok(())
}
