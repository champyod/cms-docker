use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use cms_svc::{BaseRpcs, ServiceConfig};
use serde_json::json;

fn config(allow_backdoor: bool) -> ServiceConfig {
    ServiceConfig {
        type_name: "ScoringService".to_owned(),
        shard: 0,
        contest_id: None,
        log_dir: PathBuf::from("/tmp/cms-svc-test"),
        rpc_secret: Some("right".to_owned()),
        allow_backdoor,
        backdoor_enabled: false,
        executor_count: 0,
    }
}

fn base(allow_backdoor: bool) -> BaseRpcs {
    BaseRpcs::new(
        config(allow_backdoor),
        Arc::new(AtomicBool::new(false)),
        Arc::new(AtomicBool::new(false)),
    )
}

#[test]
fn echo_returns_the_string_it_was_given() {
    let data = base(false).echo(json!({"string": "hello"})).expect("echo");
    assert_eq!(data, json!("hello"));
}

#[test]
fn echo_without_a_string_is_an_error() {
    let error = base(false).echo(json!({})).expect_err("no string");
    assert_eq!(error, "echo requires a string");
}

#[test]
fn the_backdoor_is_refused_when_it_is_not_allowed() {
    let instance = base(false);
    for method in ["start_backdoor", "stop_backdoor"] {
        let error = match method {
            "start_backdoor" => instance.start_backdoor(json!({})),
            _ => instance.stop_backdoor(json!({})),
        }
        .expect_err("refused");
        assert_eq!(error, "Backdoor RPC is disabled.");
    }
}

#[test]
fn queue_status_starts_empty_and_a_sweep_is_a_no_op() {
    let instance = base(false);
    assert_eq!(instance.queue_status(json!({})).expect("queue"), json!([]));
    assert_eq!(
        instance
            .search_operations_not_done(json!({}))
            .expect("sweep"),
        json!(null)
    );
}

#[test]
fn quit_asks_for_shutdown_and_reports_the_fatal_flag() {
    let instance = base(false);
    let reply = instance
        .quit(json!({"reason": "restart", "fatal": true}))
        .expect("quit");
    assert_eq!(reply, json!({"reason": "restart", "fatal": true}));
    assert!(instance.is_shutting_down());
    assert!(instance.is_fatal());
}
