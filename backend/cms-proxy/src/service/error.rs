//! Named service failures and the task-membership read model.

/// Why a proxy operation could not complete.
#[derive(Debug, thiserror::Error)]
pub enum ProxyError {
    /// The contest this service watches does not exist.
    #[error("Contest not found.")]
    ContestNotFound,
    /// The notified submission does not exist.
    #[error("Submission not found.")]
    SubmissionNotFound,
    /// The task whose dataset changed does not exist.
    #[error("Task not found.")]
    TaskNotFound,
    /// An initial snapshot read or payload was refused.
    #[error("reading the contest snapshot: {source}")]
    Snapshot {
        /// The refused read or payload.
        #[from]
        source: crate::SnapshotError,
    },
    /// A submission projection read was refused.
    #[error("reading a submission projection: {source}")]
    Submission {
        /// The refused read.
        #[from]
        source: crate::SubmissionProjectionError,
    },
    /// A notification payload could not be built.
    #[error("building a notification payload: {source}")]
    Payload {
        /// The refused payload.
        #[from]
        source: crate::SubmissionPayloadError,
    },
    /// The projection writer refused a batch or a transaction.
    #[error("writing the projection: {source}")]
    Projection {
        /// The refused write.
        #[from]
        source: cms_db::ProjectionError,
    },
    /// A database guard could not be prepared without exposing its URL.
    #[error("proxy database: {0}")]
    Database(String),
    /// The blocking runtime could not be built.
    #[error("proxy runtime: {0}")]
    Runtime(String),
    /// A panic poisoned the mutex that serializes the service.
    #[error("the service state is unusable after a panic while it was held")]
    Poisoned,
}

/// Whether a task belongs to the watched contest and which dataset it uses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TaskContestProjection {
    /// Whether `contest_tasks` holds this task and contest pair.
    pub in_contest: bool,
    /// The task's active dataset id, when one is set.
    pub active_dataset_id: Option<i32>,
}
