//! Failure injection, empty contests and repeated-sweep tests.

use cms_proxy::{ProxyError, SweepReport};

use crate::{fixtures, helpers, prepared, CONTEST_KEY};

const CONTEST_ID: i32 = fixtures::CONTEST_ID;

#[test]
fn a_failed_reinitialize_advances_no_sent_state() {
    let (backend, service) = prepared(CONTEST_ID);
    let changed =
        helpers::with_added_task(helpers::task_snapshot(CONTEST_ID, CONTEST_KEY), CONTEST_ID);
    backend.set_task_snapshot(changed);
    backend.set_contest_submissions(vec![fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID)]);
    backend.fail_write(
        1,
        ProxyError::Database("injected reinitialize failure".to_owned()),
    );
    assert!(service.sweep_once().is_err());
    assert_eq!(backend.write_calls(), 1);
    assert!(service
        .scores_sent_to_rankings()
        .expect("readable state")
        .is_empty());
    assert!(service
        .tokens_sent_to_rankings()
        .expect("readable state")
        .is_empty());
    assert_eq!(
        service.pushed_task_key().expect("readable state"),
        Some(CONTEST_KEY.to_owned())
    );
}

#[test]
fn a_failed_combined_write_advances_no_sent_state() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.set_contest_submissions(vec![fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID)]);
    backend.fail_write(
        1,
        ProxyError::Database("injected combined failure".to_owned()),
    );
    assert!(service.sweep_once().is_err());
    assert!(service
        .scores_sent_to_rankings()
        .expect("readable state")
        .is_empty());
    assert!(service
        .tokens_sent_to_rankings()
        .expect("readable state")
        .is_empty());
    backend.clear_writes();
    let report = service
        .sweep_once()
        .expect("a retry after the failed write");
    assert_eq!(report.scores, 1);
    assert!(service
        .scores_sent_to_rankings()
        .expect("readable state")
        .contains(&fixtures::SUBMISSION_ID));
}

#[test]
fn a_missing_contest_is_an_empty_successful_sweep() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.fail_read("task_snapshot", ProxyError::ContestNotFound);
    assert_eq!(
        service.sweep_once().expect("an absent contest"),
        SweepReport::default()
    );
    assert_eq!(backend.write_calls(), 0);
}

#[test]
fn a_binding_failure_is_reported_without_a_write() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.fail_binding(ProxyError::Database("injected binding failure".to_owned()));
    assert!(matches!(service.sweep_once(), Err(ProxyError::Database(_))));
    assert_eq!(backend.write_calls(), 0);
}

#[test]
fn a_rebind_is_observed_by_the_next_sweep() {
    let (backend, service) = prepared(CONTEST_ID);
    let other = fixtures::OTHER_CONTEST_ID;
    backend.set_binding(other);
    backend.set_task_snapshot(helpers::task_snapshot(other, CONTEST_KEY));
    backend.set_contest_submissions(vec![fixtures::scored(fixtures::SUBMISSION_ID, other)]);
    let report = service.sweep_once().expect("a sweep after rebinding");
    assert_eq!(report.scores, 1);
    assert!(backend
        .reads()
        .contains(&format!("contest_submissions:{other}")));
}

#[test]
fn a_second_sweep_with_unchanged_state_writes_nothing() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.set_contest_submissions(vec![fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID)]);
    let first = service.sweep_once().expect("the first sweep");
    assert_eq!(first.scores, 1);
    assert_eq!(backend.write_calls(), 1);
    let second = service.sweep_once().expect("the second sweep");
    assert_eq!(second, SweepReport::default());
    assert_eq!(backend.write_calls(), 1);
}

#[test]
fn a_refused_contest_submission_read_is_not_an_empty_sweep() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.fail_read(
        "contest_submissions",
        ProxyError::Database("injected read failure".to_owned()),
    );
    assert!(matches!(service.sweep_once(), Err(ProxyError::Database(_))));
    assert_eq!(backend.write_calls(), 0);
    assert!(service
        .scores_sent_to_rankings()
        .expect("readable state")
        .is_empty());
}
