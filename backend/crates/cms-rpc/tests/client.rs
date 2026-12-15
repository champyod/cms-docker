use std::time::Duration;

use cms_rpc::client::{BREAKER_COOLDOWN, RETRY_BASE, RETRY_MAX_INTERVAL};
use cms_rpc::{AUTH_FAILURE, Client, ClientError, Server};
use serde_json::{Value, json};

fn echo(data: Value) -> Result<Value, String> {
    match data.get("string") {
        Some(text) => Ok(text.clone()),
        None => Err("echo requires a string".to_owned()),
    }
}

fn spawn_server(secret: &str) -> std::net::SocketAddr {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let address = listener.local_addr().expect("address");
    let server = Server::new(Some(secret.to_owned())).with_method("echo", echo);
    std::thread::spawn(move || server.serve(listener, &|_line: &str| {}));
    address
}

#[test]
fn the_backoff_matches_the_python_schedule() {
    let mut client = Client::new("127.0.0.1:1", None);
    let expected = [500_u64, 1000, 2000, 4000, 8000, 16000, 30000, 30000];
    for (index, expected_millis) in expected.iter().enumerate() {
        assert!(!client.try_connect(), "port 1 never accepts");
        assert_eq!(client.failures() as usize, index + 1);
        assert_eq!(
            client.retry_delay(),
            Duration::from_millis(*expected_millis),
            "attempt {} waits {} ms",
            index + 1,
            expected_millis
        );
    }
    assert_eq!(RETRY_BASE, Duration::from_millis(500));
    assert_eq!(RETRY_MAX_INTERVAL, Duration::from_secs(30));
}

#[test]
fn a_call_reaches_a_running_server() {
    let address = spawn_server("right");
    let mut client = Client::new(address.to_string(), Some("right".to_owned()));
    let data = client
        .call("echo", json!({"string": "hello"}))
        .expect("call");
    assert_eq!(data, json!("hello"));
    assert!(client.is_connected());
    assert_eq!(client.failures(), 0);
}

#[test]
fn a_wrong_secret_is_refused_with_the_captured_text() {
    let address = spawn_server("right");
    let mut client = Client::new(address.to_string(), Some("wrong".to_owned()));
    let error = client
        .call("echo", json!({"string": "hello"}))
        .expect_err("refused");
    assert_eq!(error, ClientError::Refused(AUTH_FAILURE.to_owned()));
}

#[test]
fn an_unreachable_peer_reports_disconnected() {
    let mut client = Client::new("127.0.0.1:1", None);
    assert_eq!(
        client
            .call("echo", json!({"string": "hello"}))
            .expect_err("down"),
        ClientError::Disconnected
    );
}

#[test]
fn the_breaker_probes_at_cooldown_after_capped_waits() {
    let mut client = Client::new("127.0.0.1:1", None);
    for _ in 0..10 {
        client.try_connect();
    }
    assert_eq!(client.retry_delay(), BREAKER_COOLDOWN);
}

#[test]
fn the_connect_hook_fires_once_per_connection() {
    let address = spawn_server("right");
    let connects = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counter = std::sync::Arc::clone(&connects);
    let mut client =
        Client::new(address.to_string(), Some("right".to_owned())).on_connect(move || {
            counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        });
    client
        .call("echo", json!({"string": "hello"}))
        .expect("call");
    assert_eq!(connects.load(std::sync::atomic::Ordering::SeqCst), 1);
}

#[test]
fn the_disconnect_hook_reports_why_the_link_ended() {
    let reasons = std::sync::Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
    let sink = std::sync::Arc::clone(&reasons);
    let mut client = Client::new("127.0.0.1:1", None).on_disconnect(move |reason| {
        sink.lock().expect("lock").push(reason.to_owned());
    });
    let _ = client.try_connect();
    let recorded = reasons.lock().expect("lock").clone();
    assert_eq!(recorded, vec!["connect failed".to_owned()]);
}
