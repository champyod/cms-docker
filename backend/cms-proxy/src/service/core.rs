//! The serialized application service and the state its passes share.
//!
//! [`ProxyService`] owns a shared [`ProxyBackend`] and the state Python's
//! `TriggeredService` serializes: the last pushed task key and the scored and
//! tokened id sets a later sweeper reads. The contest id resolves per pass
//! from the registry, never at construction. A clone shares the state and the
//! sweep signal, so handlers and the sweeper observe one service.
//!
//! # Errors
//!
//! [`ProxyError`] names the absent row, refused read, payload, writer, runtime
//! and poisoned-state failures. The three not-found variants carry Python's
//! exact sentences.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex, MutexGuard};

use cms_db::{ProjectionBatch, ProjectionScopes, RankingResource, Scope};
use serde_json::Value;

use crate::{ContestSnapshot, SubmissionPayloads};

use super::backend::ProxyBackend;
use super::error::ProxyError;
use super::sweep::SweepWait;

pub(crate) struct ServiceState {
    pub(crate) pushed_tasks: Option<(String, BTreeMap<String, Value>)>,
    pub(crate) scores_sent_to_rankings: BTreeSet<i32>,
    pub(crate) tokens_sent_to_rankings: BTreeSet<i32>,
}

/// The proxy application service shared by the synchronous RPC handlers.
#[derive(Clone)]
pub struct ProxyService {
    backend: Arc<dyn ProxyBackend>,
    state: Arc<Mutex<ServiceState>>,
    sweeper: Arc<SweepWait>,
}

impl ProxyService {
    /// Build a service over `backend`; the contest is resolved on each call.
    #[must_use]
    pub fn new(backend: Arc<dyn ProxyBackend>) -> Self {
        Self {
            backend,
            state: Arc::new(Mutex::new(ServiceState {
                pushed_tasks: None,
                scores_sent_to_rankings: BTreeSet::new(),
                tokens_sent_to_rankings: BTreeSet::new(),
            })),
            sweeper: Arc::new(SweepWait::new()),
        }
    }

    pub(crate) fn backend(&self) -> &dyn ProxyBackend {
        self.backend.as_ref()
    }

    pub(crate) fn shared_sweeper(&self) -> Arc<SweepWait> {
        Arc::clone(&self.sweeper)
    }

    pub(crate) fn state(&self) -> Result<MutexGuard<'_, ServiceState>, ProxyError> {
        self.state.lock().map_err(|_| ProxyError::Poisoned)
    }

    /// The encoded contest key of the last successful initial push.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::Poisoned`] if a panic left the state locked.
    pub fn pushed_task_key(&self) -> Result<Option<String>, ProxyError> {
        Ok(self.state()?.pushed_tasks.as_ref().map(|key| key.0.clone()))
    }

    /// Ids recorded after a successful score push.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::Poisoned`] if a panic left the state locked.
    pub fn scores_sent_to_rankings(&self) -> Result<BTreeSet<i32>, ProxyError> {
        Ok(self.state()?.scores_sent_to_rankings.clone())
    }

    /// Ids recorded after a successful token push.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::Poisoned`] if a panic left the state locked.
    pub fn tokens_sent_to_rankings(&self) -> Result<BTreeSet<i32>, ProxyError> {
        Ok(self.state()?.tokens_sent_to_rankings.clone())
    }

    pub(crate) fn reinitialize_for(
        &self,
        contest_id: i32,
        state: &mut ServiceState,
    ) -> Result<(), ProxyError> {
        let snapshot = self.backend.contest_snapshot(contest_id)?;
        let mut scopes = ProjectionScopes::new();
        scopes.set(RankingResource::Hidden, vec![Scope::Id(contest_id)]);
        let mut tasks = vec![Scope::Text(snapshot.contest_key.clone())];
        if let Some((pushed_key, _)) = &state.pushed_tasks {
            tasks.push(Scope::Text(pushed_key.clone()));
        }
        scopes.set(RankingResource::Tasks, tasks);
        self.backend
            .write_projection(&snapshot_batches(&snapshot), &scopes)?;
        state.pushed_tasks = Some((snapshot.contest_key, snapshot.tasks));
        Ok(())
    }

    pub(crate) fn write_notification(
        &self,
        payloads: &SubmissionPayloads,
    ) -> Result<(), ProxyError> {
        self.write_combined(payloads.submission.clone(), payloads.subchanges.clone())
    }

    pub(crate) fn write_combined(
        &self,
        submissions: BTreeMap<String, Value>,
        subchanges: BTreeMap<String, Value>,
    ) -> Result<(), ProxyError> {
        let batches = vec![
            batch(RankingResource::Submissions, &submissions),
            batch(RankingResource::Subchanges, &subchanges),
        ];
        self.backend
            .write_projection(&batches, &ProjectionScopes::new())
    }
}

pub(crate) fn batch(
    resource: RankingResource,
    payloads: &BTreeMap<String, Value>,
) -> ProjectionBatch {
    ProjectionBatch {
        resource,
        payloads: payloads.clone(),
    }
}

fn snapshot_batches(snapshot: &ContestSnapshot) -> Vec<ProjectionBatch> {
    vec![
        batch(RankingResource::Contests, &snapshot.contest),
        batch(RankingResource::Teams, &snapshot.teams),
        batch(RankingResource::Users, &snapshot.users),
        batch(RankingResource::Hidden, &snapshot.hidden),
        batch(RankingResource::Tasks, &snapshot.tasks),
    ]
}

#[cfg(test)]
mod tests {
    use super::{ProxyError, ProxyService};
    use crate::DatabaseBackend;
    use cms_db::ContestOverride;
    use std::sync::Arc;

    #[test]
    fn a_panicked_lock_is_reported_as_poisoned() {
        let backend = DatabaseBackend::new(
            "postgres://user:***@db.example.invalid:15433/cmsdb_test",
            "proxyservice",
            0,
            ContestOverride::Registry,
        )
        .expect("a lazy pool");
        let service = Arc::new(ProxyService::new(Arc::new(backend)));
        let poisoned = service.clone();
        let handle = std::thread::spawn(move || {
            let _guard = poisoned.state.lock().unwrap();
            panic!("poison the service state");
        });
        assert!(handle.join().is_err());
        assert!(matches!(service.reinitialize(), Err(ProxyError::Poisoned)));
    }
}
