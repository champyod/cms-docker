//! Read-only contest snapshots for the ranking proxy.
//!
//! [`read_contest_snapshot`] shapes the five payload maps that
//! `ProxyService.initialize` queues for one contest: contest, tasks, teams,
//! users and hidden. It reads rows and resolves the contest's username policy;
//! it does not enqueue work, write a projection, open a socket or manage a
//! transaction.
//!
//! [`read_submission_projection`] reads one submission and its notification
//! fields; `score_payloads` and `token_payloads` shape the maps that
//! `operations_for_score` and `operations_for_token` queue. Contest,
//! visibility and officiality checks belong to the later RPC host.
//!
//! [`ProxyService`] serializes the four notifications, composes them onto the
//! base RPC table and keeps the last pushed task key and the sent-id sets.
//! [`DatabaseBackend`] resolves the contest binding per call over one runtime
//! and one lazy pool; no socket, environment or sweeper belongs to the crate.
//!
//! `read_task_contest_projection` and `read_task_submission_projections` back
//! the dataset refresh with two bound, connection-local reads.
//!
//! # Errors
//!
//! [`SnapshotError`] names a missing contest, a refused read, an unreadable
//! score-type parameter document, a refused username row and an unreadable
//! score mode. A task whose score type cannot be built is not an error: it is
//! reported in [`ContestSnapshot::task_problems`] and left out of the task map.
//! [`SubmissionProjectionError`] names a refused submission read;
//! [`SubmissionPayloadError`] names a missing score or token needed by a
//! notification.

#![deny(missing_docs)]
#![forbid(unsafe_code)]

mod service;
mod snapshot;
mod submission;

pub use service::{
    read_task_contest_projection, DatabaseBackend, ProxyBackend, ProxyError, ProxyService,
    TaskContestProjection,
};
pub use snapshot::{
    read_contest_snapshot, ContestSnapshot, SnapshotError, TaskProblem, TaskProblemReason,
};
pub use submission::{
    read_submission_projection, read_task_submission_projections, score_payloads, token_payloads,
    SubmissionPayloadError, SubmissionPayloads, SubmissionProjection, SubmissionProjectionError,
};
