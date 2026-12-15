//! The gate in front of the destructive teardown: `db clean` and `db reset` delete every volume in the
//! project, so the decision is one function — an explicit authorisation, a terminal that answers the literal
//! word, or a refusal — and the teardown never starts on any other path.

pub const VOLUMES: &str =
    "cms-database-data, cms-logs, cms-data, cms-cache, cms-ranking-data (and every other volume in the cms project)";

#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    Proceed(&'static str),
    Ask,
    Refused(String),
    Aborted(String),
}

/// The action names the target, not the verb: the operator reads the message as the make target they would
/// have run.
pub fn decide(action: &str, confirm: &str, is_tty: bool) -> Decision {
    if confirm == "yes" {
        return Decision::Proceed("CONFIRM_DB_DESTROY=yes — proceeding with destructive volume removal.");
    }
    if is_tty {
        Decision::Ask
    } else {
        Decision::Refused(refusal(action))
    }
}

/// Only the literal word is consent: a stray newline, `y`, or anything else aborts.
pub fn answer(action: &str, answer: &str) -> Decision {
    if answer == "yes" {
        Decision::Proceed("Confirmed — proceeding.")
    } else {
        Decision::Aborted(abort(action))
    }
}

/// The shim refuses a shape its own gate did not classify before anything is forwarded, with its own wording.
pub fn arity(argv: &[String]) -> Option<String> {
    if argv.len() <= 2 {
        return None;
    }
    let verb = argv.get(1).map(String::as_str).unwrap_or("");
    let joined = argv.join(" ");
    Some(format!(
        "Error: unexpected arguments after 'db {verb}' (got: {joined}).\nRefusing to forward this shape to the destructive teardown path.\nThe only accepted form is: ./cms db {verb}"
    ))
}

pub fn prompt() -> String {
    format!("Type \"yes\" to delete ALL CMS volumes ({VOLUMES}) and orphan containers: ")
}

fn refusal(action: &str) -> String {
    format!(
        "REFUSED: 'make {action}' deletes {VOLUMES}.\nThis cannot be undone and there is no terminal to confirm on.\n\nTo authorise it deliberately, re-run with:\n    CONFIRM_DB_DESTROY=yes make {action}\n\nFor a teardown that keeps the database volume, use a per-stack target:\n    make core-stop | admin-clean | contest-clean | worker-clean | infra-clean"
    )
}

fn abort(action: &str) -> String {
    format!("Aborted. Nothing was deleted.\nTo authorise non-interactively: CONFIRM_DB_DESTROY=yes make {action}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_explicit_authorisation_wins_without_a_terminal() {
        assert_eq!(
            decide("db-clean", "yes", false),
            Decision::Proceed("CONFIRM_DB_DESTROY=yes — proceeding with destructive volume removal.")
        );
    }

    #[test]
    fn a_non_terminal_caller_is_refused_and_told_the_volumes() {
        let Decision::Refused(message) = decide("db-reset", "no", false) else {
            panic!("expected a refusal");
        };
        assert!(message.contains("'make db-reset' deletes cms-database-data"));
        assert!(message.contains("CONFIRM_DB_DESTROY=yes make db-reset"));
    }

    #[test]
    fn a_terminal_is_asked_and_only_the_literal_word_confirms() {
        assert_eq!(decide("db-clean", "", true), Decision::Ask);
        assert_eq!(answer("db-clean", "yes"), Decision::Proceed("Confirmed — proceeding."));
        let Decision::Aborted(message) = answer("db-clean", "y") else {
            panic!("expected an abort");
        };
        assert!(message.starts_with("Aborted. Nothing was deleted."));
    }

    #[test]
    fn an_extra_argument_is_refused_by_the_shims_own_rule() {
        let argv = vec!["db".to_string(), "clean".to_string(), "extra".to_string()];
        let message = arity(&argv).expect("a refusal");
        assert!(message.contains("after 'db clean' (got: db clean extra)"));
    }

    #[test]
    fn the_exact_shape_passes_the_arity_check() {
        let argv = vec!["db".to_string(), "clean".to_string()];
        assert!(arity(&argv).is_none());
    }
}
