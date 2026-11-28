//! The seven-method table, the inherited trigger and shared clone state.

use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use cms_db::SubmissionId;
use cms_proto::Method;
use cms_proxy::ProxyService;
use serde_json::{json, Value};

use crate::{fixtures, prepared};

const CONTEST_ID: i32 = fixtures::CONTEST_ID;

#[test]
fn the_table_has_seven_callable_methods_in_python_order() {
    let names: Vec<&str> = ProxyService::methods()
        .into_iter()
        .map(|method| {
            assert!(method.is_callable, "{}", method.name);
            method.name
        })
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
}

#[test]
fn search_operations_not_done_sets_the_wake_flag_and_answers_null() {
    let (_backend, service) = prepared(CONTEST_ID);
    let method: Method<ProxyService> = ProxyService::methods()
        .into_iter()
        .find(|method| method.name == "search_operations_not_done")
        .expect("the inherited trigger");
    let answer = (method.handler)(&json!({}), &service).expect("a handler answer");
    assert_eq!(answer, Value::Null);
    assert!(service.sweeper_wait().is_pending());
}

#[test]
fn clones_share_the_pushed_tasks_sent_sets_and_wake_flag() {
    let (backend, service) = prepared(CONTEST_ID);
    let clone = service.clone();
    backend.set_projection(fixtures::scored(fixtures::SUBMISSION_ID, CONTEST_ID));
    clone
        .submission_scored(SubmissionId(fixtures::SUBMISSION_ID))
        .expect("a score through the clone");
    assert!(service
        .scores_sent_to_rankings()
        .expect("readable state")
        .contains(&fixtures::SUBMISSION_ID));
    assert_eq!(
        service.pushed_task_key().expect("readable state"),
        clone.pushed_task_key().expect("readable state")
    );
    clone.request_sweep();
    assert!(service.sweeper_wait().is_pending());
}

#[test]
fn a_shared_signal_wakes_a_thread_waiting_through_another_clone() {
    let (_backend, service) = prepared(CONTEST_ID);
    let wait = service.sweeper_wait();
    let waiter = Arc::clone(&wait);
    let (sender, receiver) = mpsc::channel();
    let handle = std::thread::spawn(move || {
        let woken = waiter.wait_for(Duration::from_secs(30));
        sender.send(woken).expect("the receiver is alive");
    });
    service.request_sweep();
    assert_eq!(receiver.recv_timeout(Duration::from_secs(2)), Ok(true));
    handle.join().expect("the waiter exited");
    assert!(!wait.is_pending());
}
