use axum::extract::State;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json, Redirect, Response};

use crate::auth::session;
use crate::http::Health;
use crate::store::sessions;
use crate::AppState;

pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if !same_origin(&headers) {
        return forbidden();
    }
    if let (Some(session), Some(db)) = (
        session::from_headers(state.config().session_secret.as_deref(), &headers),
        state.db(),
    ) {
        // WHY ignore the delete error: the cookie is cleared regardless; a database outage
        // must not keep the browser presenting a token it can no longer use.
        let _ = sessions::delete(db.pool(), &session.session_id).await;
    }
    let mut response = Redirect::to("/login").into_response();
    if let Ok(value) = session::clear_cookie(state.config().cookie_secure).parse() {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
    response
}

/// A cross-site POST must not clear a session, so the origin is checked before anything
/// is deleted: the Origin must name the host this request reached. A client that sends no
/// Origin must at least say the request is same-origin; both missing is refused rather
/// than assumed harmless (F-601).
fn same_origin(headers: &HeaderMap) -> bool {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok());
    match headers
        .get(header::ORIGIN)
        .and_then(|value| value.to_str().ok())
    {
        Some(origin) => match (origin_authority(origin), host) {
            (Some(authority), Some(host)) => authority.eq_ignore_ascii_case(host),
            _ => false,
        },
        None => headers
            .get("sec-fetch-site")
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.eq_ignore_ascii_case("same-origin")),
    }
}

fn origin_authority(origin: &str) -> Option<&str> {
    let (scheme, rest) = origin.split_once("://")?;
    if !matches!(scheme, "http" | "https") {
        return None;
    }
    let authority = rest.split('/').next()?;
    (!authority.is_empty()).then_some(authority)
}

fn forbidden() -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(Health {
            status: "forbidden",
        }),
    )
        .into_response()
}
