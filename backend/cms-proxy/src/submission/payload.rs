//! Pure score and token payload shaping for one submission projection.
//!
//! The builders take an already-read projection: the SQL layer decides which
//! result and token rows exist, and `encode_ranking_id` owns every key encoding.
//! The unit expectations are written from `ProxyService.py:575-631`, not built
//! by calling these functions.

use std::collections::BTreeMap;

use cms_db::{encode_ranking_id, SubmissionId};
use serde_json::{json, Value as JsonValue};

use super::SubmissionProjection;

/// The submission and subchange maps of one notification.
#[derive(Debug, Clone, PartialEq)]
pub struct SubmissionPayloads {
    /// The single submission payload, keyed by its decimal id.
    pub submission: BTreeMap<String, JsonValue>,
    /// The single subchange payload, keyed by timestamp, id and kind suffix.
    pub subchanges: BTreeMap<String, JsonValue>,
}

/// Why a notification payload could not be built.
#[derive(Debug, thiserror::Error, PartialEq)]
pub enum SubmissionPayloadError {
    /// A scored projection held no score to send unrounded.
    #[error("submission {submission_id} is scored but holds no score")]
    MissingScore {
        /// The submission whose score is absent.
        submission_id: SubmissionId,
    },
    /// The token notification was asked for a submission with no token row.
    #[error("submission {submission_id} has no token timestamp")]
    MissingToken {
        /// The submission whose token is absent.
        submission_id: SubmissionId,
    },
}

/// Build the submission map and the score subchange of one submission.
///
/// # Errors
///
/// Returns [`SubmissionPayloadError::MissingScore`] when a projection marked
/// scored holds no score. An unscored projection omits both `score` and `extra`.
pub fn score_payloads(
    projection: &SubmissionProjection,
) -> Result<SubmissionPayloads, SubmissionPayloadError> {
    let submission_id = projection.id.to_string();
    let mut subchange = BTreeMap::new();
    subchange.insert("submission".to_owned(), json!(submission_id));
    subchange.insert("time".to_owned(), json!(projection.timestamp));
    if projection.scored {
        let score = projection
            .score
            .ok_or(SubmissionPayloadError::MissingScore {
                submission_id: projection.id,
            })?;
        subchange.insert("score".to_owned(), json!(score));
        subchange.insert(
            "extra".to_owned(),
            json!(projection.ranking_score_details.clone().unwrap_or_default()),
        );
    }
    let key = format!("{}{}s", projection.timestamp, submission_id);
    Ok(SubmissionPayloads {
        submission: submission_map(projection, &submission_id),
        subchanges: BTreeMap::from([(key, json!(subchange))]),
    })
}

/// Build the submission map and the token subchange of one submission.
///
/// # Errors
///
/// Returns [`SubmissionPayloadError::MissingToken`] when the projection has no
/// token timestamp; no timestamp is invented for that case.
pub fn token_payloads(
    projection: &SubmissionProjection,
) -> Result<SubmissionPayloads, SubmissionPayloadError> {
    let token_timestamp =
        projection
            .token_timestamp
            .ok_or(SubmissionPayloadError::MissingToken {
                submission_id: projection.id,
            })?;
    let submission_id = projection.id.to_string();
    let mut subchange = BTreeMap::new();
    subchange.insert("submission".to_owned(), json!(submission_id));
    subchange.insert("time".to_owned(), json!(token_timestamp));
    subchange.insert("token".to_owned(), json!(true));
    let key = format!("{token_timestamp}{submission_id}t");
    Ok(SubmissionPayloads {
        submission: submission_map(projection, &submission_id),
        subchanges: BTreeMap::from([(key, json!(subchange))]),
    })
}

fn submission_map(
    projection: &SubmissionProjection,
    submission_id: &str,
) -> BTreeMap<String, JsonValue> {
    BTreeMap::from([(
        submission_id.to_owned(),
        json!({
            "user": encode_ranking_id(&projection.username),
            "task": encode_ranking_id(&projection.task_name),
            "time": projection.timestamp,
        }),
    )])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn projection() -> SubmissionProjection {
        SubmissionProjection {
            id: SubmissionId(42),
            contest_id: 7002,
            hidden: false,
            official: true,
            timestamp: 1_795_857_300,
            username: "alias.user".to_owned(),
            task_name: "Sum-1".to_owned(),
            scored: true,
            score: Some(42.25),
            ranking_score_details: Some(vec![
                "Subtask 0 (30)".to_owned(),
                "Subtask 1 (70)".to_owned(),
            ]),
            token_timestamp: Some(1_795_859_100),
        }
    }

    fn expected_submission() -> BTreeMap<String, JsonValue> {
        BTreeMap::from([(
            "42".to_owned(),
            json!({
                "user": "alias_2euser",
                "task": "Sum_2d1",
                "time": 1_795_857_300_i64,
            }),
        )])
    }

    #[test]
    fn a_scored_submission_sends_the_unrounded_score_and_details() {
        let payloads = score_payloads(&projection()).expect("a scored projection");
        assert_eq!(payloads.submission, expected_submission());
        assert_eq!(
            payloads.subchanges,
            BTreeMap::from([(
                "179585730042s".to_owned(),
                json!({
                    "submission": "42",
                    "time": 1_795_857_300_i64,
                    "score": 42.25,
                    "extra": ["Subtask 0 (30)", "Subtask 1 (70)"],
                }),
            )])
        );
    }

    #[test]
    fn a_partial_result_omits_score_and_extra() {
        let mut projection = projection();
        projection.scored = false;
        projection.score = Some(9.5);
        let payloads = score_payloads(&projection).expect("a partial projection");
        assert_eq!(
            payloads.subchanges,
            BTreeMap::from([(
                "179585730042s".to_owned(),
                json!({ "submission": "42", "time": 1_795_857_300_i64 }),
            )])
        );
    }

    #[test]
    fn a_token_subchange_uses_the_token_time_not_the_submission_time() {
        let payloads = token_payloads(&projection()).expect("a tokened projection");
        assert_eq!(payloads.submission, expected_submission());
        assert_eq!(
            payloads.subchanges,
            BTreeMap::from([(
                "179585910042t".to_owned(),
                json!({
                    "submission": "42",
                    "time": 1_795_859_100_i64,
                    "token": true,
                }),
            )])
        );
    }

    #[test]
    fn a_missing_token_is_a_named_error() {
        let mut projection = projection();
        projection.token_timestamp = None;
        assert_eq!(
            token_payloads(&projection).expect_err("an absent token"),
            SubmissionPayloadError::MissingToken {
                submission_id: SubmissionId(42)
            }
        );
    }
}
