//! External Python oracle values for the shared login-security policy.
//!
//! Every literal below was printed by `cms-parity:local` from this tree's
//! `src/cms/server/{login_counters,login_refusal,captcha}.py` with a fixed
//! clock and config, then transcribed here. No expectation is derived from
//! the crate under test.

use cms_security::{
    attempt_entry, is_loopback, locked_refusal, refusal_for_outcome, registration_refusal,
    CaptchaOutcome, LoginAttemptContext, CREDENTIALS, LOCKED_MESSAGE, LOCKED_STATUS, UNAVAILABLE,
};

const LOCKED_BODY: &str =
    "{\"error\":\"Account or IP address locked out after too many failed attempts. Retry later.\",\"reason\":\"locked_out\",\"retry_after_seconds\":0}";

#[test]
fn loopback_classification_matches_python_ipaddress() {
    let cases = [
        ("127.0.0.1", true),
        ("127.255.255.255", true),
        ("192.0.2.10", false),
        ("::1", true),
        ("0:0:0:0:0:0:0:1", true),
        ("::ffff:7f00:1", false),
        ("::ffff:127.0.0.1", false),
        ("0:0:0:0:0:0:00:1", true),
        ("::1%lo", true),
        ("::1%", false),
        ("::01", true),
        ("fe80::1%lo", false),
        ("not-an-ip", false),
        ("", false),
        ("256.1.1.1", false),
        ("127.0.0.1 ", false),
    ];
    for (ip, expected) in cases {
        assert_eq!(is_loopback(ip), expected, "ip {ip:?}");
    }
}

#[test]
fn attempt_entry_matches_the_python_panel_shape() {
    let context = LoginAttemptContext::new("panel", "/api/login", Some("A".repeat(500) + "é"));
    let value: serde_json::Value =
        serde_json::from_str(&attempt_entry("192.0.2.10", &context, 1_700_000_000_123))
            .expect("the entry is JSON");
    assert_eq!(value["at"], serde_json::json!(1_700_000_000_123_i64));
    assert_eq!(value["ip"], serde_json::json!("192.0.2.10"));
    assert_eq!(value["surfaceKey"], serde_json::json!("panel"));
    assert_eq!(value["path"], serde_json::json!("/api/login"));
    assert_eq!(
        value["ua"]
            .as_str()
            .expect("ua is a string")
            .chars()
            .count(),
        501
    );
}

#[test]
fn an_absent_user_agent_stays_null() {
    let context = LoginAttemptContext::new("contest", "/login", None);
    let value: serde_json::Value =
        serde_json::from_str(&attempt_entry("192.0.2.10", &context, 1_700_000_000_123))
            .expect("the entry is JSON");
    assert_eq!(value["ua"], serde_json::Value::Null);
    assert_eq!(value["surfaceKey"], serde_json::json!("contest"));
}

#[test]
fn unicode_user_agents_truncate_at_512_code_points() {
    let context = LoginAttemptContext::new("s", "p", Some("é".repeat(600)));
    let value: serde_json::Value =
        serde_json::from_str(&attempt_entry("ip", &context, 1)).expect("the entry is JSON");
    assert_eq!(
        value["ua"]
            .as_str()
            .expect("ua is a string")
            .chars()
            .count(),
        512
    );
}

#[test]
fn refusal_for_known_outcomes_matches_python() {
    assert!(refusal_for_outcome(CaptchaOutcome::ALLOWED).is_none());
    let challenge = refusal_for_outcome(CaptchaOutcome::CHALLENGE_FAILED).expect("a refusal");
    assert_eq!(challenge.status, 403);
    assert_eq!(challenge.reason, "captcha_failed");
    assert_eq!(
        challenge.message,
        "The login challenge could not be verified. Retry."
    );
    assert_eq!(
        challenge.body(),
        serde_json::json!({
            "error": "The login challenge could not be verified. Retry.",
            "reason": "captcha_failed",
        })
    );
    let unavailable = refusal_for_outcome(CaptchaOutcome::PROVIDER_UNREACHABLE).expect("a refusal");
    assert_eq!(unavailable.status, 503);
    assert_eq!(unavailable.reason, "captcha_unavailable");
    assert_eq!(
        unavailable.message,
        "The login challenge service is unreachable. Retry later."
    );
}

#[test]
fn registration_uses_the_pre_credential_status() {
    let challenge = registration_refusal(CaptchaOutcome::CHALLENGE_FAILED).expect("a refusal");
    assert_eq!(challenge.status, LOCKED_STATUS);
    assert_eq!(challenge.reason, "captcha_failed");
    let unavailable =
        registration_refusal(CaptchaOutcome::PROVIDER_UNREACHABLE).expect("a refusal");
    assert_eq!(unavailable.status, 503);
    assert!(registration_refusal(CaptchaOutcome::ALLOWED).is_none());
}

#[test]
fn credentials_and_unavailable_constants_match_python() {
    assert_eq!(CREDENTIALS.status, 403);
    assert_eq!(CREDENTIALS.reason, "credentials");
    assert_eq!(CREDENTIALS.message, "Login failed");
    assert_eq!(UNAVAILABLE.status, 503);
    assert_eq!(
        UNAVAILABLE.body(),
        serde_json::json!({
            "error": "The login challenge service is unreachable. Retry later.",
            "reason": "captcha_unavailable",
        })
    );
}

#[test]
fn locked_refusal_truncates_positive_waits_and_keeps_the_half_second_zero() {
    assert_eq!(locked_refusal(0.0).retry_after, Some(900));
    let half = locked_refusal(0.5);
    assert_eq!(half.retry_after, Some(0));
    assert_eq!(half.status, 429);
    assert_eq!(half.reason, "locked_out");
    assert_eq!(half.message, LOCKED_MESSAGE);
    assert_eq!(
        serde_json::to_string(&half.body()).expect("body"),
        LOCKED_BODY
    );
    assert_eq!(locked_refusal(12.9).retry_after, Some(12));
    assert_eq!(locked_refusal(-1.0).retry_after, Some(900));
}
