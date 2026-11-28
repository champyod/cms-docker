//! Named startup and run failures of the proxy daemon.

/// Why the daemon could not start, serve or stop its sweeper.
#[derive(Debug, thiserror::Error)]
pub enum DaemonError {
    /// The initial announcement of the bound contest failed.
    #[error("the proxy service could not initialize: {0}")]
    Service(String),
    /// The listener could not be bound, could not answer, or stopped accepting.
    #[error("the RPC host failed: {0}")]
    Host(String),
    /// The sweeper thread could not be started.
    #[error("the sweeper thread could not start: {0}")]
    Thread(String),
    /// The sweeper thread did not return cleanly.
    #[error("the sweeper thread failed: {0}")]
    Join(String),
    /// The host failed and the sweeper cleanup reported a second failure.
    #[error("the RPC host failed: {host}; the sweeper cleanup also failed: {cleanup}")]
    HostAndCleanup {
        /// The host failure that decided the process exit.
        host: String,
        /// The wake or join failure seen while releasing the sweeper.
        cleanup: String,
    },
}
