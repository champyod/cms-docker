//! `parsePanelCommand`'s grammar: every arm, every refusal, in `admin-panel/src/cli/panel.ts`'s
//! own order and words. The values a verb carries are not kept — nothing here writes a row; the
//! transient parse the entry performs after this hand-off is what reads them.

use super::PanelUsageError;


/// Turns argv into one command, or refuses the shape.
pub fn parse(argv: &[String]) -> Result<(), PanelUsageError> {
    let area = argv.first().map(String::as_str);
    let verb = argv.get(1).map(String::as_str);
    let third = argv.get(2).map(String::as_str);
    match area {
        Some("registry") => super::verbs::parse_registry(argv, verb, third),
        Some("config") => super::verbs::parse_config(argv, verb),
        Some("override") => super::verbs::parse_override(argv, verb),
        Some("task") => super::verbs::parse_task(argv, verb),
        Some("accounts") => super::verbs::parse_accounts(argv, verb),
        Some("waiver") => super::verbs::parse_waiver(argv, verb),
        _ => Err(unknown_area(area)),
    }
}

fn unknown_area(area: Option<&str>) -> PanelUsageError {
    match area {
        // Only reachable when argv is empty, which `answer` answers before the parser runs; the
        // text is the `JSON.stringify` of the absent area.
        None => PanelUsageError("unknown area undefined".to_owned()),
        Some(area) => PanelUsageError(format!("unknown area {}", quoted(area))),
    }
}

/// `JSON.stringify` of a string, as the parser's messages spell the value the operator typed.
pub fn quoted(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for character in value.chars() {
        match character {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            control if (control as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", control as u32));
            }
            other => out.push(other),
        }
    }
    out.push('"');
    out
}

pub(super) struct Flags {

    values: std::collections::HashMap<String, Vec<String>>,
    switches: std::collections::HashSet<String>,
}

/// Reads the flags a verb accepts, refusing one it does not (`readFlags`).
pub(super) fn read_flags(args: &[String], values: &[&str], switches: &[&str]) -> Result<Flags, PanelUsageError> {
    let mut flags = Flags {
        values: std::collections::HashMap::new(),
        switches: std::collections::HashSet::new(),
    };
    let mut index = 0;
    while index < args.len() {
        let token = args[index].as_str();
        let Some(name) = token.strip_prefix("--") else {
            return Err(PanelUsageError(format!("unexpected argument {}", quoted(token))));
        };
        if switches.contains(&name) {
            flags.switches.insert(name.to_owned());
            index += 1;
            continue;
        }
        if !values.contains(&name) {
            return Err(PanelUsageError(format!("unknown option {token}")));
        }
        let value = match args.get(index + 1) {
            Some(value) if !value.starts_with("--") => value,
            _ => return Err(PanelUsageError(format!("{token} needs a value"))),
        };
        flags.values.entry(name.to_owned()).or_default().push(value.clone());
        index += 2;
    }
    Ok(flags)
}

/// The last value given for a flag, or `None` when it was not given.
pub(super) fn one<'a>(flags: &'a Flags, name: &str) -> Option<&'a str> {
    flags.values.get(name).and_then(|seen| seen.last()).map(String::as_str)
}

pub(super) fn required<'a>(flags: &'a Flags, name: &str) -> Result<&'a str, PanelUsageError> {
    one(flags, name).ok_or_else(|| PanelUsageError(format!("--{name} is required")))
}

/// Every value given for a flag, split on commas. Nothing is validated here — the write refuses
/// an empty selection — but the list keeps the one-element wildcard `override add` states.
pub(super) fn many(flags: &Flags, name: &str) -> Vec<String> {
    let raw = flags.values.get(name).cloned().unwrap_or_default();
    let parts: Vec<String> = raw
        .iter()
        .flat_map(|value| value.split(',').map(|part| part.trim().to_owned()))
        .filter(|part| !part.is_empty())
        .collect();
    if parts.is_empty() {
        vec![String::new()]
    } else {
        parts
    }
}

/// A numeric argument, refused with the label the operator typed rather than a cast.
pub(super) fn read_int_text(value: &str, label: &str) -> Result<(), PanelUsageError> {
    let trimmed = value.trim();
    if trimmed.is_empty() || !trimmed.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(PanelUsageError(format!(
            "{label} is a number, not {}",
            quoted(value)
        )));
    }
    Ok(())
}

pub(super) fn read_required_int(flags: &Flags, name: &str, label: &str) -> Result<(), PanelUsageError> {
    read_int_text(required(flags, name)?, label)
}

pub(super) fn read_optional_int(flags: &Flags, name: &str, label: &str) -> Result<(), PanelUsageError> {
    match one(flags, name) {
        None => Ok(()),
        Some(value) => read_int_text(value, label),
    }
}

/// The contest a registry row serves: `none` clears the binding, anything else has to be an id.
pub(super) fn read_contest_binding(value: &str) -> Result<(), PanelUsageError> {
    let trimmed = value.trim();
    if trimmed == "none" {
        return Ok(());
    }
    if trimmed.is_empty() || !trimmed.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(PanelUsageError(format!(
            "--contest takes a contest id or 'none', not {}",
            quoted(value)
        )));
    }
    Ok(())
}

/// A positional argument the caller did not supply.
pub(super) fn positional<'a>(args: &'a [String], index: usize, label: &str) -> Result<&'a str, PanelUsageError> {
    match args.get(index) {
        Some(value) if !value.starts_with("--") => Ok(value),
        _ => Err(PanelUsageError(format!("missing {label}"))),
    }
}

/// The leading positionals a verb takes, up to its first flag.
pub(super) fn split_positionals(args: &[String]) -> (&[String], &[String]) {
    match args.iter().position(|token| token.starts_with("--")) {
        None => (args, &[]),
        Some(index) => (&args[..index], &args[index..]),
    }
}
