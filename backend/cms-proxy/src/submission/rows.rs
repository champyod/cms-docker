//! The one static joined read for a submission notification.
//!
//! The result and token joins are optional: a submission may have neither, and
//! the score flag is decided from five result columns rather than from a row's
//! presence alone. Both timestamps become UTC Unix seconds in SQL.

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
pub(crate) const SUBMISSION_PROJECTION: &str = "\
    SELECT s.id, p.contest_id, p.hidden, s.official, \
           extract(epoch from (s.timestamp at time zone 'UTC'))::bigint AS timestamp, \
           u.username, t.name AS task_name, \
           r.score, r.score_details IS NOT NULL AS has_score_details, \
           r.public_score, \
           r.public_score_details IS NOT NULL AS has_public_score_details, \
           r.ranking_score_details, \
           extract(epoch from (tok.timestamp at time zone 'UTC'))::bigint AS token_timestamp \
    FROM submissions AS s \
    JOIN participations AS p ON p.id = s.participation_id \
    JOIN users AS u ON u.id = p.user_id \
    JOIN tasks AS t ON t.id = s.task_id \
    LEFT JOIN submission_results AS r \
           ON r.submission_id = s.id AND r.dataset_id = t.active_dataset_id \
    LEFT JOIN tokens AS tok ON tok.submission_id = s.id \
    WHERE s.id = $1";
