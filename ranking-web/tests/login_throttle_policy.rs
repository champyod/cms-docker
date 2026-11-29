//! L05: the counter policy, and the answer a lockout gets.

use std::time::Duration;

use axum::http::{header, StatusCode};
use cms_ranking::auth::lockout::MAX_ATTEMPTS;
use cms_ranking::login::{decide, lockout_response, Throttle};

/// The address family cannot lock an account it did not fail against: one client behind
/// a shared address must not refuse every administrator who shares it.
#[test]
fn a_shared_address_cannot_lock_an_account_that_has_not_failed() {
    let spent_address = Some((MAX_ATTEMPTS, Duration::from_secs(600)));
    assert_eq!(decide(None, spent_address), Throttle::Challenge);
    assert_eq!(
        decide(
            Some((MAX_ATTEMPTS - 1, Duration::from_secs(600))),
            spent_address
        ),
        Throttle::Challenge
    );
    assert_eq!(
        decide(Some((MAX_ATTEMPTS, Duration::from_secs(600))), None),
        Throttle::Lock
    );
    assert_eq!(decide(None, None), Throttle::Allow);
}

/// The lockout answer is not the outage answer, and it publishes neither the attempt
/// allowance nor the remaining window.
#[tokio::test]
async fn the_lockout_answer_is_not_the_fault_answer() {
    let response = lockout_response();
    assert_eq!(response.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(response.headers().get(header::RETRY_AFTER).is_none());
    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("the body is collectable");
    assert_eq!(
        String::from_utf8(body.to_vec()).expect("utf-8"),
        r#"{"status":"locked"}"#
    );
}
