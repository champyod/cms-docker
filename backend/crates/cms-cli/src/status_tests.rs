//! The unit tests for `cms_cli::status`: the label match, the dot-escaped name filter, the ps-order
//! name list and the host-privilege verdict lines.

use super::*;

#[test]
fn the_label_match_is_a_comma_wrapped_substring() {
    assert!(label_wanted(",worker,", "worker"));
    assert!(!label_wanted(",worker,", "worker-2"));
    assert!(!label_wanted(",worker,", ""));
    assert!(!label_wanted(",database,worker,", "base"));
}

#[test]
fn the_dot_in_a_container_name_is_escaped() {
    assert_eq!(name_filter("cms.database"), "name=^cms\\.database$");
    assert_eq!(name_filter("cms-database"), "name=^cms-database$");
}

#[test]
fn the_names_keep_the_ps_order_and_drop_the_rest() {
    let names = "cms-database\tdatabase\ncms-worker-0\tworker\ncms-worker-2\tworker-2\nplain\t\n";
    assert_eq!(
        matching_names(names, &["database", "worker"]),
        vec!["cms-database".to_owned(), "cms-worker-0".to_owned()]
    );
}

#[test]
fn the_verdict_names_offenders_over_the_exception() {
    let line = host_privilege_line("/cms-worker-0|true|worker\n/cms-database|false|database\n");
    assert_eq!(
        line,
        "  host privilege: PASS only the declared exception (worker: cms-worker-0)"
    );
    let warn = host_privilege_line(
        "/cms-worker-0|true|worker\n/cms-resource-service-0|true|resource-service\n",
    );
    assert_eq!(
        warn,
        "  host privilege: WARN privileged outside the declared exception: cms-resource-service-0"
    );
    assert_eq!(
        host_privilege_line("/cms-database|false|database\n"),
        "  host privilege: PASS none privileged"
    );
}
