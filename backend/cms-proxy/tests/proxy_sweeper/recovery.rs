//! Sweep selection, transaction and sent-set tests.

use std::collections::BTreeSet;

use cms_db::{RankingResource, SubmissionId};
use cms_proxy::SweepReport;

use crate::{fixtures, helpers, prepared, resources, CONTEST_KEY};

const CONTEST_ID: i32 = fixtures::CONTEST_ID;

#[test]
fn an_unchanged_task_map_and_empty_missing_sets_write_nothing() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.set_contest_submissions(Vec::new());
    assert_eq!(
        service.sweep_once().expect("an empty sweep"),
        SweepReport::default()
    );
    assert_eq!(backend.write_calls(), 0);
    let reads = backend.reads();
    assert_eq!(
        reads
            .iter()
            .filter(|event| **event == format!("contest_submissions:{CONTEST_ID}"))
            .count(),
        1
    );
}

#[test]
fn a_changed_task_map_is_reannounced_before_recovery() {
    let (backend, service) = prepared(CONTEST_ID);
    let before = backend.reads().len();
    let changed =
        helpers::with_added_task(helpers::task_snapshot(CONTEST_ID, CONTEST_KEY), CONTEST_ID);
    backend.set_task_snapshot(changed);
    backend.set_contest_submissions(vec![fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID)]);
    let report = service.sweep_once().expect("a recovery pass");
    assert_eq!(
        report,
        SweepReport {
            reinitialized: true,
            scores: 1,
            tokens: 1,
        }
    );
    assert_eq!(
        resources(&backend),
        vec![
            RankingResource::Contests,
            RankingResource::Teams,
            RankingResource::Users,
            RankingResource::Hidden,
            RankingResource::Tasks,
            RankingResource::Submissions,
            RankingResource::Subchanges,
        ]
    );
    let expected = fixtures::expected_snapshot(CONTEST_ID, CONTEST_KEY);
    for (batch, (resource, payloads)) in backend.writes().iter().zip(expected) {
        assert_eq!(batch.resource, resource);
        assert_eq!(batch.payloads, payloads);
    }
    assert_sweep_read_order(&backend, before);
}

fn assert_sweep_read_order(backend: &crate::fake::FakeBackend, before: usize) {
    let reads = backend.reads();
    let reads = &reads[before..];
    let task = reads
        .iter()
        .position(|event| event == &format!("task_snapshot:{CONTEST_ID}"))
        .expect("a task read");
    let full = reads
        .iter()
        .position(|event| event == &format!("snapshot:{CONTEST_ID}"))
        .expect("a full snapshot read on reinitialize");
    let rows = reads
        .iter()
        .position(|event| event == &format!("contest_submissions:{CONTEST_ID}"))
        .expect("a contest submission read");
    assert!(task < full && full < rows);
}

#[test]
fn visible_official_rows_are_recovered_in_one_combined_transaction() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.set_contest_submissions(vec![fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID)]);
    let report = service.sweep_once().expect("a recovery pass");
    assert_eq!(
        report,
        SweepReport {
            reinitialized: false,
            scores: 1,
            tokens: 1,
        }
    );
    assert_eq!(backend.write_calls(), 1);
    assert_eq!(
        resources(&backend),
        vec![RankingResource::Submissions, RankingResource::Subchanges]
    );
    let writes = backend.writes();
    let submissions = &writes[0];
    let changes = &writes[1];
    assert_eq!(submissions.payloads, fixtures::expected_score_42().0);
    let mut expected_changes = fixtures::expected_score_42().1;
    expected_changes.extend(fixtures::expected_token_42().1);
    assert_eq!(changes.payloads, expected_changes);
    assert!(changes.scopes.is_empty());
}

#[test]
fn excluded_rows_and_already_sent_ids_are_not_recovered() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.set_projection(fixtures::scored(46, CONTEST_ID));
    service
        .submission_scored(SubmissionId(46))
        .expect("a direct score before the sweep");
    service
        .submission_tokened(SubmissionId(46))
        .expect("a direct token before the sweep");
    backend.clear_writes();
    backend.set_contest_submissions(vec![
        fixtures::hidden(fixtures::scored(42, CONTEST_ID)),
        fixtures::unofficial(fixtures::scored(43, CONTEST_ID)),
        fixtures::scored(44, fixtures::OTHER_CONTEST_ID),
        fixtures::without_token(fixtures::partial(fixtures::scored(45, CONTEST_ID))),
        fixtures::scored(46, CONTEST_ID),
    ]);
    assert_eq!(
        service.sweep_once().expect("a sweep of excluded rows"),
        SweepReport::default()
    );
    assert_eq!(backend.write_calls(), 0);
    assert_eq!(
        service.scores_sent_to_rankings().expect("readable state"),
        BTreeSet::from([46])
    );
    assert_eq!(
        service.tokens_sent_to_rankings().expect("readable state"),
        BTreeSet::from([46])
    );
}

#[test]
fn a_direct_score_of_another_row_uses_its_literal_payload() {
    let (backend, service) = prepared(CONTEST_ID);
    backend.set_projection(fixtures::scored(43, CONTEST_ID));
    service
        .submission_scored(SubmissionId(43))
        .expect("a direct score");
    let writes = backend.writes();
    assert_eq!(writes[0].payloads, fixtures::expected_score_43().0);
    assert_eq!(writes[1].payloads, fixtures::expected_score_43().1);
    assert!(backend.wait_for_writes(1, std::time::Duration::from_millis(10)));
    backend.clear_writes();
    backend.set_projection(fixtures::partial(fixtures::scored(42, CONTEST_ID)));
    service
        .submission_scored(SubmissionId(42))
        .expect("a direct partial score");
    let writes = backend.writes();
    assert_eq!(writes[0].payloads, fixtures::expected_partial_42().0);
    assert_eq!(writes[1].payloads, fixtures::expected_partial_42().1);
}

#[test]
fn a_dataset_update_skips_partial_results_but_marks_them_sent() {
    use cms_proxy::TaskContestProjection;

    let (backend, service) = prepared(CONTEST_ID);
    backend.set_task_projection(Some(TaskContestProjection {
        in_contest: true,
        active_dataset_id: Some(801),
    }));
    let row = fixtures::without_token(fixtures::partial(fixtures::scored(42, CONTEST_ID)));
    backend.set_task_submissions(vec![row.clone()]);
    service
        .dataset_updated(fixtures::TASK_ID)
        .expect("a dataset update");
    let writes = backend.writes();
    assert!(writes[5].payloads.is_empty());
    assert!(writes[6].payloads.is_empty());
    backend.clear_writes();
    backend.set_contest_submissions(vec![row]);
    assert_eq!(
        service.sweep_once().expect("a sweep after the update"),
        SweepReport::default()
    );
    assert_eq!(backend.write_calls(), 0);
}

#[test]
fn a_token_only_row_sends_its_token_payload() {
    let (backend, service) = prepared(CONTEST_ID);
    let mut row = fixtures::partial(fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID));
    row.token_timestamp = Some(fixtures::TOKEN_TIME);
    backend.set_contest_submissions(vec![row]);
    let report = service.sweep_once().expect("a token-only sweep");
    assert_eq!(report.scores, 0);
    assert_eq!(report.tokens, 1);
    let writes = backend.writes();
    assert_eq!(writes[0].payloads, fixtures::expected_token_42().0);
    assert_eq!(writes[1].payloads, fixtures::expected_token_42().1);
}
