//! The callable method table and its argument refusals.

use std::sync::Arc;

use cms_proto::Method;
use cms_proxy::{ProxyService, TaskContestProjection};
use serde_json::{json, Value};

use crate::fake::FakeBackend;
use crate::fixtures::{scored, snapshot, CONTEST_ID, SUBMISSION_ID, TASK_ID};

type Setup = (Arc<FakeBackend>, ProxyService);

fn setup() -> Setup {
    let backend = Arc::new(FakeBackend::new(CONTEST_ID));
    let service = ProxyService::new(backend.clone());
    (backend, service)
}

fn find(methods: &[Method<ProxyService>], name: &str) -> Method<ProxyService> {
    methods
        .iter()
        .copied()
        .find(|method| method.name == name)
        .unwrap_or_else(|| panic!("no method named {name}"))
}

#[test]
fn the_table_carries_echo_quit_four_notifications_and_the_trigger() {
    let names: Vec<&str> = ProxyService::methods()
        .iter()
        .map(|method| method.name)
        .collect();
    assert_eq!(
        names,
        vec![
            "echo",
            "quit",
            "reinitialize",
            "submission_scored",
            "submission_tokened",
            "dataset_updated",
            "search_operations_not_done",
        ]
    );
    assert!(ProxyService::methods()
        .iter()
        .all(|method| method.is_callable));
    assert!(names.contains(&"search_operations_not_done"));
}

#[test]
fn every_direct_handler_answers_null_on_success() {
    let (backend, service) = setup();
    backend.set_snapshot(snapshot(CONTEST_ID, "sum_contest"));
    backend.set_projection(scored(SUBMISSION_ID, CONTEST_ID));
    backend.set_task_projection(Some(TaskContestProjection {
        in_contest: true,
        active_dataset_id: Some(801),
    }));
    let methods = ProxyService::methods();
    let calls = [
        (find(&methods, "reinitialize"), json!({})),
        (
            find(&methods, "submission_scored"),
            json!({ "submission_id": SUBMISSION_ID }),
        ),
        (
            find(&methods, "submission_tokened"),
            json!({ "submission_id": SUBMISSION_ID }),
        ),
        (
            find(&methods, "dataset_updated"),
            json!({ "task_id": TASK_ID }),
        ),
    ];
    for (method, data) in calls {
        assert_eq!(
            (method.handler)(&data, &service).expect("a successful call"),
            Value::Null,
            "{} answers null",
            method.name
        );
    }
}

#[test]
fn missing_and_non_integer_arguments_are_refused_by_name() {
    let (_, service) = setup();
    let methods = ProxyService::methods();
    let missing = [
        ("submission_scored", "submission_id"),
        ("submission_tokened", "submission_id"),
        ("dataset_updated", "task_id"),
    ];
    for (name, argument) in missing {
        let method = find(&methods, name);
        let error = (method.handler)(&json!({}), &service).expect_err("a missing argument");
        assert!(error.contains(name) && error.contains(argument), "{error}");
        let mut wrong_args = serde_json::Map::new();
        wrong_args.insert(argument.to_owned(), json!("42"));
        let wrong = (method.handler)(&Value::Object(wrong_args), &service)
            .expect_err("a non-integer argument");
        assert!(wrong.contains(name) && wrong.contains(argument), "{wrong}");
    }
}

#[test]
fn a_not_found_call_reaches_the_handler_verbatim() {
    let (_, service) = setup();
    let method = find(&ProxyService::methods(), "submission_scored");
    let error = (method.handler)(&json!({ "submission_id": SUBMISSION_ID }), &service)
        .expect_err("an absent submission");
    assert_eq!(error, "Submission not found.");
}
