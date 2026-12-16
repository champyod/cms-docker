//! The unit tests for `cms_cli::certbot_status`: the anchored container match, the status-line read
//! and the lineage choice.

use super::*;

#[test]
fn the_container_match_is_a_whole_line() {
    assert!(names_include("grader-certbot\n"));
    assert!(names_include("cms-database\ngrader-certbot\n"));
    assert!(!names_include("grader-certbot-2\n"));
    assert!(!names_include("cms-grader-certbot\n"));
    assert!(!names_include(""));
}

#[test]
fn the_status_line_splits_into_word_and_detail() {
    assert_eq!(
        read_status("pending waiting for the acme token\n"),
        ("pending".to_owned(), "waiting for the acme token".to_owned())
    );
    assert_eq!(read_status("ok\n"), ("ok".to_owned(), String::new()));
    assert_eq!(read_status(""), (String::new(), String::new()));
    assert_eq!(
        read_status("  error  a  b \n second line\n"),
        ("error".to_owned(), "a b".to_owned())
    );
}

#[test]
fn the_lineage_is_the_first_non_empty_key() {
    let all = vec![
        ("RANKING_DOMAIN".to_owned(), "r.example.org".to_owned()),
        ("DOMAIN_NAME".to_owned(), String::new()),
        ("ADMIN_DOMAIN".to_owned(), "a.example.org".to_owned()),
    ];
    assert_eq!(configured_lineage(&all), Some("a.example.org".to_owned()));
    assert_eq!(configured_lineage(&[]), None);
}

#[test]
fn the_lines_are_the_scripts_bytes() {
    assert_eq!(STATUS_FILE, "config/letsencrypt/certbot-status");
    assert_eq!(LE_ROOT, "config/letsencrypt/live");
    assert_eq!(CONTAINER, "grader-certbot");
    assert_eq!(PS_ARGS, ["ps", "--format", "{{.Names}}"]);
    assert_eq!(
        DOMAIN_KEYS,
        ["DOMAIN_NAME", "ADMIN_DOMAIN", "OJ_DOMAIN", "RANKING_DOMAIN"]
    );
    assert_eq!(NO_DOMAIN, "certbot: no domain configured — nothing to issue");
    assert_eq!(
        NOT_RUNNING,
        "certbot: grader-certbot is not running — domain stack is down"
    );
    assert_eq!(PENDING, "certbot: issuance pending for");
    assert_eq!(
        PENDING_HINT,
        "         retriable failures back off and retry; no action needed unless this persists"
    );
    assert_eq!(ERROR, "certbot: issuance failed for");
    assert_eq!(ERROR_HINT, "         inspect: docker logs grader-certbot");
    assert_eq!(
        NO_STATUS,
        "certbot: no certificate for {lineage} and no status recorded"
    );
    assert_eq!(
        NO_STATUS_HINT,
        "         the certbot container may predate the status file; check: docker logs grader-certbot"
    );
}

#[test]
fn a_detail_rides_after_the_lineage() {
    assert_eq!(
        with_detail(PENDING, "x.example.org", "slow"),
        "certbot: issuance pending for x.example.org — slow"
    );
    assert_eq!(
        with_detail(PENDING, "x.example.org", ""),
        "certbot: issuance pending for x.example.org"
    );
}

#[test]
fn no_domain_answers_before_docker_is_asked() {
    let verdict = decide(Path::new("/nonexistent"), "", &[]);
    assert_eq!(verdict.code, 0);
    assert_eq!(verdict.stdout, vec![NO_DOMAIN.to_owned()]);
    assert_eq!(verdict.stderr, Vec::<String>::new());
}
