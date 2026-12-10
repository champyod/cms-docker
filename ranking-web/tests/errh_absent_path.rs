//! A path the console does not serve is a 404, and a dependency that is down is a 503.
//!
//! WHY these are route tests: the fallback handler answered every unregistered path with the
//! same 503 envelope the health route uses for a missing database, so "no such page" and "the
//! store is unreadable" were indistinguishable on the wire. The handlers' own refusals are the
//! control: without a database `/scores` and `/healthz` must still refuse, which is what keeps
//! the distinction real rather than a blanket relabelling.

use std::net::SocketAddr;

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::{header, Request, StatusCode};
use cms_ranking::config::RankingConfig;
use cms_ranking::{router, AppState};
use tower::ServiceExt;

fn status_of(uri: &str) -> impl std::future::Future<Output = StatusCode> {
    let request = Request::builder()
        .uri(uri)
        .header(header::HOST, "ranking.test")
        .body(Body::empty())
        .expect("a well formed request");
    let mut request = request;
    request.extensions_mut().insert(ConnectInfo(
        "10.9.8.7:5000"
            .parse::<SocketAddr>()
            .expect("a socket address"),
    ));
    async move {
        router(AppState::new(None, RankingConfig::default(), None))
            .oneshot(request)
            .await
            .expect("the router is infallible")
            .status()
    }
}

#[tokio::test]
async fn an_unregistered_path_is_not_found() {
    for uri in ["/favicon.ico", "/definitely-not-here", "/api/scores"] {
        assert_eq!(
            status_of(uri).await,
            StatusCode::NOT_FOUND,
            "{uri} is not a route the console serves"
        );
    }
}

#[tokio::test]
async fn a_dependency_outage_still_refuses() {
    for uri in ["/scores", "/healthz"] {
        assert_eq!(
            status_of(uri).await,
            StatusCode::SERVICE_UNAVAILABLE,
            "{uri} must still report the missing store, not a missing page"
        );
    }
}
