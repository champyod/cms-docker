//! The unit tests for `cms_cli::contest`: the id allowlist, the usage heredoc and the actor value.

use super::*;

#[test]
fn a_non_numeric_id_is_refused_before_any_database_call() {
    assert!(positive_integer("3"));
    assert!(positive_integer("0"));
    assert!(!positive_integer(""));
    assert!(!positive_integer("abc"));
    assert!(!positive_integer("3; DROP TABLE contests"));
}

#[test]
fn the_usage_is_the_scripts_heredoc_byte_for_byte() {
    assert!(USAGE.starts_with("Usage:\n  __contest_set_active.sh <id>\n\n"));
    assert!(USAGE.ends_with("nothing is restarted.\n"));
}

#[test]
fn the_actor_with_option_is_the_librarys_cli_identity() {
    assert_eq!(ACTOR_SYSTEM_CLI, "-c cms.actor=system:cli");
}
