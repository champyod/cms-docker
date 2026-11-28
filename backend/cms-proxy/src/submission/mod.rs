//! The submission projection reader and its notification payload builders.
//!
//! One static joined read carries the fields `ProxyService.operations_for_score`
//! and `operations_for_token` need, plus the contest and participation flags a
//! later RPC host must validate. This module reads and shapes only: it writes
//! no projection, opens no socket and enqueues no work.

use cms_db::SubmissionId;
use sqlx::postgres::PgConnection;

mod payload;
mod rows;

pub use payload::{score_payloads, token_payloads, SubmissionPayloadError, SubmissionPayloads};
use rows::{
    submission_by_contest_sql, submission_by_id_sql, submission_by_task_sql, SubmissionRow,
};

/// Why a submission projection could not be read.
#[derive(Debug, thiserror::Error)]
pub enum SubmissionProjectionError {
    /// A statement or a typed column was refused.
    #[error("reading the submission projection: {source}")]
    Database {
        /// The refused statement or column.
        #[from]
        source: sqlx::Error,
    },
}

/// The joined read model of one submission.
#[derive(Debug, Clone, PartialEq)]
pub struct SubmissionProjection {
    /// The submission's id.
    pub id: SubmissionId,
    /// The contest of the submission's participation.
    pub contest_id: i32,
    /// Whether that participation is hidden.
    pub hidden: bool,
    /// Whether the submission counts toward the ranking.
    pub official: bool,
    /// The submission time as UTC Unix seconds.
    pub timestamp: i64,
    /// The participant's real username, before ranking encoding.
    pub username: String,
    /// The task's real name, before ranking encoding.
    pub task_name: String,
    /// Whether all five result fields of `SubmissionResult.scored()` are present.
    pub scored: bool,
    /// The unrounded score, absent until a scoring pass writes it.
    pub score: Option<f64>,
    /// The one ranking-detail line the ranking table shows.
    pub ranking_score_details: Option<Vec<String>>,
    /// The token time as UTC Unix seconds, absent when no token was played.
    pub token_timestamp: Option<i64>,
}

/// Read one submission's notification projection.
///
/// # Errors
///
/// Returns [`SubmissionProjectionError::Database`] when the statement or one
/// of its typed columns is refused. An absent submission is `None`.
pub async fn read_submission_projection(
    connection: &mut PgConnection,
    submission_id: SubmissionId,
) -> Result<Option<SubmissionProjection>, SubmissionProjectionError> {
    let row = sqlx::query_as::<_, SubmissionRow>(submission_by_id_sql())
        .bind(submission_id.0)
        .fetch_optional(&mut *connection)
        .await?;
    Ok(row.map(SubmissionProjection::from))
}

/// Read every projection of one task, ordered by submission id.
///
/// # Errors
///
/// Returns [`SubmissionProjectionError::Database`] when the statement or one
/// of its typed columns is refused. An empty task yields an empty vector.
pub async fn read_task_submission_projections(
    connection: &mut PgConnection,
    task_id: i32,
) -> Result<Vec<SubmissionProjection>, SubmissionProjectionError> {
    let rows = sqlx::query_as::<_, SubmissionRow>(submission_by_task_sql())
        .bind(task_id)
        .fetch_all(&mut *connection)
        .await?;
    Ok(rows.into_iter().map(SubmissionProjection::from).collect())
}

/// Read every projection of one contest's participations, ordered by submission id.
///
/// # Errors
///
/// Returns [`SubmissionProjectionError::Database`] when the statement or one
/// of its typed columns is refused. An empty contest yields an empty vector.
pub async fn read_contest_submission_projections(
    connection: &mut PgConnection,
    contest_id: i32,
) -> Result<Vec<SubmissionProjection>, SubmissionProjectionError> {
    let rows = sqlx::query_as::<_, SubmissionRow>(submission_by_contest_sql())
        .bind(contest_id)
        .fetch_all(&mut *connection)
        .await?;
    Ok(rows.into_iter().map(SubmissionProjection::from).collect())
}

impl From<SubmissionRow> for SubmissionProjection {
    fn from(row: SubmissionRow) -> Self {
        let scored = is_scored(&row);
        Self {
            id: SubmissionId(row.id),
            contest_id: row.contest_id,
            hidden: row.hidden,
            official: row.official,
            timestamp: row.timestamp,
            username: row.username,
            task_name: row.task_name,
            scored,
            score: row.score,
            ranking_score_details: row.ranking_score_details,
            token_timestamp: row.token_timestamp,
        }
    }
}

fn is_scored(row: &SubmissionRow) -> bool {
    row.score.is_some()
        && row.has_score_details
        && row.public_score.is_some()
        && row.has_public_score_details
        && row.ranking_score_details.is_some()
}
