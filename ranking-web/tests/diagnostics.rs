//! The diagnostics route: the surface that makes the fold's forgiving path visible.
//!
//! WHY these are route tests and not fold tests: `skipped_overrides` and
//! `skipped_subchanges` were computed correctly for a long time and still reached
//! nobody, because no route served them. The unit behaviour was never the bug.

use std::net::SocketAddr;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use cms_ranking::config::RankingConfig;
use cms_ranking::trusted_proxy::TrustedProxy;
use cms_ranking::{router, AppState};
use tower::ServiceExt;

/// The panel is a direct caller on the console's own network and holds no cookie, so the
/// request is made on the operator surface; the declared proxy is a different peer.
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

/// Without a database the route refuses. It must not answer with zeros, because
/// "nothing was dropped" and "the store is unreadable" would then be indistinguishable
/// — the same reason every other read route refuses.
#[tokio::test]
async fn diagnostics_refuses_rather_than_reporting_zeros_without_a_database() {
    assert_eq!(
        status_of("/diagnostics").await,
        StatusCode::SERVICE_UNAVAILABLE
    );
}

/// The route is reachable at all, which is the regression: the counters existed with no
/// consumer, so a dropped override was invisible to an operator.
#[tokio::test]
async fn diagnostics_is_a_served_route_and_not_a_404() {
    let status = status_of("/diagnostics").await;
    assert_ne!(
        status,
        StatusCode::NOT_FOUND,
        "diagnostics must be registered on the router"
    );
}
