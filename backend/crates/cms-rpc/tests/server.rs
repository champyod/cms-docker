use std::sync::{Arc, Mutex};

use cms_rpc::{AUTH_FAILURE, Request, Server, decode_request};
use serde_json::{Value, json};

fn echo(data: Value) -> Result<Value, String> {
    match data.get("string") {
        Some(text) => Ok(text.clone()),
        None => Err("echo requires a string".to_owned()),
    }
}

fn request(frame: &str) -> Request {
    decode_request(frame.as_bytes()).expect("test frame decodes")
}

fn server(secret: Option<&str>) -> Server {
    let secret = secret.map(str::to_owned);
    Server::new(secret).with_method("echo", echo)
}

#[test]
fn an_unset_secret_refuses_even_a_plausible_secret() {
    let response = server(None).respond(&request(
        "{\"__id\": 1, \"__method\": \"echo\", \"__data\": {\"string\": \"hi\"}, \"__secret\": \"x\"}\r\n",
    ));
    assert_eq!(response.error.as_deref(), Some(AUTH_FAILURE));
    assert_eq!(response.data, Value::Null);
}

#[test]
fn a_wrong_secret_gets_the_captured_refusal() {
    let response = server(Some("right")).respond(&request(
        "{\"__id\": 2, \"__method\": \"echo\", \"__data\": {\"string\": \"hi\"}, \"__secret\": \"wrong\"}\r\n",
    ));
    assert_eq!(response.error.as_deref(), Some(AUTH_FAILURE));
}

#[test]
fn a_missing_secret_is_refused() {
    let response = server(Some("right")).respond(&request(
        "{\"__id\": 3, \"__method\": \"echo\", \"__data\": {\"string\": \"hi\"}}\r\n",
    ));
    assert_eq!(response.error.as_deref(), Some(AUTH_FAILURE));
}

#[test]
fn the_right_secret_dispatches_to_the_method() {
    let response = server(Some("right")).respond(&request(
        "{\"__id\": 4, \"__method\": \"echo\", \"__data\": {\"string\": \"hi\"}, \"__secret\": \"right\"}\r\n",
    ));
    assert_eq!(response.error, None);
    assert_eq!(response.data, json!("hi"));
}

#[test]
fn an_unknown_method_is_named_in_the_error() {
    let response = server(Some("right")).respond(&request(
        "{\"__id\": 5, \"__method\": \"nope\", \"__data\": {}, \"__secret\": \"right\"}\r\n",
    ));
    assert_eq!(
        response.error.as_deref(),
        Some("Method nope doesn't exist.")
    );
}

#[test]
fn the_secret_is_not_written_to_the_log() {
    let log = Arc::new(Mutex::new(Vec::<String>::new()));
    let sink = Arc::clone(&log);
    let secret = "right";
    let server = server(Some(secret));
    let log_closure = move |line: &str| {
        sink.lock().expect("log lock").push(line.to_owned());
    };
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
    let address = listener.local_addr().expect("address");
    let _handle = std::thread::spawn(move || server.serve(listener, &log_closure));

    let mut stream = std::net::TcpStream::connect(address).expect("connect");
    use std::io::Write;
    stream
        .write_all(
            b"{\"__id\": 6, \"__method\": \"echo\", \"__data\": {\"string\": \"hi\"}, \"__secret\": \"wrong\"}\r\n",
        )
        .expect("write");
    drop(stream);

    let mut lines = Vec::new();
    for _ in 0..200 {
        lines = log.lock().expect("log lock").clone();
        if !lines.is_empty() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    assert!(
        lines
            .iter()
            .any(|line| line == cms_rpc::server::AUTH_REFUSAL_LOG)
    );
    assert!(
        !lines.iter().any(|line| line.contains(secret)),
        "no log line may carry the secret"
    );
}
