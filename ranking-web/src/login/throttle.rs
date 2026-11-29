//! What the two failure counters decide about the next login attempt.
//!
//! The account family (one hashed username with the address it came from) owns the lock.
//! The address family counts every failure from that address across usernames, and it can
//! only demand a challenge: a lock keyed on the address alone turns one client's failures
//! into every account behind a shared address being refused (F-203).

use std::time::Duration;

use axum::http::StatusCode;
use axum::response::{IntoResponse, Json, Response};
use serde::Serialize;

use crate::auth::lockout::{self, MAX_ATTEMPTS};

/// The address budget, counted across usernames, after which a challenge is owed.
pub const ADDRESS_CHALLENGE_ATTEMPTS: u32 = MAX_ATTEMPTS;

/// The next attempt's standing, read from the counters before any credential is compared.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Throttle {
    Allow,
    Challenge,
    Lock,
}

pub fn decide(account: Option<(u32, Duration)>, address: Option<(u32, Duration)>) -> Throttle {
    if lockout::verdict(account, None).locked {
        return Throttle::Lock;
    }
    match address {
        Some((count, _)) if count >= ADDRESS_CHALLENGE_ATTEMPTS => Throttle::Challenge,
        _ => Throttle::Allow,
    }
}

#[derive(Serialize)]
struct Locked {
    status: &'static str,
}

/// The lockout answer: a status and a body distinct from the fault answer, and no
/// remaining window, so the caller learns only that this account is spent.
pub fn lockout_response() -> Response {
    (
        StatusCode::TOO_MANY_REQUESTS,
        Json(Locked { status: "locked" }),
    )
        .into_response()
}
