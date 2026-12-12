//! Types shared by every service while the backend moves from Python to Rust.

pub mod config;
pub mod error;
pub mod service;

pub use config::ServiceKind;
pub use error::{Error, Result};
pub use service::ServiceCoordinates;
