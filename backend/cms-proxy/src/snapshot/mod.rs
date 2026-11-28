//! The contest snapshot reader: the reads, the skip rules and the error names.
//!
//! Every statement is static and every value is a bound parameter. The task
//! builder keeps Python's two skip rules: a task without an active dataset and
//! a task whose score type refuses its parameters are reported in
//! `task_problems` and do not stop the other payloads from being built.

use std::collections::BTreeMap;

use cms_db::{
    dataset_by_id, encode_ranking_id, get_display_usernames, load_config_inputs, resolve_config,
    testcases_by_dataset, Codename, DatasetId, ScoreMode,
};
use cms_grading::scoretypes::ScoreType;
use serde_json::Value;
use sqlx::postgres::PgConnection;

mod payload;
mod rows;

pub use payload::{ContestSnapshot, ContestTaskSnapshot, TaskProblem, TaskProblemReason};
use rows::{
    ContestRow, ContestTaskRow, ParticipationRow, CONTEST_BY_ID, CONTEST_TASKS, PARTICIPATIONS,
};

/// Why a contest snapshot could not be built.
#[derive(Debug, thiserror::Error)]
pub enum SnapshotError {
    /// The contest table holds no row with this id.
    #[error("contest {contest_id} was not found")]
    ContestNotFound {
        /// The id the caller asked for.
        contest_id: i32,
    },
    /// A statement or a typed column was refused.
    #[error("reading the contest snapshot: {source}")]
    Database {
        /// The refused statement or column.
        #[from]
        source: sqlx::Error,
    },
    /// A dataset's score-type parameters were not a JSON document.
    #[error("reading score type parameters: {source}")]
    Json {
        /// The refused document.
        #[from]
        source: serde_json::Error,
    },
    /// A policy or alias row could not be resolved.
    #[error("resolving display usernames: {source}")]
    Username {
        /// The refused username row.
        #[from]
        source: cms_db::UsernameError,
    },
    /// A task holds a score mode the schema does not declare.
    #[error("task {task_id} holds an undeclared score mode {value:?}")]
    ScoreMode {
        /// The task whose column was unreadable.
        task_id: i32,
        /// The value the column held.
        value: String,
    },
}

/// The contest row and task payloads both snapshot readers share.
struct ContestBasis {
    contest: ContestRow,
    contest_key: String,
    tasks: BTreeMap<String, Value>,
    task_problems: Vec<TaskProblem>,
}

async fn read_contest_basis(
    connection: &mut PgConnection,
    contest_id: i32,
) -> Result<ContestBasis, SnapshotError> {
    let contest = sqlx::query_as::<_, ContestRow>(CONTEST_BY_ID)
        .bind(contest_id)
        .fetch_optional(&mut *connection)
        .await?
        .ok_or(SnapshotError::ContestNotFound { contest_id })?;
    let contest_key = encode_ranking_id(&contest.name);
    let (tasks, task_problems) = read_tasks(connection, contest_id, &contest_key).await?;
    Ok(ContestBasis {
        contest,
        contest_key,
        tasks,
        task_problems,
    })
}

/// The encoded contest key, task payloads and skipped tasks of one contest.
///
/// # Errors
///
/// Returns [`SnapshotError::ContestNotFound`] before any other read when the
/// contest is absent, and the named read, JSON or score-mode error when a task
/// row cannot be shaped. A score-type refusal is returned in
/// [`ContestTaskSnapshot::task_problems`] instead.
pub async fn read_task_snapshot(
    connection: &mut PgConnection,
    contest_id: i32,
) -> Result<ContestTaskSnapshot, SnapshotError> {
    let basis = read_contest_basis(connection, contest_id).await?;
    Ok(ContestTaskSnapshot {
        contest_key: basis.contest_key,
        tasks: basis.tasks,
        task_problems: basis.task_problems,
    })
}

/// The five initial payload maps and the skipped tasks of one contest.
///
/// # Errors
///
/// Returns [`SnapshotError::ContestNotFound`] before any other read when the
/// contest is absent, and the named read, JSON, username or score-mode error
/// when a row cannot be shaped. A score-type refusal is returned in
/// [`ContestSnapshot::task_problems`] instead.
pub async fn read_contest_snapshot(
    connection: &mut PgConnection,
    contest_id: i32,
) -> Result<ContestSnapshot, SnapshotError> {
    let basis = read_contest_basis(connection, contest_id).await?;
    let (users, teams, hidden) = read_people(connection, contest_id).await?;
    let mut contest_map = BTreeMap::new();
    contest_map.insert(
        basis.contest_key.clone(),
        payload::contest_payload(&basis.contest),
    );
    Ok(ContestSnapshot {
        contest_key: basis.contest_key,
        contest: contest_map,
        tasks: basis.tasks,
        teams,
        users,
        hidden,
        task_problems: basis.task_problems,
    })
}

async fn read_people(
    connection: &mut PgConnection,
    contest_id: i32,
) -> Result<PayloadMaps, SnapshotError> {
    let rows = sqlx::query_as::<_, ParticipationRow>(PARTICIPATIONS)
        .bind(contest_id)
        .fetch_all(&mut *connection)
        .await?;
    let visible_ids: Vec<i32> = rows
        .iter()
        .filter(|row| !row.hidden)
        .map(|row| row.user_id)
        .collect();
    let inputs = load_config_inputs(connection, contest_id, &visible_ids).await?;
    let allowed = resolve_config(&inputs, &visible_ids);
    let aliases = get_display_usernames(connection, contest_id, &visible_ids).await?;
    Ok(shape_people(&rows, contest_id, &allowed, &aliases))
}

type PayloadMaps = (
    BTreeMap<String, Value>,
    BTreeMap<String, Value>,
    BTreeMap<String, Value>,
);

fn shape_people(
    rows: &[ParticipationRow],
    contest_id: i32,
    allowed: &BTreeMap<i32, bool>,
    aliases: &BTreeMap<i32, Codename>,
) -> PayloadMaps {
    let mut users = BTreeMap::new();
    let mut teams = BTreeMap::new();
    let mut hidden = BTreeMap::new();
    for row in rows {
        let key = encode_ranking_id(&row.username);
        if row.hidden {
            hidden.insert(key, payload::hidden_payload(contest_id));
            continue;
        }
        let (first, last) = display_names(row, allowed, aliases);
        let team_key = row.team_code.as_deref().map(encode_ranking_id);
        users.insert(
            key,
            payload::user_payload(&first, &last, team_key.as_deref()),
        );
        if let (Some(team_key), Some(name)) = (team_key, row.team_name.as_deref()) {
            teams.insert(team_key, payload::team_payload(name));
        }
    }
    (users, teams, hidden)
}

fn display_names(
    row: &ParticipationRow,
    allowed: &BTreeMap<i32, bool>,
    aliases: &BTreeMap<i32, Codename>,
) -> (String, String) {
    let may_use_alias = allowed.get(&row.user_id).copied().unwrap_or(false);
    let alias = may_use_alias.then(|| aliases.get(&row.user_id)).flatten();
    match alias {
        Some(alias) => (alias.as_str().to_owned(), String::new()),
        None => (row.first_name.clone(), row.last_name.clone()),
    }
}

async fn read_tasks(
    connection: &mut PgConnection,
    contest_id: i32,
    contest_key: &str,
) -> Result<(BTreeMap<String, Value>, Vec<TaskProblem>), SnapshotError> {
    let rows = sqlx::query_as::<_, ContestTaskRow>(CONTEST_TASKS)
        .bind(contest_id)
        .fetch_all(&mut *connection)
        .await?;
    let mut tasks = BTreeMap::new();
    let mut problems = Vec::new();
    for row in rows {
        match build_task(connection, &row, contest_key).await? {
            Ok((key, value)) => {
                tasks.insert(key, value);
            }
            Err(reason) => problems.push(TaskProblem {
                task_name: row.name.clone(),
                reason,
            }),
        }
    }
    Ok((tasks, problems))
}

async fn build_task(
    connection: &mut PgConnection,
    row: &ContestTaskRow,
    contest_key: &str,
) -> Result<Result<(String, Value), TaskProblemReason>, SnapshotError> {
    let score_type = match score_type_of(connection, row).await? {
        Ok(score_type) => score_type,
        Err(reason) => return Ok(Err(reason)),
    };
    let mode = ScoreMode::parse(&row.score_mode).ok_or_else(|| SnapshotError::ScoreMode {
        task_id: row.id,
        value: row.score_mode.clone(),
    })?;
    let max_scores = score_type.max_scores();
    let fields = payload::TaskFields {
        name: &row.name,
        title: &row.title,
        contest_key,
        contest_id: row.contest_id,
        order: row.task_order,
        max_score: max_scores.score,
        headers: max_scores.headers,
        score_precision: row.score_precision,
        score_mode: mode.as_str(),
    };
    Ok(Ok((
        encode_ranking_id(&row.name),
        payload::task_payload(fields),
    )))
}

async fn score_type_of(
    connection: &mut PgConnection,
    row: &ContestTaskRow,
) -> Result<Result<ScoreType, TaskProblemReason>, SnapshotError> {
    let Some(dataset_id) = row.active_dataset else {
        return Ok(Err(TaskProblemReason::NoActiveDataset));
    };
    let Some(dataset) = dataset_by_id(connection, DatasetId(dataset_id)).await? else {
        return Ok(Err(TaskProblemReason::NoActiveDataset));
    };
    let testcases = testcases_by_dataset(connection, dataset.id).await?;
    let publicity = testcases
        .into_iter()
        .map(|case| (case.codename, case.is_public))
        .collect();
    let parameters = serde_json::from_str(&dataset.score_type_parameters)?;
    Ok(ScoreType::of(&dataset.score_type, &parameters, publicity)
        .map_err(|error| TaskProblemReason::ScoreType(error.to_string())))
}
