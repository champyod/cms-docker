//! Read-only contest snapshots for the ranking proxy.
//!
//! [`read_contest_snapshot`] shapes the five payload maps that
//! `ProxyService.initialize` queues for one contest: contest, tasks, teams,
//! users and hidden. It reads rows and resolves the contest's username policy;
//! it does not enqueue work, write a projection, open a socket or manage a
//! transaction.
//!
//! # Errors
//!
//! [`SnapshotError`] names a missing contest, a refused read, an unreadable
//! score-type parameter document, a refused username row and an unreadable
//! score mode. A task whose score type cannot be built is not an error: it is
//! reported in [`ContestSnapshot::task_problems`] and left out of the task map.

#![deny(missing_docs)]
#![forbid(unsafe_code)]

mod snapshot;

pub use snapshot::{
    read_contest_snapshot, ContestSnapshot, SnapshotError, TaskProblem, TaskProblemReason,
};
