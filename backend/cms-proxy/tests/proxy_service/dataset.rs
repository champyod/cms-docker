//! Dataset refresh: skip rules, atomic combined batch and id recording.

use std::collections::BTreeSet;
use std::sync::Arc;

use cms_db::{ProjectionError, RankingResource};
use cms_proxy::{ProxyError, ProxyService, TaskContestProjection as TaskProjection};

use crate::fake::{FakeBackend, RecordedWrite};
use crate::fixtures::{
    expected_score_42, expected_score_43, expected_snapshot, hidden, partial, scored, snapshot,
    unofficial, CONTEST_ID, OTHER_CONTEST_ID, SUBMISSION_ID, TASK_ID,
};

type Setup = (Arc<FakeBackend>, ProxyService);

fn setup() -> Setup {
    let backend = Arc::new(FakeBackend::new(CONTEST_ID));
    let service = ProxyService::new(backend.clone());
    (backend, service)
}

fn active() -> TaskProjection {
    TaskProjection {
        in_contest: true,
        active_dataset_id: Some(801),
    }
}

fn assert_combined(writes: &[RecordedWrite]) {
    let (submission_42, change_42) = expected_score_42();
    let (submission_43, change_43) = expected_score_43();
    let mut submissions = submission_42;
    submissions.extend(submission_43);
    let mut subchanges = change_42;
    subchanges.extend(change_43);
    assert_eq!(writes[5].resource, RankingResource::Submissions);
    assert_eq!(writes[5].payloads, submissions);
    assert_eq!(writes[6].resource, RankingResource::Subchanges);
    assert_eq!(writes[6].payloads, subchanges);
    assert!(writes[5].scopes.is_empty() && writes[6].scopes.is_empty());
}

#[test]
fn dataset_update_ignores_other_contest_and_no_active_dataset() {
    let (backend, service) = setup();
    backend.set_task_projection(Some(TaskProjection {
        in_contest: false,
        active_dataset_id: Some(801),
    }));
    service.dataset_updated(TASK_ID).expect("another contest");
    backend.set_task_projection(Some(TaskProjection {
        in_contest: true,
        active_dataset_id: None,
    }));
    service.dataset_updated(TASK_ID).expect("no active dataset");
    assert_eq!(backend.write_calls(), 0);
    backend.set_task_projection(None);
    let error = service
        .dataset_updated(TASK_ID)
        .expect_err("an absent task");
    assert_eq!(error.to_string(), "Task not found.");
    assert_eq!(backend.write_calls(), 0);
}

#[test]
fn dataset_update_reinitializes_then_writes_one_combined_transaction() {
    let (backend, service) = setup();
    backend.set_task_projection(Some(active()));
    backend.set_snapshot(snapshot(CONTEST_ID, "sum_contest"));
    backend.set_task_submissions(vec![
        scored(SUBMISSION_ID, CONTEST_ID),
        scored(43, CONTEST_ID),
        partial(scored(44, CONTEST_ID)),
        hidden(scored(45, CONTEST_ID)),
        unofficial(scored(46, CONTEST_ID)),
        scored(47, OTHER_CONTEST_ID),
    ]);
    service.dataset_updated(TASK_ID).expect("a valid refresh");
    assert_eq!(backend.write_calls(), 2);
    let writes = backend.writes();
    assert_eq!(writes.len(), 7);
    for (write, (resource, payloads)) in writes
        .iter()
        .zip(expected_snapshot(CONTEST_ID, "sum_contest"))
    {
        assert_eq!(write.resource, resource);
        assert_eq!(write.payloads, payloads);
    }
    assert_combined(&writes);
    assert_eq!(
        service.scores_sent_to_rankings().expect("a state"),
        BTreeSet::from([SUBMISSION_ID, 43])
    );
    assert_eq!(
        backend.reads(),
        vec![
            "binding:7002".to_owned(),
            "membership:11:7002".to_owned(),
            "snapshot:7002".to_owned(),
            "write:1".to_owned(),
            "task_submissions:11".to_owned(),
            "write:2".to_owned(),
        ]
    );
}

#[test]
fn a_failed_combined_write_does_not_record_ids() {
    let (backend, service) = setup();
    backend.set_task_projection(Some(active()));
    backend.set_snapshot(snapshot(CONTEST_ID, "sum_contest"));
    backend.set_task_submissions(vec![scored(SUBMISSION_ID, CONTEST_ID)]);
    backend.fail_write(
        2,
        ProxyError::Projection {
            source: ProjectionError::Mapping("refused".to_owned()),
        },
    );
    let error = service
        .dataset_updated(TASK_ID)
        .expect_err("a refused write");
    assert!(matches!(error, ProxyError::Projection { .. }));
    assert!(service
        .scores_sent_to_rankings()
        .expect("a state")
        .is_empty());
    assert_eq!(
        service.pushed_task_key().expect("a state"),
        Some("sum_contest".to_owned())
    );
}

#[test]
fn a_changed_binding_is_used_by_the_dataset_read() {
    let (backend, service) = setup();
    backend.set_binding(OTHER_CONTEST_ID);
    backend.set_task_projection(Some(TaskProjection {
        in_contest: false,
        active_dataset_id: Some(801),
    }));
    service.dataset_updated(TASK_ID).expect("another contest");
    assert!(backend.reads().contains(&"membership:11:7003".to_owned()));
    assert_eq!(backend.write_calls(), 0);
}
