//! Live parity proof for the initial contest snapshot.
//!
//! RUN: CMS_DB_TEST_URL=postgres://user:***@<test-host>:<port>/cmsdb_test \
//!        cargo test -p cms-proxy --test snapshot_live
//!
//! The expected snapshot is written from `ProxyService.py:424-434,465-483,
//! 515-566` and the score types already ported in `cms-grading`: `Sum` with two
//! testcases scores 100 with no headers; `GroupMin` with two single-testcase
//! subtasks scores 100 with headers `Subtask 0 (30)` and `Subtask 1 (70)`.
//! The fixture's tables are connection-local, so the target can run twice
//! against the same server.

#[path = "snapshot_live/fixture.rs"]
mod fixture;

use cms_proxy::{
    read_contest_snapshot, read_task_snapshot, ContestSnapshot, ContestTaskSnapshot, SnapshotError,
    TaskProblem, TaskProblemReason,
};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const CONTEST_ID: i32 = 7001;
const CONTEST_KEY: &str = "proxy_2dsnapshot_5f2026";

fn map(entries: &[(&str, Value)]) -> BTreeMap<String, Value> {
    entries
        .iter()
        .map(|(key, value)| ((*key).to_string(), value.clone()))
        .collect()
}

fn oracle() -> ContestSnapshot {
    let (teams, users, hidden) = people_oracle();
    ContestSnapshot {
        contest_key: CONTEST_KEY.to_owned(),
        contest: map(&[(
            CONTEST_KEY,
            json!({
                "name": "Proxy Snapshot Contest",
                "begin": 1_795_856_400_i64,
                "end": 1_795_869_000_i64,
                "score_precision": 2,
                "contest_id": 7001,
            }),
        )]),
        tasks: tasks_oracle(),
        teams,
        users,
        hidden,
        task_problems: problems_oracle(),
    }
}

fn tasks_oracle() -> BTreeMap<String, Value> {
    map(&[
        (
            "Sum",
            json!({
                "short_name": "Sum",
                "name": "Sum of testcases",
                "contest": CONTEST_KEY,
                "contest_id": 7001,
                "order": 1,
                "max_score": 100.0,
                "extra_headers": [],
                "score_precision": 2,
                "score_mode": "max",
            }),
        ),
        (
            "GroupMin",
            json!({
                "short_name": "GroupMin",
                "name": "Two subtasks",
                "contest": CONTEST_KEY,
                "contest_id": 7001,
                "order": null,
                "max_score": 100.0,
                "extra_headers": ["Subtask 0 (30)", "Subtask 1 (70)"],
                "score_precision": 0,
                "score_mode": "max_subtask",
            }),
        ),
    ])
}

fn people_oracle() -> (
    BTreeMap<String, Value>,
    BTreeMap<String, Value>,
    BTreeMap<String, Value>,
) {
    let teams = map(&[("blue_5fteam", json!({ "name": "Blue Team" }))]);
    let users = map(&[
        (
            "alias_5fuser",
            json!({ "f_name": "AliasOne", "l_name": "", "team": "blue_5fteam" }),
        ),
        (
            "denied_5fuser",
            json!({ "f_name": "Denied", "l_name": "Name", "team": null }),
        ),
    ]);
    let hidden = map(&[("hidden_5fuser", json!({ "contest_id": 7001 }))]);
    (teams, users, hidden)
}

fn problems_oracle() -> Vec<TaskProblem> {
    vec![
        TaskProblem {
            task_name: "NoDataset".to_owned(),
            reason: TaskProblemReason::NoActiveDataset,
        },
        TaskProblem {
            task_name: "UnknownScore".to_owned(),
            reason: TaskProblemReason::ScoreType(
                "the score type `UnknownScore` is not one this worker has".to_owned(),
            ),
        },
    ]
}

#[tokio::test]
async fn every_payload_map_and_task_problem_matches_the_oracle() {
    let mut connection = fixture::open().await;
    let snapshot = read_contest_snapshot(&mut connection, CONTEST_ID)
        .await
        .expect("the seeded contest snapshot");
    assert_eq!(snapshot, oracle());
    assert!(snapshot.users.contains_key("alias_5fuser"));
    assert!(!snapshot.users.contains_key("aliasone"));
    assert!(!snapshot.teams.contains_key("secret_5fteam"));
}

#[tokio::test]
async fn a_task_snapshot_matches_the_literal_task_oracle() {
    let mut connection = fixture::open().await;
    let snapshot = read_task_snapshot(&mut connection, CONTEST_ID)
        .await
        .expect("the seeded task snapshot");
    let expected = oracle();
    assert_eq!(
        snapshot,
        ContestTaskSnapshot {
            contest_key: expected.contest_key,
            tasks: expected.tasks,
            task_problems: expected.task_problems,
        }
    );
    assert_eq!(snapshot.contest_key, CONTEST_KEY);
}

#[tokio::test]
async fn a_missing_contest_has_no_task_snapshot() {
    let mut connection = fixture::open().await;
    let error = read_task_snapshot(&mut connection, 7999)
        .await
        .expect_err("an absent contest");
    assert!(matches!(
        error,
        SnapshotError::ContestNotFound { contest_id: 7999 }
    ));
}

#[tokio::test]
async fn a_missing_contest_is_a_named_error() {
    let mut connection = fixture::open().await;
    let error = read_contest_snapshot(&mut connection, 7999)
        .await
        .expect_err("an absent contest");
    assert!(matches!(
        error,
        SnapshotError::ContestNotFound { contest_id: 7999 }
    ));
}
