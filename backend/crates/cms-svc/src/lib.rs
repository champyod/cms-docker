//! The shared service skeleton: config load, epoch-file logging, and the six inherited base RPCs.

pub mod base_rpcs;
pub mod config;
pub mod logging;

pub use base_rpcs::BaseRpcs;
pub use config::ServiceConfig;
pub use logging::EpochLog;
