//! One static, fully bound read of a task's contest membership.

use sqlx::postgres::PgConnection;
use sqlx::FromRow;

use crate::service::error::TaskContestProjection;
use crate::service::ProxyError;

const TASK_MEMBERSHIP: &str = "\
    SELECT EXISTS(SELECT 1 FROM contest_tasks WHERE task_id = $1 AND contest_id = $2) \
           AS in_contest, t.active_dataset_id \
    FROM tasks AS t WHERE t.id = $1";

#[derive(Debug, FromRow)]
struct TaskMembershipRow {
    in_contest: bool,
    active_dataset_id: Option<i32>,
}

/// Read one task's contest membership and active dataset.
///
/// # Errors
///
/// Returns [`ProxyError::Database`] when the statement or a column is refused.
/// An absent task is `None`.
pub async fn read_task_contest_projection(
    connection: &mut PgConnection,
    task_id: i32,
    contest_id: i32,
) -> Result<Option<TaskContestProjection>, ProxyError> {
    let row = sqlx::query_as::<_, TaskMembershipRow>(TASK_MEMBERSHIP)
        .bind(task_id)
        .bind(contest_id)
        .fetch_optional(&mut *connection)
        .await
        .map_err(|error| ProxyError::Database(format!("reading task membership: {error}")))?;
    Ok(row.map(|row| TaskContestProjection {
        in_contest: row.in_contest,
        active_dataset_id: row.active_dataset_id,
    }))
}

#[cfg(test)]
mod tests {
    use super::TASK_MEMBERSHIP;

    #[test]
    fn membership_is_read_with_bound_ids_and_no_interpolated_name() {
        assert_eq!(TASK_MEMBERSHIP.matches("$1").count(), 2);
        assert_eq!(TASK_MEMBERSHIP.matches("$2").count(), 1);
        assert!(TASK_MEMBERSHIP.contains("contest_tasks"));
        assert!(TASK_MEMBERSHIP.contains("active_dataset_id"));
    }
}
