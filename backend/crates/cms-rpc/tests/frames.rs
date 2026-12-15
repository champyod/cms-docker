use std::fs;
use std::path::{Path, PathBuf};

use cms_rpc::{
    FrameError, MAX_MESSAGE_SIZE, Response, decode_request, decode_response, encode_response,
};
use serde_json::json;

fn corpus() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../verify/rpc/captures/log-service")
}

fn corpus_bytes(name: &str) -> Vec<u8> {
    fs::read(corpus().join(name)).unwrap_or_else(|error| panic!("cannot read {name}: {error}"))
}

const RESPONSES: [&str; 5] = [
    "echo_ok.resp",
    "echo_wrong_secret.resp",
    "echo_no_secret_field.resp",
    "unknown_method.resp",
    "last_messages.resp",
];

#[test]
fn every_captured_response_re_encodes_to_identical_bytes() {
    for name in RESPONSES {
        let expected = corpus_bytes(name);
        let response = decode_response(&expected)
            .unwrap_or_else(|error| panic!("{name} does not decode as a response: {error:?}"));
        let actual = encode_response(&response)
            .unwrap_or_else(|error| panic!("{name} does not encode back: {error:?}"));
        assert_eq!(
            String::from_utf8_lossy(&actual),
            String::from_utf8_lossy(&expected),
            "{name} does not re-encode to the bytes the Python service emitted"
        );
        println!("ok {name}");
    }
}

#[test]
fn a_captured_request_decodes_to_its_fields() {
    let request = decode_request(&corpus_bytes("echo_ok.req")).expect("echo_ok.req decodes");
    assert_eq!(request.id, json!(1));
    assert_eq!(request.method, "echo");
    assert_eq!(request.data, json!({"string": "hello"}));
    assert_eq!(
        request.secret.as_deref(),
        Some("capture-secret-placeholder")
    );
}

#[test]
fn a_request_without_data_is_refused() {
    let error = decode_request(&corpus_bytes("missing_data.req")).expect_err("no __data");
    assert_eq!(error, FrameError::MissingField { name: "__data" });
}

#[test]
fn a_frame_without_the_terminator_is_refused() {
    let mut unterminated = corpus_bytes("echo_ok.resp");
    unterminated.truncate(unterminated.len() - 2);
    assert_eq!(
        decode_response(&unterminated).expect_err("no CRLF"),
        FrameError::NotTerminated
    );
}

#[test]
fn a_frame_exactly_at_the_limit_is_accepted_and_one_byte_over_is_refused() {
    let empty = encode_response(&Response {
        id: json!(0),
        data: json!(""),
        error: None,
    })
    .expect("an empty frame encodes");
    let padding = "x".repeat(MAX_MESSAGE_SIZE - empty.len());
    let at_limit = Response {
        id: json!(0),
        data: json!(padding.clone()),
        error: None,
    };
    assert_eq!(
        encode_response(&at_limit).expect("at the limit").len(),
        MAX_MESSAGE_SIZE
    );

    let over = Response {
        id: json!(0),
        data: json!(format!("{padding}x")),
        error: None,
    };
    assert_eq!(
        encode_response(&over).expect_err("one byte over"),
        FrameError::TooLarge {
            bytes: MAX_MESSAGE_SIZE + 1
        }
    );
}

#[test]
fn non_ascii_is_escaped_the_way_python_escapes_it() {
    let mut encoded = String::new();
    cms_rpc::encode_value(&json!({"name": "Zoë", "astral": "🎯"}), &mut encoded);
    assert!(
        encoded.contains("Zo\\u00eb"),
        "BMP characters escape as \\uXXXX: {encoded}"
    );
    assert!(
        encoded.contains("\\ud83c\\udfaf"),
        "astral characters escape as a surrogate pair: {encoded}"
    );
}

#[test]
fn object_key_order_survives_a_round_trip() {
    let frame = b"{\"__id\": 9, \"__data\": {\"b\": 1, \"a\": 2}, \"__error\": null}\r\n";
    let response = decode_response(frame).expect("decodes");
    let encoded = encode_response(&response).expect("encodes");
    let text = String::from_utf8_lossy(&encoded);
    assert!(
        text.contains("{\"b\": 1, \"a\": 2}"),
        "keys keep the order Python sent: {text}"
    );
}
