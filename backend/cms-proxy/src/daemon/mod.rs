//! The bound RPC host and the thread that keeps its sweep running.
//!
//! [`ProxyDaemon::bind`] owns the listener but answers nothing; [`ProxyDaemon::run`]
//! announces the initial snapshot first, then serves and joins one sweeper.
//! The sweeper is a `std` thread because the database port blocks on its own
//! Tokio runtime and cannot run as a task inside that runtime.

mod error;
mod host;
mod sweeper;

pub use error::DaemonError;
pub use host::ProxyDaemon;
