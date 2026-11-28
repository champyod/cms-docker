//! The serialized proxy application service and the synchronous port it drives.
//!
//! [`ProxyService`] owns a shared [`ProxyBackend`] and the state Python's
//! `TriggeredService` serializes: the last pushed task key and the scored and
//! tokened id sets a later sweeper reads. The contest id resolves per pass
//! from the registry, never at construction. [`DatabaseBackend`] bridges
//! synchronous RPC handlers to `sqlx` through one runtime and one lazy pool.
//!
//! The method table composes the base `echo` and `quit` methods with the four
//! direct `ProxyService` notifications and the inherited sweep trigger.
//!
//! # Errors
//!
//! [`ProxyError`] names the absent row, refused read, payload, writer, runtime
//! and poisoned-state failures. The three not-found variants carry Python's
//! exact sentences.

mod api;
mod backend;
mod core;
mod database;
mod error;
mod notifications;
mod sweep;

pub use backend::ProxyBackend;
pub use core::ProxyService;
pub use database::{read_task_contest_projection, DatabaseBackend};
pub use error::{ProxyError, TaskContestProjection};
pub use sweep::{SweepReport, SweepWait};
