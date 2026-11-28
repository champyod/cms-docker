//! Literal Python oracles and scripted rows for the orchestration tests.

use std::collections::BTreeMap;

use cms_db::{RankingResource, SubmissionId};
use cms_proxy::{ContestSnapshot, SubmissionProjection};
use serde_json::{json, Value};

pub const CONTEST_ID: i32 = 7002;
pub const OTHER_CONTEST_ID: i32 = 7003;
pub const TASK_ID: i32 = 11;
pub const SUBMISSION_ID: i32 = 42;
pub const SCORE_TIME: i64 = 1_795_857_300;
pub const TOKEN_TIME: i64 = 1_795_859_100;

/// Literal entries as a payload map.
pub fn map(entries: &[(&str, Value)]) -> BTreeMap<String, Value> {
    entries
        .iter()
        .map(|(key, value)| ((*key).to_owned(), value.clone()))
        .collect()
}

/// The five maps Python's `initialize` announces for one contest.
pub fn snapshot(contest_id: i32, contest_key: &str) -> ContestSnapshot {
    let contest = map(&[(
        contest_key,
        json!({
            "name": "Contest One", "begin": 1_795_850_000_i64, "end": 1_795_860_000_i64,
            "score_precision": 3, "contest_id": contest_id,
        }),
    )]);
    let tasks = map(&[(
        "sum_2d1",
        json!({
            "short_name": "Sum-1", "name": "Sum of testcases", "contest": contest_key,
            "contest_id": contest_id, "order": 1, "max_score": 100.0,
            "extra_headers": ["Subtask 0 (30)", "Subtask 1 (70)"],
            "score_precision": 3, "score_mode": "max",
        }),
    )]);
    ContestSnapshot {
        contest_key: contest_key.to_owned(),
        contest,
        tasks,
        teams: map(&[("team_5fone", json!({ "name": "Team One" }))]),
        users: map(&[(
            "alias_2euser",
            json!({ "f_name": "Alias", "l_name": "User", "team": "team_5fone" }),
        )]),
        hidden: map(&[("hidden_2euser", json!({ "contest_id": contest_id }))]),
        task_problems: Vec::new(),
    }
}

fn contest_and_people_batches(
    contest_id: i32,
    contest_key: &str,
) -> Vec<(RankingResource, BTreeMap<String, Value>)> {
    vec![
        (
            RankingResource::Contests,
            map(&[(
                contest_key,
                json!({
                    "name": "Contest One", "begin": 1_795_850_000_i64, "end": 1_795_860_000_i64,
                    "score_precision": 3, "contest_id": contest_id,
                }),
            )]),
        ),
        (
            RankingResource::Teams,
            map(&[("team_5fone", json!({ "name": "Team One" }))]),
        ),
        (
            RankingResource::Users,
            map(&[(
                "alias_2euser",
                json!({ "f_name": "Alias", "l_name": "User", "team": "team_5fone" }),
            )]),
        ),
        (
            RankingResource::Hidden,
            map(&[("hidden_2euser", json!({ "contest_id": contest_id }))]),
        ),
    ]
}

/// The five expected batches, written from `ProxyService.py:424-565`.
pub fn expected_snapshot(
    contest_id: i32,
    contest_key: &str,
) -> Vec<(RankingResource, BTreeMap<String, Value>)> {
    let mut batches = contest_and_people_batches(contest_id, contest_key);
    batches.push((
        RankingResource::Tasks,
        map(&[(
            "sum_2d1",
            json!({
                "short_name": "Sum-1", "name": "Sum of testcases", "contest": contest_key,
                "contest_id": contest_id, "order": 1, "max_score": 100.0,
                "extra_headers": ["Subtask 0 (30)", "Subtask 1 (70)"],
                "score_precision": 3, "score_mode": "max",
            }),
        )]),
    ));
    batches
}

/// One visible, official, scored row with a token, shaped from Python's read model.
pub fn scored(id: i32, contest_id: i32) -> SubmissionProjection {
    SubmissionProjection {
        id: SubmissionId(id),
        contest_id,
        hidden: false,
        official: true,
        timestamp: SCORE_TIME + i64::from(id - SUBMISSION_ID) * 60,
        username: "alias.user".to_owned(),
        task_name: "Sum-1".to_owned(),
        scored: true,
        score: Some(if id == SUBMISSION_ID { 42.25 } else { 7.5 }),
        ranking_score_details: Some(vec![
            "Subtask 0 (30)".to_owned(),
            "Subtask 1 (70)".to_owned(),
        ]),
        token_timestamp: Some(TOKEN_TIME),
    }
}

/// A scored row with a partial result: no score or extra may be sent.
pub fn partial(mut projection: SubmissionProjection) -> SubmissionProjection {
    projection.scored = false;
    projection.ranking_score_details = None;
    projection
}

/// A row whose participation is hidden.
pub fn hidden(mut projection: SubmissionProjection) -> SubmissionProjection {
    projection.hidden = true;
    projection
}

/// A row that does not count toward the ranking.
pub fn unofficial(mut projection: SubmissionProjection) -> SubmissionProjection {
    projection.official = false;
    projection
}

/// A row with no played token.
pub fn without_token(mut projection: SubmissionProjection) -> SubmissionProjection {
    projection.token_timestamp = None;
    projection
}

/// The score maps of submission 42, written from `ProxyService.py:575-602`.
pub fn expected_score_42() -> (BTreeMap<String, Value>, BTreeMap<String, Value>) {
    (
        map(&[(
            "42",
            json!({ "user": "alias_2euser", "task": "Sum_2d1", "time": SCORE_TIME }),
        )]),
        map(&[(
            "179585730042s",
            json!({
                "submission": "42", "time": SCORE_TIME, "score": 42.25,
                "extra": ["Subtask 0 (30)", "Subtask 1 (70)"],
            }),
        )]),
    )
}

/// The score maps of submission 43, written from `ProxyService.py:575-602`.
pub fn expected_score_43() -> (BTreeMap<String, Value>, BTreeMap<String, Value>) {
    (
        map(&[(
            "43",
            json!({ "user": "alias_2euser", "task": "Sum_2d1", "time": 1_795_857_360_i64 }),
        )]),
        map(&[(
            "179585736043s",
            json!({
                "submission": "43", "time": 1_795_857_360_i64, "score": 7.5,
                "extra": ["Subtask 0 (30)", "Subtask 1 (70)"],
            }),
        )]),
    )
}

/// The empty-score maps of an unscored submission, from `ProxyService.py:586-594`.
pub fn expected_partial_42() -> (BTreeMap<String, Value>, BTreeMap<String, Value>) {
    (
        map(&[(
            "42",
            json!({ "user": "alias_2euser", "task": "Sum_2d1", "time": SCORE_TIME }),
        )]),
        map(&[(
            "179585730042s",
            json!({ "submission": "42", "time": SCORE_TIME }),
        )]),
    )
}

/// The token maps of submission 42, written from `ProxyService.py:604-631`.
pub fn expected_token_42() -> (BTreeMap<String, Value>, BTreeMap<String, Value>) {
    (
        map(&[(
            "42",
            json!({ "user": "alias_2euser", "task": "Sum_2d1", "time": SCORE_TIME }),
        )]),
        map(&[(
            "179585910042t",
            json!({ "submission": "42", "time": TOKEN_TIME, "token": true }),
        )]),
    )
}
