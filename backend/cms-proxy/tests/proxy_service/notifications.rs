//! Direct score and token validation, payload parity and sent-set proof.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use cms_db::{ProjectionError, RankingResource, SubmissionId};
use cms_proxy::{ProxyError, ProxyService};
use serde_json::Value;

use crate::fake::{FakeBackend, RecordedWrite};
use crate::fixtures::{
    expected_partial_42, expected_score_42, expected_token_42, hidden, partial, scored, unofficial,
    without_token, CONTEST_ID, OTHER_CONTEST_ID, SUBMISSION_ID,
};

type Setup = (Arc<FakeBackend>, ProxyService);

fn setup() -> Setup {
    let backend = Arc::new(FakeBackend::new(CONTEST_ID));
    let service = ProxyService::new(backend.clone());
    (backend, service)
}

fn assert_payloads(
    writes: &[RecordedWrite],
    expected: &(BTreeMap<String, Value>, BTreeMap<String, Value>),
) {
    assert_eq!(writes.len(), 2);
    assert_eq!(writes[0].resource, RankingResource::Submissions);
    assert_eq!(writes[0].payloads, expected.0);
    assert_eq!(writes[1].resource, RankingResource::Subchanges);
    assert_eq!(writes[1].payloads, expected.1);
    assert!(writes.iter().all(|write| write.scopes.is_empty()));
}

#[test]
fn score_ignores_wrong_contest_hidden_and_unofficial_rows() {
    let (backend, service) = setup();
    for projection in [
        scored(SUBMISSION_ID, OTHER_CONTEST_ID),
        hidden(scored(SUBMISSION_ID, CONTEST_ID)),
        unofficial(scored(SUBMISSION_ID, CONTEST_ID)),
    ] {
        backend.set_projection(projection);
        service
            .submission_scored(SubmissionId(SUBMISSION_ID))
            .expect("an ignored row");
    }
    assert_eq!(backend.write_calls(), 0);
    assert!(service
        .scores_sent_to_rankings()
        .expect("a state")
        .is_empty());
}

#[test]
fn a_missing_submission_is_named_exactly() {
    let (backend, service) = setup();
    let error = service
        .submission_scored(SubmissionId(SUBMISSION_ID))
        .expect_err("an absent submission");
    assert_eq!(error.to_string(), "Submission not found.");
    assert_eq!(backend.write_calls(), 0);
}

#[test]
fn a_valid_score_writes_the_exact_maps_and_records_the_id() {
    let (backend, service) = setup();
    backend.set_projection(scored(SUBMISSION_ID, CONTEST_ID));
    service
        .submission_scored(SubmissionId(SUBMISSION_ID))
        .expect("a valid score");
    assert_payloads(&backend.writes(), &expected_score_42());
    assert_eq!(
        service.scores_sent_to_rankings().expect("a state"),
        BTreeSet::from([SUBMISSION_ID])
    );
    service
        .submission_scored(SubmissionId(SUBMISSION_ID))
        .expect("a duplicate call");
    assert_eq!(backend.write_calls(), 2);
    assert_eq!(
        service.scores_sent_to_rankings().expect("a state"),
        BTreeSet::from([SUBMISSION_ID])
    );
}

#[test]
fn a_failed_score_write_does_not_record_the_id() {
    let (backend, service) = setup();
    backend.set_projection(scored(SUBMISSION_ID, CONTEST_ID));
    backend.fail_write(
        1,
        ProxyError::Projection {
            source: ProjectionError::Mapping("refused".to_owned()),
        },
    );
    let error = service
        .submission_scored(SubmissionId(SUBMISSION_ID))
        .expect_err("a refused write");
    assert!(matches!(error, ProxyError::Projection { .. }));
    assert!(service
        .scores_sent_to_rankings()
        .expect("a state")
        .is_empty());
}

#[test]
fn an_unscored_result_still_emits_its_subchange() {
    let (backend, service) = setup();
    backend.set_projection(partial(scored(SUBMISSION_ID, CONTEST_ID)));
    service
        .submission_scored(SubmissionId(SUBMISSION_ID))
        .expect("a partial result");
    assert_payloads(&backend.writes(), &expected_partial_42());
    assert_eq!(
        service.scores_sent_to_rankings().expect("a state"),
        BTreeSet::from([SUBMISSION_ID])
    );
}

#[test]
fn token_ignores_wrong_contest_hidden_and_unofficial_rows() {
    let (backend, service) = setup();
    for projection in [
        scored(SUBMISSION_ID, OTHER_CONTEST_ID),
        hidden(scored(SUBMISSION_ID, CONTEST_ID)),
        unofficial(scored(SUBMISSION_ID, CONTEST_ID)),
    ] {
        backend.set_projection(projection);
        service
            .submission_tokened(SubmissionId(SUBMISSION_ID))
            .expect("an ignored row");
    }
    assert_eq!(backend.write_calls(), 0);
    assert!(service
        .tokens_sent_to_rankings()
        .expect("a state")
        .is_empty());
}

#[test]
fn a_missing_token_is_named_and_writes_nothing() {
    let (backend, service) = setup();
    backend.set_projection(without_token(scored(SUBMISSION_ID, CONTEST_ID)));
    let error = service
        .submission_tokened(SubmissionId(SUBMISSION_ID))
        .expect_err("an absent token");
    assert!(matches!(error, ProxyError::Payload { .. }), "{error}");
    assert_eq!(backend.write_calls(), 0);
    assert!(service
        .tokens_sent_to_rankings()
        .expect("a state")
        .is_empty());
}

#[test]
fn a_valid_token_writes_the_exact_maps_and_records_the_id() {
    let (backend, service) = setup();
    backend.set_projection(scored(SUBMISSION_ID, CONTEST_ID));
    service
        .submission_tokened(SubmissionId(SUBMISSION_ID))
        .expect("a valid token");
    assert_payloads(&backend.writes(), &expected_token_42());
    assert_eq!(
        service.tokens_sent_to_rankings().expect("a state"),
        BTreeSet::from([SUBMISSION_ID])
    );
}

#[test]
fn a_failed_token_write_does_not_record_the_id() {
    let (backend, service) = setup();
    backend.set_projection(scored(SUBMISSION_ID, CONTEST_ID));
    backend.fail_write(
        1,
        ProxyError::Projection {
            source: ProjectionError::Mapping("refused".to_owned()),
        },
    );
    let error = service
        .submission_tokened(SubmissionId(SUBMISSION_ID))
        .expect_err("a refused write");
    assert!(matches!(error, ProxyError::Projection { .. }));
    assert!(service
        .tokens_sent_to_rankings()
        .expect("a state")
        .is_empty());
}

#[test]
fn a_missing_submission_outranks_a_binding_failure() {
    for call in [
        ProxyService::submission_scored,
        ProxyService::submission_tokened,
    ] {
        let (backend, service) = setup();
        backend.fail_binding(ProxyError::Database("binding unavailable".to_owned()));
        let error = call(&service, SubmissionId(SUBMISSION_ID)).expect_err("an absent submission");
        assert_eq!(error.to_string(), "Submission not found.");
        assert_eq!(backend.reads(), vec![format!("submission:{SUBMISSION_ID}")]);
        assert_eq!(backend.write_calls(), 0);
    }
}
