//! Scripted backend: recorded reads, recorded writes and injected failures.

use std::collections::BTreeMap;
use std::sync::Mutex;

use cms_db::{ProjectionBatch, ProjectionScopes, RankingResource, Scope, SubmissionId};
use cms_proxy::{
    ContestSnapshot, ProxyBackend, ProxyError, SubmissionProjection, TaskContestProjection,
};
use serde_json::Value;

/// One recorded batch, with the scopes named for that write call.
#[derive(Debug, Clone, PartialEq)]
pub struct RecordedWrite {
    /// The resource the batch was written to.
    pub resource: RankingResource,
    /// The exact payload map the writer received.
    pub payloads: BTreeMap<String, Value>,
    /// The explicit scopes of that write, in resource order.
    pub scopes: Vec<(RankingResource, Vec<Scope>)>,
}

/// An in-memory backend whose answers are set by the test.
pub struct FakeBackend {
    binding: Mutex<i32>,
    binding_error: Mutex<Option<ProxyError>>,
    snapshot: Mutex<Option<ContestSnapshot>>,
    projections: Mutex<BTreeMap<i32, Option<SubmissionProjection>>>,
    task_projection: Mutex<Option<TaskContestProjection>>,
    task_submissions: Mutex<Vec<SubmissionProjection>>,
    writes: Mutex<Vec<RecordedWrite>>,
    write_calls: Mutex<usize>,
    failures: Mutex<BTreeMap<usize, ProxyError>>,
    reads: Mutex<Vec<String>>,
}

impl FakeBackend {
    /// A backend bound to `binding` with no scripted rows yet.
    pub fn new(binding: i32) -> Self {
        Self {
            binding: Mutex::new(binding),
            binding_error: Mutex::new(None),
            snapshot: Mutex::new(None),
            projections: Mutex::new(BTreeMap::new()),
            task_projection: Mutex::new(None),
            task_submissions: Mutex::new(Vec::new()),
            writes: Mutex::new(Vec::new()),
            write_calls: Mutex::new(0),
            failures: Mutex::new(BTreeMap::new()),
            reads: Mutex::new(Vec::new()),
        }
    }

    /// Fail the next binding lookup with `error`.
    pub fn fail_binding(&self, error: ProxyError) {
        *self.binding_error.lock().unwrap() = Some(error);
    }

    /// Rebind the instance the next operation will read.
    pub fn set_binding(&self, contest_id: i32) {
        *self.binding.lock().unwrap() = contest_id;
    }

    /// Script the snapshot returned by the next contest read.
    pub fn set_snapshot(&self, snapshot: ContestSnapshot) {
        *self.snapshot.lock().unwrap() = Some(snapshot);
    }

    /// Script one submission projection.
    pub fn set_projection(&self, projection: SubmissionProjection) {
        self.projections
            .lock()
            .unwrap()
            .insert(projection.id.0, Some(projection));
    }

    /// Script the task membership answer.
    pub fn set_task_projection(&self, projection: Option<TaskContestProjection>) {
        *self.task_projection.lock().unwrap() = projection;
    }

    /// Script every submission projection of a task.
    pub fn set_task_submissions(&self, projections: Vec<SubmissionProjection>) {
        *self.task_submissions.lock().unwrap() = projections;
    }

    /// Fail a numbered write call, starting at one.
    pub fn fail_write(&self, call: usize, error: ProxyError) {
        self.failures.lock().unwrap().insert(call, error);
    }

    /// Recorded batches across all write calls.
    pub fn writes(&self) -> Vec<RecordedWrite> {
        self.writes.lock().unwrap().clone()
    }

    /// Number of `write_projection` calls, not the number of batches.
    pub fn write_calls(&self) -> usize {
        *self.write_calls.lock().unwrap()
    }

    /// The read events, in the order the service made them.
    pub fn reads(&self) -> Vec<String> {
        self.reads.lock().unwrap().clone()
    }

    fn record(&self, event: String) {
        self.reads.lock().unwrap().push(event);
    }
}

impl ProxyBackend for FakeBackend {
    fn contest_binding(&self) -> Result<i32, ProxyError> {
        if let Some(error) = self.binding_error.lock().unwrap().take() {
            return Err(error);
        }
        let contest_id = *self.binding.lock().unwrap();
        self.record(format!("binding:{contest_id}"));
        Ok(contest_id)
    }

    fn contest_snapshot(&self, contest_id: i32) -> Result<ContestSnapshot, ProxyError> {
        self.record(format!("snapshot:{contest_id}"));
        self.snapshot
            .lock()
            .unwrap()
            .clone()
            .ok_or(ProxyError::ContestNotFound)
    }

    fn submission_projection(
        &self,
        submission_id: SubmissionId,
    ) -> Result<Option<SubmissionProjection>, ProxyError> {
        self.record(format!("submission:{}", submission_id.0));
        Ok(self
            .projections
            .lock()
            .unwrap()
            .get(&submission_id.0)
            .cloned()
            .flatten())
    }

    fn task_contest_projection(
        &self,
        task_id: i32,
        contest_id: i32,
    ) -> Result<Option<TaskContestProjection>, ProxyError> {
        self.record(format!("membership:{task_id}:{contest_id}"));
        Ok(*self.task_projection.lock().unwrap())
    }

    fn task_submission_projections(
        &self,
        task_id: i32,
    ) -> Result<Vec<SubmissionProjection>, ProxyError> {
        self.record(format!("task_submissions:{task_id}"));
        Ok(self.task_submissions.lock().unwrap().clone())
    }

    fn write_projection(
        &self,
        batches: &[ProjectionBatch],
        scopes: &ProjectionScopes,
    ) -> Result<(), ProxyError> {
        let call = {
            let mut calls = self.write_calls.lock().unwrap();
            *calls += 1;
            *calls
        };
        let recorded = scopes_of(scopes);
        {
            let mut writes = self.writes.lock().unwrap();
            for batch in batches {
                writes.push(RecordedWrite {
                    resource: batch.resource,
                    payloads: batch.payloads.clone(),
                    scopes: recorded.clone(),
                });
            }
        }
        self.record(format!("write:{call}"));
        match self.failures.lock().unwrap().remove(&call) {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }
}

fn scopes_of(scopes: &ProjectionScopes) -> Vec<(RankingResource, Vec<Scope>)> {
    RankingResource::ALL
        .iter()
        .filter_map(|resource| {
            let entries = scopes.get(*resource);
            (!entries.is_empty()).then(|| (*resource, entries.to_vec()))
        })
        .collect()
}
