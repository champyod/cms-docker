//! L08: the health counters answer the operator surface, not the public vhost.

use std::net::SocketAddr;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use axum::response::Response;
use cms_ranking::config::RankingConfig;
use cms_ranking::trusted_proxy::TrustedProxy;
use cms_ranking::{router, AppState};
use tower::ServiceExt;

fn config(proxies: &[&str]) -> RankingConfig {
    RankingConfig {
        trusted_proxies: proxies
            .iter()
            .map(|entry| TrustedProxy::parse(entry).expect("a proxy network"))
            .collect(),
        ..Default::default()
    }
}

async fn get(
    uri: &str,
    config: RankingConfig,
    peer: Option<SocketAddr>,
    forwarded: Option<&str>,
) -> Response {
    let mut builder = Request::builder()
        .uri(uri)
        .header(header::HOST, "ranking.test");
    if let Some(forwarded) = forwarded {
        builder = builder.header("x-forwarded-for", forwarded);
    }
    let mut request = builder.body(Body::empty()).expect("a well formed request");
    if let Some(peer) = peer {
        request.extensions_mut().insert(ConnectInfo(peer));
    }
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
async fn the_public_vhost_no_longer_serves_diagnostics() {
    let response = get(
        "/diagnostics",
        config(&["198.51.100.0/24"]),
        Some("198.51.100.9:5000".parse().expect("a socket address")),
        Some("203.0.113.7"),
    )
    .await;
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&response), "/login");
}

/// A request from the proxy itself still arrived through the public front door; it must
/// not become the operator path just because it carries no forwarded chain.
#[tokio::test]
async fn a_trusted_proxy_without_a_forwarded_chain_is_not_the_operator() {
    let response = get(
        "/diagnostics",
        config(&["198.51.100.0/24"]),
        Some("198.51.100.9:5000".parse().expect("a socket address")),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&response), "/login");
}

/// The panel reaches the console over the internal network, not through the proxy, and
/// holds no cookie: it must reach the handler. Without a database the handler refuses,
/// which proves the request was not redirected by the gate.
#[tokio::test]
async fn the_operator_surface_still_answers() {
    let response = get(
        "/diagnostics",
        config(&["198.51.100.0/24"]),
        Some("10.9.8.7:5000".parse().expect("a socket address")),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(!response.status().is_redirection());
}

/// Trust is declared, never assumed: a console that names no front proxy answers only a
/// session, so an undeclared deployment cannot expose the counters by default.
#[tokio::test]
async fn a_console_with_no_declared_front_door_serves_only_a_session() {
    let response = get(
        "/diagnostics",
        config(&[]),
        Some("10.9.8.7:5000".parse().expect("a socket address")),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(location(&response), "/login");
}

#[tokio::test]
async fn the_health_route_stays_anonymous() {
    let response = get(
        "/healthz",
        config(&["198.51.100.0/24"]),
        Some("198.51.100.9:5000".parse().expect("a socket address")),
        Some("203.0.113.7"),
    )
    .await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
}
