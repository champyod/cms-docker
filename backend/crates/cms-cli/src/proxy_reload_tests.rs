//! The unit tests for `cms_cli::proxy_reload`: the anchored container match, the first-word parse
//! and the argv constants the binary spawns.

use super::*;

#[test]
fn the_container_match_is_a_whole_line() {
    assert!(names_include("grader-nginx-proxy\n"));
    assert!(names_include("cms-database\ngrader-nginx-proxy\ncms-monitor\n"));
    assert!(!names_include("grader-nginx-proxy-2\n"));
    assert!(!names_include("cms-grader-nginx-proxy\n"));
    assert!(!names_include(""));
}

#[test]
fn only_the_first_word_is_read() {
    assert!(matches!(parse(None), Mode::Lenient));
    assert!(matches!(parse(Some("")), Mode::Lenient));
    assert!(matches!(parse(Some("--strict")), Mode::Strict));
    assert!(matches!(parse(Some("--help")), Mode::Unknown));
    assert!(matches!(parse(Some("strict")), Mode::Unknown));
}

#[test]
fn the_unknown_argument_answer_is_the_scripts() {
    let verdict = decide(Path::new("/nonexistent"), Some("--help"));
    assert_eq!(verdict.code, 2);
    assert_eq!(verdict.lines, vec!["[FAIL] unknown argument: --help".to_owned()]);
    assert_eq!(FAIL_UNKNOWN, "[FAIL] unknown argument");
}

#[test]
fn the_lines_are_the_scripts_bytes() {
    assert_eq!(CONTAINER, "grader-nginx-proxy");
    assert_eq!(DOMAIN_SCRIPT, "scripts/__domain.sh");
    assert_eq!(DOMAIN_ARGS, ["proxy", "--apply", "--yes"]);
    assert_eq!(PS_ARGS, ["ps", "--format", "{{.Names}}"]);
    assert_eq!(RELOAD_ARGS, ["exec", "grader-nginx-proxy", "nginx", "-s", "reload"]);
    assert_eq!(
        FAIL_NOT_RUNNING,
        "[FAIL] grader-nginx-proxy is not running — there is no front to re-render"
    );
    assert_eq!(
        FAIL_NOT_RERENDERED,
        "[FAIL] domain-proxy-reload: the front config was not re-rendered"
    );
    assert_eq!(FAIL_STRICT_RELOAD, "[FAIL] nginx reload failed in grader-nginx-proxy");
    assert_eq!(
        WARN_NO_RERENDER,
        "[WARN] domain-proxy-reload: could not re-render the front config — reloading the one already in place"
    );
    assert_eq!(WARN_RELOAD, "[WARN] domain-proxy-reload: nginx reload failed in grader-nginx-proxy");
}
