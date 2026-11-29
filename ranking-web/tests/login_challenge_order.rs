//! L05: the challenge runs before the credential comparison, so a token that is absent
//! or cannot be checked ends the attempt instead of reaching the password check.

use std::collections::HashMap;
use std::net::SocketAddr;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use axum::response::Response;
use cms_ranking::config::{CaptchaConfig, CaptchaKeys, CaptchaProvider, RankingConfig};
use cms_ranking::{router, AppState};
use tower::ServiceExt;

fn turnstile(enabled: bool, keys: bool) -> CaptchaConfig {
    let mut captcha = CaptchaConfig {
        enabled,
        threshold: 3,
        providers: vec![CaptchaProvider::Turnstile],
        keys: HashMap::new(),
    };
    captcha.keys.insert(
        CaptchaProvider::Turnstile,
        CaptchaKeys {
            site_key: if keys {
                "site-key".to_string()
            } else {
                String::new()
            },
            secret_key: if keys {
                "secret-key".to_string()
            } else {
                String::new()
            },
        },
    );
    captcha
}

fn config(captcha: CaptchaConfig) -> RankingConfig {
    RankingConfig {
        captcha,
        ..Default::default()
    }
}

/// Posts the sign-in form with no database and no counters, so only the challenge can
/// answer: a request that gets past it would refuse on the store instead.
async fn post_login(config: RankingConfig, form: &str) -> Response {
    let mut request = Request::builder()
        .method("POST")
        .uri("/login")
        .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .header(header::HOST, "ranking.test")
        .body(Body::from(form.to_string()))
        .expect("a well formed request");
    request
        .extensions_mut()
        .insert(ConnectInfo(SocketAddr::from(([203, 0, 113, 9], 43120))));
    router(AppState::new(None, config, None))
        .oneshot(request)
        .await
        .expect("the router is infallible")
}

fn location(response: &Response) -> String {
    response
        .headers()
        .get(header::LOCATION)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string()
}

#[tokio::test]
async fn an_absent_challenge_token_never_reaches_the_credential_comparison() {
    let response = post_login(
        config(turnstile(true, true)),
        "username=operator&password=wrong",
    )
    .await;
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&response), "/login?error=challenge");
}

/// A token the console cannot check must fail closed: enabled with no key pair is the
/// deployment mistake, and it must not turn into an open door for a forged token.
#[tokio::test]
async fn a_forged_challenge_token_never_reaches_the_credential_comparison() {
    let response = post_login(
        config(turnstile(true, false)),
        "username=operator&password=wrong&cf-turnstile-response=forged-token",
    )
    .await;
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&response), "/login?error=challenge");
}
