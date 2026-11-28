//! Live parity proof for submission score and token notifications.
//!
//! RUN: CMS_DB_TEST_URL=postgres://user:***@<test-host>:<port>/cmsdb_test \
//!        cargo test -p cms-proxy --test submission_projection_live
//!
//! The expected maps are written from `ProxyService.py:575-631`: a decimal
//! submission id, encoded real username and task name, the submission time in
//! the score key, the token time in the token key, and no score or extra on an
//! unscored result. The fixture's tables are connection-local, so the target
//! can run twice against one server.

#[path = "submission_projection_live/fixture.rs"]
mod fixture;

use cms_db::SubmissionId;
use cms_proxy::{
    read_contest_submission_projections, read_submission_projection, score_payloads,
    token_payloads, SubmissionPayloadError, SubmissionPayloads, SubmissionProjection,
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const CONTEST_ID: i32 = 7002;
const SCORE_TIME: i64 = 1_795_857_300;
const TOKEN_TIME: i64 = 1_795_859_100;

fn map(entries: &[(&str, Value)]) -> BTreeMap<String, Value> {
    entries
        .iter()
        .map(|(key, value)| ((*key).to_string(), value.clone()))
        .collect()
}

async fn projection(submission_id: i32) -> SubmissionProjection {
    let mut connection = fixture::open().await;
    read_submission_projection(&mut connection, SubmissionId(submission_id))
        .await
        .expect("a readable submission projection")
        .expect("a seeded submission")
}

fn score_details() -> Vec<String> {
    vec!["Subtask 0 (30)".to_owned(), "Subtask 1 (70)".to_owned()]
}

#[tokio::test]
async fn every_projection_field_matches_the_joined_rows() {
    assert_eq!(
        projection(10).await,
        SubmissionProjection {
            id: SubmissionId(10),
            contest_id: CONTEST_ID,
            hidden: false,
            official: true,
            timestamp: SCORE_TIME,
            username: "alias.user".to_owned(),
            task_name: "Sum".to_owned(),
            scored: true,
            score: Some(42.25),
            ranking_score_details: Some(score_details()),
            token_timestamp: None,
        }
    );
}

#[tokio::test]
async fn a_fully_scored_submission_matches_the_python_oracle() {
    let payloads = score_payloads(&projection(10).await).expect("a scored projection");
    assert_eq!(
        payloads,
        SubmissionPayloads {
            submission: map(&[(
                "10",
                json!({ "user": "alias_2euser", "task": "Sum", "time": SCORE_TIME }),
            )]),
            subchanges: map(&[(
                "179585730010s",
                json!({
                    "submission": "10",
                    "time": SCORE_TIME,
                    "score": 42.25,
                    "extra": ["Subtask 0 (30)", "Subtask 1 (70)"],
                }),
            )]),
        }
    );
}

#[tokio::test]
async fn a_partial_result_omits_score_and_extra() {
    let row = projection(20).await;
    assert!(!row.scored);
    let payloads = score_payloads(&row).expect("a partial projection");
    assert_eq!(
        payloads,
        SubmissionPayloads {
            submission: map(&[(
                "20",
                json!({ "user": "alias_2euser", "task": "Sum", "time": 1_795_858_200_i64 }),
            )]),
            subchanges: map(&[(
                "179585820020s",
                json!({ "submission": "20", "time": 1_795_858_200_i64 }),
            )]),
        }
    );
    let change = &payloads.subchanges["179585820020s"];
    assert!(!change.as_object().expect("an object").contains_key("score"));
    assert!(!change.as_object().expect("an object").contains_key("extra"));
}

#[tokio::test]
async fn a_no_result_submission_omits_score_and_extra() {
    let row = projection(30).await;
    assert!(!row.scored);
    assert_eq!(row.score, None);
    assert_eq!(row.ranking_score_details, None);
    let payloads = score_payloads(&row).expect("a resultless projection");
    assert_eq!(
        payloads,
        SubmissionPayloads {
            submission: map(&[(
                "30",
                json!({ "user": "alias_2euser", "task": "Sum", "time": 1_795_858_500_i64 }),
            )]),
            subchanges: map(&[(
                "179585850030s",
                json!({ "submission": "30", "time": 1_795_858_500_i64 }),
            )]),
        }
    );
}

#[tokio::test]
async fn a_token_subchange_uses_the_token_time_and_encoded_keys() {
    let row = projection(40).await;
    let payloads = token_payloads(&row).expect("a tokened projection");
    assert_eq!(
        payloads,
        SubmissionPayloads {
            submission: map(&[(
                "40",
                json!({
                    "user": "token_5fuser",
                    "task": "Echo",
                    "time": 1_795_858_200_i64,
                }),
            )]),
            subchanges: map(&[(
                "179585910040t",
                json!({
                    "submission": "40",
                    "time": TOKEN_TIME,
                    "token": true,
                }),
            )]),
        }
    );
}

#[tokio::test]
async fn a_hidden_nonofficial_submission_keeps_its_read_model_flags() {
    let row = projection(50).await;
    assert_eq!(row.contest_id, CONTEST_ID);
    assert!(row.hidden);
    assert!(!row.official);
    let payloads = score_payloads(&row).expect("an unscored hidden projection");
    assert_eq!(
        payloads.submission,
        map(&[(
            "50",
            json!({
                "user": "hidden_2euser",
                "task": "Echo",
                "time": 1_795_860_000_i64,
            }),
        )])
    );
    assert_eq!(
        payloads.subchanges,
        map(&[(
            "179586000050s",
            json!({ "submission": "50", "time": 1_795_860_000_i64 }),
        )])
    );
}

#[tokio::test]
async fn a_missing_submission_is_none() {
    let mut connection = fixture::open().await;
    assert_eq!(
        read_submission_projection(&mut connection, SubmissionId(9999))
            .await
            .expect("a readable projection"),
        None
    );
}

#[tokio::test]
async fn contest_rows_are_filtered_by_participation_and_ordered_by_id() {
    let mut connection = fixture::open().await;
    let rows = read_contest_submission_projections(&mut connection, CONTEST_ID)
        .await
        .expect("readable contest submissions");
    let ids: Vec<i32> = rows.iter().map(|row| row.id.0).collect();
    assert_eq!(ids, vec![10, 20, 30, 40, 50]);
    assert_eq!(
        rows[0],
        SubmissionProjection {
            id: SubmissionId(10),
            contest_id: CONTEST_ID,
            hidden: false,
            official: true,
            timestamp: SCORE_TIME,
            username: "alias.user".to_owned(),
            task_name: "Sum".to_owned(),
            scored: true,
            score: Some(42.25),
            ranking_score_details: Some(score_details()),
            token_timestamp: None,
        }
    );
    assert_eq!(rows[4].username, "hidden.user");
    assert!(rows[4].hidden);
    assert!(!rows[4].official);
    let other = read_contest_submission_projections(&mut connection, 7003)
        .await
        .expect("readable other-contest submissions");
    assert_eq!(other.len(), 1);
    assert_eq!(other[0].id, SubmissionId(60));
    assert_eq!(other[0].username, "other.user");
}

#[tokio::test]
async fn a_missing_contest_has_no_submission_projections() {
    let mut connection = fixture::open().await;
    let rows = read_contest_submission_projections(&mut connection, 7999)
        .await
        .expect("a readable contest");
    assert!(rows.is_empty());
}

#[tokio::test]
async fn a_missing_token_is_a_named_error() {
    assert_eq!(
        token_payloads(&projection(30).await).expect_err("an absent token"),
        SubmissionPayloadError::MissingToken {
            submission_id: SubmissionId(30)
        }
    );
}
