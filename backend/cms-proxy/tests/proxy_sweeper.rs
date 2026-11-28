//! Sweep recovery and method-table proof with a scripted backend.
//!
//! RUN: `cargo test -p cms-proxy --test proxy_sweeper`
//!
//! Expected payloads are literals from `ProxyService.py`, shared with the
//! service-core tests; this target proves what the sweeper selects and when it
//! writes, not that the payload builders are correct.

#[path = "proxy_sweeper/failures.rs"]
mod failures;
#[path = "proxy_sweeper/fake.rs"]
mod fake;
#[path = "proxy_service/fixtures.rs"]
pub mod fixtures;
#[path = "proxy_sweeper/helpers.rs"]
mod helpers;
#[path = "proxy_sweeper/methods.rs"]
mod methods;
#[path = "proxy_sweeper/recovery.rs"]
mod recovery;

use std::sync::Arc;

use cms_db::RankingResource;
use cms_proxy::ProxyService;

pub(crate) const CONTEST_KEY: &str = "sum_contest";

/// A service whose task state is already announced and whose writes are cleared.
pub(crate) fn prepared(contest_id: i32) -> (Arc<fake::FakeBackend>, ProxyService) {
    let backend = Arc::new(fake::FakeBackend::new(contest_id));
    backend.set_snapshot(fixtures::snapshot(contest_id, CONTEST_KEY));
    backend.set_task_snapshot(helpers::task_snapshot(contest_id, CONTEST_KEY));
    let service = ProxyService::new(backend.clone());
    service.reinitialize().expect("the initial announcement");
    backend.clear_writes();
    (backend, service)
}

/// The resources of every recorded write, in call order.
pub(crate) fn resources(backend: &fake::FakeBackend) -> Vec<RankingResource> {
    backend
        .writes()
        .into_iter()
        .map(|batch| batch.resource)
        .collect()
}
