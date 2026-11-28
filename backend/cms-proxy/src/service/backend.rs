//! The synchronous port the proxy service drives on every notification.

use cms_db::{ProjectionBatch, ProjectionScopes, SubmissionId};

use crate::{ContestSnapshot, SubmissionProjection};

use super::error::{ProxyError, TaskContestProjection};

/// The reads and single-transaction write a proxy service needs.
///
/// A service shares one backend across handlers, so an implementation must be
/// safe to call from several threads while the service serializes its state.
pub trait ProxyBackend: Send + Sync {
    /// Resolve the contest this instance serves right now.
    ///
    /// # Errors
    ///
    /// Returns the named lookup error when the registry cannot be read or when
    /// it names no contest for a single-contest service.
    fn contest_binding(&self) -> Result<i32, ProxyError>;

    /// Read the five initial payload maps of one contest.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::ContestNotFound`] for an absent contest and the
    /// named read error for any refused row.
    fn contest_snapshot(&self, contest_id: i32) -> Result<ContestSnapshot, ProxyError>;

    /// Read one submission's notification projection.
    ///
    /// # Errors
    ///
    /// Returns the named read error when the statement or a column is refused.
    /// An absent submission is `None`.
    fn submission_projection(
        &self,
        submission_id: SubmissionId,
    ) -> Result<Option<SubmissionProjection>, ProxyError>;

    /// Read a task's contest membership and active dataset.
    ///
    /// # Errors
    ///
    /// Returns the named read error when the statement is refused. An absent
    /// task is `None`.
    fn task_contest_projection(
        &self,
        task_id: i32,
        contest_id: i32,
    ) -> Result<Option<TaskContestProjection>, ProxyError>;

    /// Read every projection of one task, ordered by submission id.
    ///
    /// # Errors
    ///
    /// Returns the named read error when the statement or a column is refused.
    fn task_submission_projections(
        &self,
        task_id: i32,
    ) -> Result<Vec<SubmissionProjection>, ProxyError>;

    /// Write every batch in one projection transaction.
    ///
    /// # Errors
    ///
    /// Returns the named writer error when a payload or statement is refused.
    fn write_projection(
        &self,
        batches: &[ProjectionBatch],
        scopes: &ProjectionScopes,
    ) -> Result<(), ProxyError>;
}
