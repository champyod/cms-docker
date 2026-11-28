//! The serialized application service behind the RPC table.
//!
//! All four notifications hold one mutex for the whole read, validate, shape
//! and write pass, the way `TriggeredService` serializes operations. The
//! contest is resolved from the registry once per pass, never frozen in the
//! service: a rebind is observed by the next call. The stored task key keeps
//! the previous prune scope across a rename or a rebind.
//! Direct notifications read the submission before resolving the binding, so
//! an absent submission outranks a binding failure as it does in Python.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex};

use cms_db::{ProjectionBatch, ProjectionScopes, RankingResource, Scope, SubmissionId};
use serde_json::Value;

use crate::{
    score_payloads, token_payloads, ContestSnapshot, SubmissionPayloads, SubmissionProjection,
};

use super::backend::ProxyBackend;
use super::error::ProxyError;

struct ServiceState {
    pushed_tasks: Option<(String, BTreeMap<String, Value>)>,
    scores_sent_to_rankings: BTreeSet<i32>,
    tokens_sent_to_rankings: BTreeSet<i32>,
}

type ScoreBatches = (BTreeMap<String, Value>, BTreeMap<String, Value>, Vec<i32>);

/// The proxy application service shared by the synchronous RPC handlers.
pub struct ProxyService {
    backend: Arc<dyn ProxyBackend>,
    state: Mutex<ServiceState>,
}

impl ProxyService {
    /// Build a service over `backend`; the contest is resolved on each call.
    #[must_use]
    pub fn new(backend: Arc<dyn ProxyBackend>) -> Self {
        Self {
            backend,
            state: Mutex::new(ServiceState {
                pushed_tasks: None,
                scores_sent_to_rankings: BTreeSet::new(),
                tokens_sent_to_rankings: BTreeSet::new(),
            }),
        }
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

    /// Re-announce the five initial payloads of the currently bound contest.
    ///
    /// # Errors
    ///
    /// Returns the named binding, snapshot or writer error. A refused write
    /// leaves the stored task key untouched.
    pub fn reinitialize(&self) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let contest_id = self.backend.contest_binding()?;
        self.reinitialize_for(contest_id, &mut state)
    }

    /// Announce a score after the Python contest, visibility and official checks.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::SubmissionNotFound`] for an absent submission, the
    /// named read, payload or writer error otherwise. Ignored calls return `Ok`.
    pub fn submission_scored(&self, submission_id: SubmissionId) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let Some(projection) = self.backend.submission_projection(submission_id)? else {
            return Err(ProxyError::SubmissionNotFound);
        };
        let contest_id = self.backend.contest_binding()?;
        if !is_visible_official(&projection, contest_id) {
            return Ok(());
        }
        let payloads = score_payloads(&projection)?;
        self.write_notification(&payloads)?;
        state.scores_sent_to_rankings.insert(submission_id.0);
        Ok(())
    }

    /// Announce a token after the Python contest, visibility and official checks.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::SubmissionNotFound`] for an absent submission and
    /// [`ProxyError::Payload`] for a submission with no token. Ignored calls
    /// return `Ok`.
    pub fn submission_tokened(&self, submission_id: SubmissionId) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let Some(projection) = self.backend.submission_projection(submission_id)? else {
            return Err(ProxyError::SubmissionNotFound);
        };
        let contest_id = self.backend.contest_binding()?;
        if !is_visible_official(&projection, contest_id) {
            return Ok(());
        }
        let payloads = token_payloads(&projection)?;
        self.write_notification(&payloads)?;
        state.tokens_sent_to_rankings.insert(submission_id.0);
        Ok(())
    }

    /// Re-announce a contest and atomically rescore one task's visible rows.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::TaskNotFound`] for an absent task and the named
    /// binding, writer or payload error otherwise. Other contests and tasks
    /// without an active dataset are ignored.
    pub fn dataset_updated(&self, task_id: i32) -> Result<(), ProxyError> {
        let mut state = self.state()?;
        let contest_id = self.backend.contest_binding()?;
        let Some(membership) = self.backend.task_contest_projection(task_id, contest_id)? else {
            return Err(ProxyError::TaskNotFound);
        };
        if !membership.in_contest || membership.active_dataset_id.is_none() {
            return Ok(());
        }
        self.reinitialize_for(contest_id, &mut state)?;
        let eligible: Vec<SubmissionProjection> = self
            .backend
            .task_submission_projections(task_id)?
            .into_iter()
            .filter(|row| is_visible_official(row, contest_id) && row.scored)
            .collect();
        let (submissions, subchanges, ids) = score_batches(&eligible)?;
        self.write_combined(submissions, subchanges)?;
        state.scores_sent_to_rankings.extend(ids);
        Ok(())
    }

    fn state(&self) -> Result<std::sync::MutexGuard<'_, ServiceState>, ProxyError> {
        self.state.lock().map_err(|_| ProxyError::Poisoned)
    }

    fn reinitialize_for(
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

    fn write_notification(&self, payloads: &SubmissionPayloads) -> Result<(), ProxyError> {
        self.write_combined(payloads.submission.clone(), payloads.subchanges.clone())
    }

    fn write_combined(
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

fn batch(resource: RankingResource, payloads: &BTreeMap<String, Value>) -> ProjectionBatch {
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

fn score_batches(projections: &[SubmissionProjection]) -> Result<ScoreBatches, ProxyError> {
    let mut submissions = BTreeMap::new();
    let mut subchanges = BTreeMap::new();
    let mut ids = Vec::new();
    for projection in projections {
        let payloads = score_payloads(projection)?;
        submissions.extend(payloads.submission);
        subchanges.extend(payloads.subchanges);
        ids.push(projection.id.0);
    }
    Ok((submissions, subchanges, ids))
}

fn is_visible_official(projection: &SubmissionProjection, contest_id: i32) -> bool {
    projection.contest_id == contest_id && !projection.hidden && projection.official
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
            "postgres://user:secret@db.example.invalid:15433/cmsdb_test",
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
