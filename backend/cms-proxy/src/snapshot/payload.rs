//! Pure payload shaping for the contest snapshot.
//!
//! The builders here take already-resolved values: the SQL layer decides which
//! rows exist, the score type decides the maximum, and the username policy
//! decides which name is shown. The unit tests pin the resulting JSON against
//! literals written from `ProxyService.py:424-434,465-483,552-565` rather than
//! calling these builders to make their own oracle.

use std::collections::BTreeMap;

use serde_json::{json, Value};

use super::rows::ContestRow;

/// The encoded contest key, its five payload maps and the skipped tasks.
#[derive(Debug, Clone, PartialEq)]
pub struct ContestSnapshot {
    /// The encoded contest name that keys the contest payload.
    pub contest_key: String,
    /// The contest payloads by encoded contest name.
    pub contest: BTreeMap<String, Value>,
    /// The task payloads by encoded task name.
    pub tasks: BTreeMap<String, Value>,
    /// The team payloads by encoded team code.
    pub teams: BTreeMap<String, Value>,
    /// The visible user payloads by encoded real username.
    pub users: BTreeMap<String, Value>,
    /// The hidden-participation tombstones by encoded real username.
    pub hidden: BTreeMap<String, Value>,
    /// The tasks left out of the task map, in contest-task order.
    pub task_problems: Vec<TaskProblem>,
}

/// The encoded contest key and task payloads, without the participation reads.
#[derive(Debug, Clone, PartialEq)]
pub struct ContestTaskSnapshot {
    /// The encoded contest name that keys the contest payload.
    pub contest_key: String,
    /// The task payloads by encoded task name.
    pub tasks: BTreeMap<String, Value>,
    /// The tasks left out of the task map, in contest-task order.
    pub task_problems: Vec<TaskProblem>,
}

/// One task left out of the announcement.
#[derive(Debug, Clone, PartialEq)]
pub struct TaskProblem {
    /// The task's real name, not its encoded key.
    pub task_name: String,
    /// Why the task could not be announced.
    pub reason: TaskProblemReason,
}

/// Why a task could not be announced.
#[derive(Debug, Clone, PartialEq)]
pub enum TaskProblemReason {
    /// The task had no active dataset, so no score type could be read.
    NoActiveDataset,
    /// The score type refused its name or parameters; the string is its error.
    ScoreType(String),
}

pub(crate) fn contest_payload(contest: &ContestRow) -> Value {
    json!({
        "name": contest.description,
        "begin": contest.begin,
        "end": contest.end,
        "score_precision": contest.score_precision,
        "contest_id": contest.id,
    })
}

pub(crate) fn hidden_payload(contest_id: i32) -> Value {
    json!({ "contest_id": contest_id })
}

pub(crate) fn user_payload(first: &str, last: &str, team_key: Option<&str>) -> Value {
    json!({
        "f_name": first,
        "l_name": last,
        "team": team_key,
    })
}

pub(crate) fn team_payload(name: &str) -> Value {
    json!({ "name": name })
}

/// The values a task payload needs after its score type has been built.
pub(crate) struct TaskFields<'a> {
    pub(crate) name: &'a str,
    pub(crate) title: &'a str,
    pub(crate) contest_key: &'a str,
    pub(crate) contest_id: i32,
    pub(crate) order: Option<i32>,
    pub(crate) max_score: f64,
    pub(crate) headers: Vec<String>,
    pub(crate) score_precision: i32,
    pub(crate) score_mode: &'static str,
}

pub(crate) fn task_payload(fields: TaskFields<'_>) -> Value {
    json!({
        "short_name": fields.name,
        "name": fields.title,
        "contest": fields.contest_key,
        "contest_id": fields.contest_id,
        "order": fields.order,
        "max_score": fields.max_score,
        "extra_headers": fields.headers,
        "score_precision": fields.score_precision,
        "score_mode": fields.score_mode,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contest_payload_uses_description_utc_seconds_and_the_real_id() {
        let contest = ContestRow {
            id: 17,
            name: "c".to_owned(),
            description: "A long name".to_owned(),
            begin: 1_795_856_400,
            end: 1_795_869_000,
            score_precision: 2,
        };
        assert_eq!(
            contest_payload(&contest),
            json!({
                "name": "A long name",
                "begin": 1_795_856_400_i64,
                "end": 1_795_869_000_i64,
                "score_precision": 2,
                "contest_id": 17,
            })
        );
    }

    #[test]
    fn task_payload_keeps_a_null_order_and_the_score_type_headers() {
        let fields = TaskFields {
            name: "GroupMin",
            title: "Two subtasks",
            contest_key: "c_2dx",
            contest_id: 17,
            order: None,
            max_score: 100.0,
            headers: vec!["Subtask 0 (30)".to_owned(), "Subtask 1 (70)".to_owned()],
            score_precision: 0,
            score_mode: "max_subtask",
        };
        assert_eq!(
            task_payload(fields),
            json!({
                "short_name": "GroupMin",
                "name": "Two subtasks",
                "contest": "c_2dx",
                "contest_id": 17,
                "order": null,
                "max_score": 100.0,
                "extra_headers": ["Subtask 0 (30)", "Subtask 1 (70)"],
                "score_precision": 0,
                "score_mode": "max_subtask",
            })
        );
    }

    #[test]
    fn people_payloads_carry_the_alias_and_the_hidden_scope() {
        assert_eq!(
            user_payload("AliasOne", "", None),
            json!({
                "f_name": "AliasOne", "l_name": "", "team": null
            })
        );
        assert_eq!(
            user_payload("Real", "Name", Some("blue_5fteam")),
            json!({
                "f_name": "Real", "l_name": "Name", "team": "blue_5fteam"
            })
        );
        assert_eq!(team_payload("Blue Team"), json!({ "name": "Blue Team" }));
        assert_eq!(hidden_payload(17), json!({ "contest_id": 17 }));
    }
}
