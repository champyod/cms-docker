//! The `monitor` argument surface against bash `getopts "di:h"`: the refusal rows the class carries
//! and the valid shapes the relay takes, in the semantics the shell showed.

use super::*;

fn args(words: &[&str]) -> Vec<String> {
    words.iter().map(|word| (*word).to_owned()).collect()
}

#[test]
fn help_anywhere_is_the_usage_refusal() {
    assert_eq!(refusal(&args(&["-h"])), Some(Refusal::Help));
    assert_eq!(refusal(&args(&["-d", "-h"])), Some(Refusal::Help));
    assert_eq!(refusal(&args(&["-dh"])), Some(Refusal::Help));
    assert_eq!(refusal(&args(&["-i5", "-h"])), Some(Refusal::Help));
    assert_eq!(refusal(&args(&["-i", "5", "-h"])), Some(Refusal::Help));
}

#[test]
fn an_unknown_letter_is_the_illegal_option() {
    assert_eq!(refusal(&args(&["-z"])), Some(Refusal::IllegalOption(b'z')));
    assert_eq!(refusal(&args(&["-dz"])), Some(Refusal::IllegalOption(b'z')));
    assert_eq!(refusal(&args(&["-i", "5", "-z"])), Some(Refusal::IllegalOption(b'z')));
    /* `--help` is `-` `-help` for getopts: the first letter after `-` is `-`. */
    assert_eq!(refusal(&args(&["--help"])), Some(Refusal::IllegalOption(b'-')));
}

#[test]
fn i_with_no_interval_is_the_missing_argument() {
    assert_eq!(refusal(&args(&["-i"])), Some(Refusal::MissingArgument));
    assert_eq!(refusal(&args(&["-di"])), Some(Refusal::MissingArgument));
    assert_eq!(refusal(&args(&["-d", "-i"])), Some(Refusal::MissingArgument));
}

#[test]
fn valid_shapes_are_relayed_to_the_script() {
    assert_eq!(refusal(&args(&[])), None);
    assert_eq!(refusal(&args(&["-d"])), None);
    assert_eq!(refusal(&args(&["-i", "5"])), None);
    assert_eq!(refusal(&args(&["-i5"])), None);
    assert_eq!(refusal(&args(&["-di", "5"])), None);
    assert_eq!(refusal(&args(&["-di5"])), None);
    assert_eq!(refusal(&args(&["-dd"])), None);
    /* `-i` takes the next word even when it looks like an option; the loop then ends. */
    assert_eq!(refusal(&args(&["-i", "-d"])), None);
    assert_eq!(refusal(&args(&["-i", "-h"])), None);
}

#[test]
fn a_non_option_word_stops_the_option_parse() {
    assert_eq!(refusal(&args(&["extra", "-z"])), None);
    assert_eq!(refusal(&args(&["-d", "i"])), None);
    assert_eq!(refusal(&args(&["-"])), None);
    assert_eq!(refusal(&args(&["--"])), None);
    assert_eq!(refusal(&args(&["-d", "--", "-z"])), None);
}

#[test]
fn the_diagnostic_names_the_command_the_operator_types() {
    assert_eq!(Refusal::Help.diagnostic(), None);
    assert_eq!(
        Refusal::IllegalOption(b'z').diagnostic(),
        Some(b"./cms monitor: illegal option -- z\n".to_vec())
    );
    assert_eq!(
        Refusal::MissingArgument.diagnostic(),
        Some(b"./cms monitor: option requires an argument -- i\n".to_vec())
    );
    assert_eq!(
        USAGE,
        "Usage: ./cms monitor [-d] [-i interval]\n  -d          Daemon mode\n  -i seconds  Check interval"
    );
}
