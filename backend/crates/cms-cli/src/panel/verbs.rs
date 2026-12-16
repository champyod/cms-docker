//! The verb arms: `registry`, `config`, `override`, `task`, `accounts`, `waiver`, each in `panel.ts`'s
//! own order of checks and words.

use super::parse::{
    many, one, positional, quoted, read_contest_binding, read_flags, read_int_text, read_optional_int,
    read_required_int, required, split_positionals,
};
use super::PanelUsageError;

const REGISTRY_ROW_VERBS: [&str; 2] = ["set", "remove"];
const TASK_VERBS: [&str; 2] = ["attach", "detach"];
pub(super) fn parse_registry(argv: &[String], verb: Option<&str>, third: Option<&str>) -> Result<(), PanelUsageError> {
    let verb = verb.unwrap_or("undefined");
    if verb == "bind" {
        positional(argv, 2, "the service to bind")?;
        let flags = read_flags(&argv[3..], &["contest"], &[])?;
        read_contest_binding(required(&flags, "contest")?)?;
        return Ok(());
    }
    if !matches!(verb, "service" | "wiring" | "exposure") {
        return Err(PanelUsageError(format!(
            "registry takes bind, service, wiring or exposure, not {}",
            quoted(verb)
        )));
    }
    if !REGISTRY_ROW_VERBS.contains(&third.unwrap_or("")) {
        return Err(PanelUsageError(format!(
            "registry {verb} takes {} or {}, not {}",
            REGISTRY_ROW_VERBS[0],
            REGISTRY_ROW_VERBS[1],
            quoted(third.unwrap_or("undefined"))
        )));
    }
    if third == Some("remove") {
        let id = positional(argv, 3, &format!("the {verb} row to remove"))?;
        read_flags(&argv[4..], &[], &[])?;
        read_int_text(id, &format!("the {verb} row id"))?;
        return Ok(());
    }
    match verb {
        "service" => parse_service_set(&argv[3..]),
        "wiring" => parse_wiring_set(&argv[3..]),
        _ => parse_exposure_set(&argv[3..]),
    }
}

pub(super) fn parse_service_set(args: &[String]) -> Result<(), PanelUsageError> {
    const VALUES: [&str; 11] = [
        "id", "name", "role", "shard", "host", "http-port", "rpc-port", "db-profile", "image",
        "pull-policy", "contest",
    ];
    let flags = read_flags(args, &VALUES, &["disabled"])?;
    if let Some(contest) = one(&flags, "contest") {
        read_contest_binding(contest)?;
    }
    read_optional_int(&flags, "id", "the row id")?;
    required(&flags, "name")?;
    required(&flags, "role")?;
    read_optional_int(&flags, "shard", "the shard")?;
    required(&flags, "host")?;
    read_optional_int(&flags, "http-port", "the http port")?;
    read_optional_int(&flags, "rpc-port", "the rpc port")?;
    Ok(())
}

pub(super) fn parse_wiring_set(args: &[String]) -> Result<(), PanelUsageError> {
    let flags = read_flags(args, &["id", "from", "to", "relation"], &["disabled"])?;
    read_optional_int(&flags, "id", "the row id")?;
    read_required_int(&flags, "from", "the service the wiring leaves")?;
    read_required_int(&flags, "to", "the service the wiring reaches")?;
    required(&flags, "relation")?;
    Ok(())
}

pub(super) fn parse_exposure_set(args: &[String]) -> Result<(), PanelUsageError> {
    let flags = read_flags(args, &["id", "service", "hostname", "path", "tailnet"], &["no-tls"])?;
    read_optional_int(&flags, "id", "the row id")?;
    read_required_int(&flags, "service", "the service the exposure fronts")?;
    Ok(())
}

pub(super) fn parse_config(argv: &[String], verb: Option<&str>) -> Result<(), PanelUsageError> {
    let verb = verb.unwrap_or("undefined");
    if !matches!(verb, "show" | "end") {
        return Err(PanelUsageError(format!(
            "config takes show or end, not {}",
            quoted(verb)
        )));
    }
    let (positionals, flag_args) = split_positionals(&argv[2..]);
    let flags = read_flags(flag_args, &["reason"], &[])?;
    required(&flags, "reason")?;
    if positionals.is_empty() {
        return Err(PanelUsageError("missing the target id".to_owned()));
    }
    Ok(())
}

pub(super) fn parse_override(argv: &[String], verb: Option<&str>) -> Result<(), PanelUsageError> {
    let verb = verb.unwrap_or("undefined");
    if !matches!(verb, "add" | "end") {
        return Err(PanelUsageError(format!(
            "override takes add or end, not {}",
            quoted(verb)
        )));
    }
    if verb == "end" {
        let (positionals, flag_args) = split_positionals(&argv[2..]);
        let flags = read_flags(flag_args, &["reason"], &[])?;
        if positionals.is_empty() {
            return Err(PanelUsageError("missing the override to end".to_owned()));
        }
        for value in positionals {
            read_int_text(value, "the override id")?;
        }
        required(&flags, "reason")?;
        return Ok(());
    }
    let flags = read_flags(&argv[2..], &["contest", "kind", "key", "value", "action", "reason"], &[])?;
    many(&flags, "key");
    required(&flags, "contest")?;
    required(&flags, "kind")?;
    required(&flags, "action")?;
    required(&flags, "reason")?;
    Ok(())
}

pub(super) fn parse_task(argv: &[String], verb: Option<&str>) -> Result<(), PanelUsageError> {
    let verb = verb.unwrap_or("undefined");
    if !TASK_VERBS.contains(&verb) {
        return Err(PanelUsageError(format!(
            "task takes {} or {}, not {}",
            TASK_VERBS[0],
            TASK_VERBS[1],
            quoted(verb)
        )));
    }
    let contest = positional(argv, 2, "the contest")?;
    read_int_text(contest, "the contest id")?;
    let flags = read_flags(&argv[3..], &["task"], &[])?;
    for value in many(&flags, "task") {
        read_int_text(&value, "a task id")?;
    }
    Ok(())
}

pub(super) fn parse_accounts(argv: &[String], verb: Option<&str>) -> Result<(), PanelUsageError> {
    let verb = verb.unwrap_or("undefined");
    if verb != "rotate" {
        return Err(PanelUsageError(format!(
            "accounts takes rotate, not {}",
            quoted(verb)
        )));
    }
    let contest = positional(argv, 2, "the contest")?;
    read_int_text(contest, "the contest id")?;
    let flags = read_flags(&argv[3..], &["user", "team", "reason"], &[])?;
    for value in many(&flags, "user") {
        read_int_text(&value, "an account id")?;
    }
    read_optional_int(&flags, "team", "the team id")?;
    required(&flags, "reason")?;
    Ok(())
}

pub(super) fn parse_waiver(argv: &[String], verb: Option<&str>) -> Result<(), PanelUsageError> {
    let verb = verb.unwrap_or("undefined");
    if verb == "end" {
        let waiver_id = positional(argv, 2, "the waiver to end")?;
        read_int_text(waiver_id, "the waiver id")?;
        let flags = read_flags(&argv[3..], &["reason"], &[])?;
        required(&flags, "reason")?;
        return Ok(());
    }
    if verb == "bulk" {
        let flags = read_flags(&argv[2..], &["review-by"], &["dry-run"])?;
        required(&flags, "review-by")?;
        return Ok(());
    }
    if verb != "create" {
        return Err(PanelUsageError(format!(
            "waiver takes create, end or bulk, not {}",
            quoted(verb)
        )));
    }
    let flags = read_flags(&argv[2..], &["source", "match", "review-by", "reason"], &[])?;
    required(&flags, "source")?;
    required(&flags, "match")?;
    required(&flags, "review-by")?;
    required(&flags, "reason")?;
    Ok(())
}

