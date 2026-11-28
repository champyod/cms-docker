//! The blocking database port and the static task-membership read.

mod backend;
mod tasks;

pub use backend::DatabaseBackend;
pub use tasks::read_task_contest_projection;
