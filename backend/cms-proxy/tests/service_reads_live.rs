//! Live proof for the service's two task reads.
//!
//! RUN: `CMS_DB_TEST_URL=<scratch> cargo test -p cms-proxy --test service_reads_live`
//!
//! The expected membership flags and projection fields are written from
//! `ProxyService.py:733-780` and the same result rule as S6e3. Tables are
//! connection-local, so the target can run twice against one server.

#[path = "service_reads_live/fixture.rs"]
mod fixture;

use cms_db::SubmissionId;
use cms_proxy::{
    read_task_contest_projection, read_task_submission_projections, SubmissionProjection,
    TaskContestProjection,
};

const CONTEST_ID: i32 = 7002;
const OTHER_CONTEST_ID: i32 = 7003;

async fn membership(task_id: i32, contest_id: i32) -> Option<TaskContestProjection> {
    let mut connection = fixture::open().await;
    read_task_contest_projection(&mut connection, task_id, contest_id)
        .await
        .expect("a readable task membership")
}

async fn task_rows() -> Vec<SubmissionProjection> {
    let mut connection = fixture::open().await;
    read_task_submission_projections(&mut connection, 11)
        .await
        .expect("readable task submissions")
}

#[tokio::test]
async fn task_in_contest_with_active_dataset_is_projected() {
    assert_eq!(
        membership(11, CONTEST_ID).await,
        Some(TaskContestProjection {
            in_contest: true,
            active_dataset_id: Some(801),
        })
    );
}

#[tokio::test]
async fn task_outside_contest_is_projected_without_membership() {
    assert_eq!(
        membership(12, CONTEST_ID).await,
        Some(TaskContestProjection {
            in_contest: false,
            active_dataset_id: Some(802),
        })
    );
}

#[tokio::test]
async fn task_in_contest_without_active_dataset_keeps_the_flag() {
    assert_eq!(
        membership(13, CONTEST_ID).await,
        Some(TaskContestProjection {
            in_contest: true,
            active_dataset_id: None,
        })
    );
}

#[tokio::test]
async fn missing_task_is_none() {
    assert_eq!(membership(999, CONTEST_ID).await, None);
    assert!(!membership(11, OTHER_CONTEST_ID).await.unwrap().in_contest);
}

#[tokio::test]
async fn task_submissions_are_ordered_by_submission_id() {
    let ids: Vec<i32> = task_rows().await.iter().map(|row| row.id.0).collect();
    assert_eq!(ids, vec![20, 30, 42]);
}

#[tokio::test]
async fn scored_and_tokened_fields_match_python() {
    let rows = task_rows().await;
    let scored = rows
        .iter()
        .find(|row| row.id == SubmissionId(42))
        .expect("the scored submission");
    assert_eq!(
        *scored,
        SubmissionProjection {
            id: SubmissionId(42),
            contest_id: CONTEST_ID,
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
    );
}

#[tokio::test]
async fn partial_and_hidden_fields_match_python() {
    let rows = task_rows().await;
    let partial = &rows[0];
    assert_eq!(partial.score, Some(9.5));
    assert!(!partial.scored);
    assert_eq!(partial.timestamp, 1_795_858_200);
    assert_eq!(partial.token_timestamp, None);
    let hidden = &rows[1];
    assert_eq!(
        *hidden,
        SubmissionProjection {
            id: SubmissionId(30),
            contest_id: CONTEST_ID,
            hidden: true,
            official: false,
            timestamp: 1_795_858_500,
            username: "hidden.user".to_owned(),
            task_name: "Sum-1".to_owned(),
            scored: false,
            score: None,
            ranking_score_details: None,
            token_timestamp: None,
        }
    );
}
