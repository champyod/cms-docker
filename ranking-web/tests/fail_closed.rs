use std::net::SocketAddr;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use cms_ranking::config::RankingConfig;
use cms_ranking::trusted_proxy::TrustedProxy;
use cms_ranking::{router, AppState};
use tower::ServiceExt;

/// A direct caller on the console's own network, which is the operator surface. The
/// proxies are declared so the direct peer is not mistaken for the front door.
fn operator_config() -> RankingConfig {
    RankingConfig {
        trusted_proxies: vec![TrustedProxy::parse("198.51.100.0/24").expect("a proxy network")],
        ..Default::default()
    }
}

async fn status_of(uri: &str) -> StatusCode {
    let mut request = Request::builder()
        .uri(uri)
        .header(header::HOST, "ranking.test")
        .body(Body::empty())
        .expect("a well formed request");
    request.extensions_mut().insert(ConnectInfo(
        "10.9.8.7:5000"
            .parse::<SocketAddr>()
            .expect("a socket address"),
    ));
    router(AppState::new(None, operator_config(), None))
        .oneshot(request)
        .await
        .expect("the router is infallible")
        .status()
}

#[tokio::test]
async fn health_reports_unavailable_without_a_database() {
    assert_eq!(status_of("/healthz").await, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn an_unimplemented_route_refuses_instead_of_answering() {
    assert_eq!(status_of("/scores").await, StatusCode::SERVICE_UNAVAILABLE);
}

/// On the operator surface the diagnostics request reaches the handler without a session,
/// because the admin panel reads it over the internal network and holds no console
/// cookie. With no database it refuses (503) rather than redirecting to /login: a 302
/// would be indistinguishable from "everything is fine" to a caller that only checks for
/// success.
#[tokio::test]
async fn diagnostics_reaches_the_handler_on_the_operator_surface() {
    let status = status_of("/diagnostics").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        !status.is_redirection(),
        "the operator surface must not be sent to the login page"
    );
}
