//! L09: a sign-out is a same-origin POST, and a cross-site request must not clear the
//! session.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use axum::response::Response;
use cms_ranking::config::RankingConfig;
use cms_ranking::{router, AppState};
use tower::ServiceExt;

const HOST: &str = "ranking.cms.mwit.ac.th";

async fn logout(method: &str, extra: &[(&str, &str)]) -> Response {
    let mut builder = Request::builder()
        .method(method)
        .uri("/logout")
        .header(header::HOST, HOST);
    for (name, value) in extra {
        builder = builder.header(*name, *value);
    }
    let config = RankingConfig {
        session_secret: Some("test-secret".to_string()),
        ..Default::default()
    };
    router(AppState::new(None, config, None))
        .oneshot(builder.body(Body::empty()).expect("a well formed request"))
        .await
        .expect("the router is infallible")
}

fn cleared_cookie(response: &Response) -> bool {
    response
        .headers()
        .get_all(header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .any(|value| value.contains("ranking_session=;") && value.contains("Max-Age=0"))
}

#[tokio::test]
async fn a_cross_site_post_does_not_clear_the_session() {
    let response = logout(
        "POST",
        &[
            (header::ORIGIN.as_str(), "https://evil.example"),
            ("sec-fetch-site", "cross-site"),
        ],
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert!(!cleared_cookie(&response));
}

#[tokio::test]
async fn a_cross_site_post_without_an_origin_does_not_clear_the_session() {
    let response = logout("POST", &[("sec-fetch-site", "cross-site")]).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert!(!cleared_cookie(&response));
}

/// A request that says nothing about where it came from is refused rather than trusted.
#[tokio::test]
async fn a_post_with_no_origin_and_no_fetch_site_does_not_clear_the_session() {
    let response = logout("POST", &[]).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert!(!cleared_cookie(&response));
}

#[tokio::test]
async fn a_same_origin_post_still_clears_the_session() {
    let response = logout(
        "POST",
        &[(header::ORIGIN.as_str(), "https://ranking.cms.mwit.ac.th")],
    )
    .await;
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert!(cleared_cookie(&response));
}

#[tokio::test]
async fn a_same_origin_fetch_post_still_clears_the_session() {
    let response = logout("POST", &[("sec-fetch-site", "same-origin")]).await;
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert!(cleared_cookie(&response));
}

#[tokio::test]
async fn a_get_never_clears_the_session() {
    let response = logout(
        "GET",
        &[(header::ORIGIN.as_str(), "https://ranking.cms.mwit.ac.th")],
    )
    .await;
    assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    assert!(!cleared_cookie(&response));
}
