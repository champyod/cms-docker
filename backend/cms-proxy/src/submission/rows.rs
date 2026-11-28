//! The one static joined read for a submission notification.
//!
//! The result and token joins are optional: a submission may have neither, and
//! the score flag is decided from five result columns rather than from a row's
//! presence alone. Both timestamps become UTC Unix seconds in SQL.
//!
//! One shared SELECT and FROM serve the by-id and by-task reads; only the
//! bound where clause differs, so neither can interpolate caller text.

use std::sync::OnceLock;

use sqlx::FromRow;

/// The joined columns needed by the projection and its payload builders.
#[derive(Debug, FromRow)]
pub(crate) struct SubmissionRow {
    pub(crate) id: i32,
    pub(crate) contest_id: i32,
    pub(crate) hidden: bool,
    pub(crate) official: bool,
    pub(crate) timestamp: i64,
    pub(crate) username: String,
    pub(crate) task_name: String,
    pub(crate) score: Option<f64>,
    pub(crate) has_score_details: bool,
    pub(crate) public_score: Option<f64>,
    pub(crate) has_public_score_details: bool,
    pub(crate) ranking_score_details: Option<Vec<String>>,
    pub(crate) token_timestamp: Option<i64>,
}

/// One submission with its contest, user, task, active-dataset result and token.
/// The columns and joins common to both reads.
pub(crate) const SUBMISSION_SELECT: &str = "\
    SELECT s.id, p.contest_id, p.hidden, s.official, \
           extract(epoch from (s.timestamp at time zone 'UTC'))::bigint AS timestamp, \
           u.username, t.name AS task_name, \
           r.score, r.score_details IS NOT NULL AS has_score_details, \
           r.public_score, \
           r.public_score_details IS NOT NULL AS has_public_score_details, \
           r.ranking_score_details, \
           extract(epoch from (tok.timestamp at time zone 'UTC'))::bigint AS token_timestamp";

/// The joins common to both reads.
pub(crate) const SUBMISSION_FROM: &str = "\
    FROM submissions AS s \
    JOIN participations AS p ON p.id = s.participation_id \
    JOIN users AS u ON u.id = p.user_id \
    JOIN tasks AS t ON t.id = s.task_id \
    LEFT JOIN submission_results AS r \
           ON r.submission_id = s.id AND r.dataset_id = t.active_dataset_id \
    LEFT JOIN tokens AS tok ON tok.submission_id = s.id";

const BY_ID_WHERE: &str = " WHERE s.id = $1";
const BY_TASK_WHERE: &str = " WHERE s.task_id = $1 ORDER BY s.id";
const BY_CONTEST_WHERE: &str = " WHERE p.contest_id = $1 ORDER BY s.id";

static BY_ID_SQL: OnceLock<String> = OnceLock::new();
static BY_TASK_SQL: OnceLock<String> = OnceLock::new();
static BY_CONTEST_SQL: OnceLock<String> = OnceLock::new();

/// The one-submission statement, with one bound id.
pub(crate) fn submission_by_id_sql() -> &'static str {
    BY_ID_SQL.get_or_init(|| format!("{SUBMISSION_SELECT} {SUBMISSION_FROM} {BY_ID_WHERE}"))
}

/// The task statement, with one bound task id and a stable submission order.
pub(crate) fn submission_by_task_sql() -> &'static str {
    BY_TASK_SQL.get_or_init(|| format!("{SUBMISSION_SELECT} {SUBMISSION_FROM} {BY_TASK_WHERE}"))
}

/// The contest statement, with one bound participation contest and a stable order.
pub(crate) fn submission_by_contest_sql() -> &'static str {
    BY_CONTEST_SQL
        .get_or_init(|| format!("{SUBMISSION_SELECT} {SUBMISSION_FROM} {BY_CONTEST_WHERE}"))
}

#[cfg(test)]
mod tests {
    use super::{
        submission_by_contest_sql, submission_by_id_sql, submission_by_task_sql, SUBMISSION_FROM,
        SUBMISSION_SELECT,
    };

    #[test]
    fn both_reads_share_the_columns_and_joins() {
        for statement in [
            submission_by_id_sql(),
            submission_by_task_sql(),
            submission_by_contest_sql(),
        ] {
            assert!(statement.starts_with(SUBMISSION_SELECT));
            assert!(statement.contains(SUBMISSION_FROM));
            assert_eq!(statement.matches("$1").count(), 1);
        }
        assert!(submission_by_task_sql().contains("ORDER BY s.id"));
    }

    #[test]
    fn the_contest_read_filters_the_participation_and_orders_by_id() {
        let statement = submission_by_contest_sql();
        assert!(statement.contains("WHERE p.contest_id = $1"));
        assert!(statement.ends_with("ORDER BY s.id"));
    }
}
