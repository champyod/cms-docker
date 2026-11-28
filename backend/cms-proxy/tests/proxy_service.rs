//! Orchestration and final-batch parity proof with a scripted backend.
//!
//! RUN: `cargo test -p cms-proxy --test proxy_service`
//!
//! The expected maps are literals written from `ProxyService.py`, never values
//! produced by the service or copied out of the fake backend's input. Live
//! snapshot and submission targets remain the read and payload parity proof;
//! this target proves order, scopes, skip rules, sent sets and batch fusion.

#[path = "proxy_service/batches.rs"]
mod batches;
#[path = "proxy_service/dataset.rs"]
mod dataset;
#[path = "proxy_service/fake.rs"]
mod fake;
#[path = "proxy_service/fixtures.rs"]
mod fixtures;
#[path = "proxy_service/methods.rs"]
mod methods;
#[path = "proxy_service/notifications.rs"]
mod notifications;
