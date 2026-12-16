//! The `./cms panel` argument surface, as `admin-panel/src/cli/panel.ts` reads it.
//!
//! WHY the parser is ported at all: the shim hands `panel` to this crate, and a shape the parser
//! refuses must be refused with the parser's own words rather than by starting bun to hear them.
//! The domain values stay text here — the shared module owns what a kind, a role or a target may
//! be, and `parsePanelCommand` only refuses a shape no verb could read.

pub mod parse;
pub mod verbs;

/// `PANEL_USAGE`'s value, verbatim; `panel.ts` owns the text.
pub const USAGE: &str = include_str!("panel_usage.txt");

/// A command line the parser cannot read, as opposed to a write the database refuses.
#[derive(Debug, PartialEq, Eq)]
pub struct PanelUsageError(pub String);

/// What the surface answers: usage (the bare invocation or a help word), a shape the preconditions
/// must be checked for (`Run`), or a usage refusal.
#[derive(Debug, PartialEq, Eq)]
pub enum Answer {
    Usage { ok: bool },
    Refused(PanelUsageError),
    Run,
}

/// `main.ts`'s argv read: no argument or an explicit help word prints the usage, and the bare
/// invocation is the one that is not a success. Every other shape goes to the parser.
pub fn answer(argv: &[String]) -> Answer {
    let first = argv.first().map(String::as_str);
    if argv.is_empty() || matches!(first, Some("help" | "--help" | "-h")) {
        return Answer::Usage { ok: !argv.is_empty() };
    }
    match parse::parse(argv) {
        Ok(()) => Answer::Run,
        Err(error) => Answer::Refused(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|arg| (*arg).to_string()).collect()
    }

    #[test]
    fn the_usage_text_is_the_one_panel_ts_declares() {
        assert!(USAGE.starts_with("usage: cms panel <command> [args]\n"));
        assert!(USAGE.ends_with(
            "refused here rather than filed as a row the board, the registry or the patching surface cannot\nread.\n"
        ));
        assert_eq!(USAGE.len(), 4094);
        assert_eq!(USAGE.lines().count(), 67);
    }

    #[test]
    fn no_argument_and_the_help_words_print_the_usage_and_the_bare_one_is_not_a_success() {
        assert_eq!(answer(&[]), Answer::Usage { ok: false });
        for word in ["help", "--help", "-h"] {
            assert_eq!(answer(&args(&[word])), Answer::Usage { ok: true });
        }
        assert_eq!(
            answer(&args(&["registry", "bind", "s", "--contest", "9"])),
            Answer::Run
        );
        assert!(matches!(answer(&args(&["nope", "x"])), Answer::Refused(_)));
    }

    fn refused(list: &[&str]) -> String {
        match parse::parse(&args(list)) {
            Ok(()) => panic!("{list:?} was accepted"),
            Err(error) => error.0,
        }
    }

    #[test]
    fn every_area_accepts_the_shape_panel_ts_accepts() {
        let valid: [&[&str]; 17] = [
            &["registry", "bind", "cms-proxy-1", "--contest", "9"],
            &["registry", "service", "set", "--name", "n", "--role", "Worker", "--host", "h"],
            &["registry", "service", "remove", "7"],
            &["registry", "wiring", "set", "--from", "1", "--to", "2", "--relation", "drains"],
            &["registry", "wiring", "remove", "3"],
            &["registry", "exposure", "set", "--service", "1"],
            &["registry", "exposure", "remove", "5"],
            &["config", "show", "9", "--reason", "reason"],
            &["config", "end", "4", "5", "--reason", "over"],
            &["override", "add", "--contest", "9", "--kind", "ranking", "--action", "freeze", "--reason", "r"],
            &["override", "end", "12", "13", "--reason", "mistake"],
            &["task", "attach", "9", "--task", "4,5"],
            &["task", "detach", "9", "--task", "4"],
            &["accounts", "rotate", "9", "--user", "12,13", "--team", "3", "--reason", "day two"],
            &["waiver", "create", "--source", "osv", "--match", "CVE-1", "--review-by", "2027-01-31", "--reason", "r"],
            &["waiver", "end", "5", "--reason", "patched"],
            &["waiver", "bulk", "--review-by", "2027-01-31", "--dry-run"],
        ];
        for shape in valid {
            assert_eq!(parse::parse(&args(shape)), Ok(()), "{shape:?}");
        }
    }

    #[test]
    fn a_refused_shape_carries_the_parsers_own_words() {
        let cases: [(&[&str], &str); 14] = [
            (&["registry", "show", "x"], "registry takes bind, service, wiring or exposure, not \"show\""),
            (&["registry", "service", "add", "--name", "x"], "registry service takes set or remove, not \"add\""),
            (&["config", "drop", "9", "--reason", "x"], "config takes show or end, not \"drop\""),
            (&["accounts", "reset", "9", "--user", "1"], "accounts takes rotate, not \"reset\""),
            (&["waiver", "extend", "5", "--reason", "x"], "waiver takes create, end or bulk, not \"extend\""),
            (&["ranking", "show"], "unknown area \"ranking\""),
            (&["registry", "bind"], "missing the service to bind"),
            (&["registry", "service", "remove", "seven"], "the service row id is a number, not \"seven\""),
            (&["registry", "service", "set", "--role", "Worker", "--host", "h"], "--name is required"),
            (&["override", "add", "stray", "--contest", "9"], "unexpected argument \"stray\""),
            (&["config", "show", "9", "--reason"], "--reason needs a value"),
            (&["registry", "service", "remove", "7", "--reason", "x"], "unknown option --reason"),
            (&["registry", "bind", "s", "--contest", "day2"], "--contest takes a contest id or 'none', not \"day2\""),
            (&["task", "attach", "9", "--task", "four"], "a task id is a number, not \"four\""),
        ];
        for (shape, message) in cases {
            assert_eq!(refused(shape), message, "{shape:?}");
        }
    }
}
