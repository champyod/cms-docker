//! Shared login-security policy and storage for every CMS surface.
//!
//! The counter algorithm, the attempt ledger contract and the refusal table
//! live here so the contest web server, the admin web server and the panel
//! answer one login rule instead of three. Storage is either process-local or
//! a shared Redis; the database ledger is deliberately outside this crate.
//!
//! # Errors
//!
//! [`SecurityError`] names an unreachable Redis, a refused command, a
//! malformed stored value, a bad test URL, a non-finite span or computed
//! local expiry, a failed clock, and a counter or insertion sequence
//! overflow, without carrying a URL or a secret. The library never logs: the
//! caller owns logs. [`BackendSelection`] carries the exact fallback error, or
//! none when Redis is disabled or healthy.

#![deny(missing_docs)]
#![forbid(unsafe_code)]

mod counters;
mod policy;
mod refusal;
mod storage;

pub use counters::LoginFailureCounters;
pub use policy::{
    attempt_entry, is_loopback, FailureReport, LoginAttemptContext, ATTEMPTS_NAMESPACE,
    ATTEMPT_LIMIT, COUNTER_NAMESPACE, FAILURE_WINDOW, MAX_BUCKETS, MAX_UA_LENGTH,
};
pub use refusal::{
    locked_refusal, refusal_for_outcome, registration_refusal, CaptchaOutcome, LoginRefusal,
    CHALLENGE_FAILED, CHALLENGE_MESSAGE, CHALLENGE_REASON, CREDENTIALS, CREDENTIALS_MESSAGE,
    CREDENTIALS_REASON, LOCKED_MESSAGE, LOCKED_REASON, LOCKED_STATUS, UNAVAILABLE,
    UNAVAILABLE_MESSAGE, UNAVAILABLE_REASON,
};

pub use storage::{
    build_backend, disposable_redis_config, local_backend_with_clock, BackendSelection,
    CounterStorage, LocalBackend, RedisBackend, SecurityConfig,
};

/// A named failure of the login-security store.
#[derive(Debug, Eq, PartialEq, thiserror::Error)]
pub enum SecurityError {
    /// Redis was configured but could not be reached.
    #[error("redis is configured but unreachable")]
    Unreachable,
    /// A Redis command failed after the connection was established.
    #[error("a redis command failed")]
    Command,
    /// A stored value could not be interpreted.
    #[error("a stored counter is malformed")]
    MalformedValue,
    /// A test URL did not name a disposable loopback database.
    #[error("redis test URL must be redis scheme, loopback host and a nonzero database")]
    InvalidTestUrl,
    /// An input span or a computed local expiry was not finite.
    #[error("an expiry span or computed expiry is not finite")]
    InvalidSpan,
    /// A counter increment or local insertion sequence would exceed its range.
    #[error("a login counter or insertion sequence would overflow")]
    Overflow,
    /// A monotonic reading or wall-clock conversion was unusable.
    #[error("the clock is unusable")]
    Clock,
}
