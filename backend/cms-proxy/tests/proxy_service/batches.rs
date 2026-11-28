//! Reinitialize order, scopes, rebind, and failed-write state proof.

use std::sync::Arc;

use cms_db::{ProjectionError, RankingResource, Scope};
use cms_proxy::{ProxyError, ProxyService};

use crate::fake::FakeBackend;
use crate::fixtures::{expected_snapshot, snapshot, CONTEST_ID, OTHER_CONTEST_ID};

type Setup = (Arc<FakeBackend>, ProxyService);

fn setup(binding: i32) -> Setup {
    let backend = Arc::new(FakeBackend::new(binding));
    let service = ProxyService::new(backend.clone());
    (backend, service)
}

fn scopes(contest_id: i32, keys: &[&str]) -> Vec<(RankingResource, Vec<Scope>)> {
    vec![
        (
            RankingResource::Tasks,
            keys.iter()
                .map(|key| Scope::Text((*key).to_owned()))
                .collect(),
        ),
        (RankingResource::Hidden, vec![Scope::Id(contest_id)]),
    ]
}

#[test]
fn reinitialize_writes_five_batches_in_python_order() {
    let (backend, service) = setup(CONTEST_ID);
    backend.set_snapshot(snapshot(CONTEST_ID, "sum_contest"));
    service.reinitialize().expect("a successful push");
    let writes = backend.writes();
    let expected = expected_snapshot(CONTEST_ID, "sum_contest");
    assert_eq!(writes.len(), 5);
    for (write, (resource, payloads)) in writes.iter().zip(expected) {
        assert_eq!(write.resource, resource);
        assert_eq!(write.payloads, payloads);
    }
    let expected_scopes = scopes(CONTEST_ID, &["sum_contest"]);
    assert_eq!(writes[3].scopes, expected_scopes);
    assert_eq!(writes[4].scopes, expected_scopes);
    assert_eq!(
        service.pushed_task_key().expect("a readable state"),
        Some("sum_contest".to_owned())
    );
}

#[test]
fn a_rebind_keeps_the_previous_task_key_as_a_prune_scope() {
    let (backend, service) = setup(CONTEST_ID);
    backend.set_snapshot(snapshot(CONTEST_ID, "sum_contest"));
    service.reinitialize().expect("the first push");
    backend.set_binding(OTHER_CONTEST_ID);
    backend.set_snapshot(snapshot(OTHER_CONTEST_ID, "new_sum_contest"));
    service.reinitialize().expect("the second push");
    let writes = backend.writes();
    assert_eq!(writes.len(), 10);
    let expected_scopes = scopes(OTHER_CONTEST_ID, &["new_sum_contest", "sum_contest"]);
    assert_eq!(writes[8].scopes, expected_scopes);
    assert_eq!(writes[9].scopes, expected_scopes);
    assert!(backend.reads().contains(&"binding:7003".to_owned()));
    assert!(backend.reads().contains(&"snapshot:7003".to_owned()));
    assert_eq!(
        service.pushed_task_key().expect("a readable state"),
        Some("new_sum_contest".to_owned())
    );
}

#[test]
fn a_failed_write_does_not_advance_the_pushed_key() {
    let (backend, service) = setup(CONTEST_ID);
    backend.set_snapshot(snapshot(CONTEST_ID, "sum_contest"));
    service.reinitialize().expect("the first push");
    backend.set_snapshot(snapshot(CONTEST_ID, "renamed"));
    backend.fail_write(
        2,
        ProxyError::Projection {
            source: ProjectionError::Mapping("refused".to_owned()),
        },
    );
    let error = service.reinitialize().expect_err("a refused write");
    assert!(matches!(error, ProxyError::Projection { .. }));
    assert_eq!(
        service.pushed_task_key().expect("a readable state"),
        Some("sum_contest".to_owned())
    );
    assert_eq!(backend.write_calls(), 2);
}

#[test]
fn a_missing_contest_is_named_exactly() {
    let (backend, service) = setup(CONTEST_ID);
    let error = service.reinitialize().expect_err("an absent contest");
    assert_eq!(error.to_string(), "Contest not found.");
    assert_eq!(backend.write_calls(), 0);
}
