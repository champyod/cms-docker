//! Static statements and typed rows for the five snapshot reads.
//!
//! No statement interpolates a name from caller data: the contest id is bound
//! as `$1`, and every column is named in the literal. Timestamps are converted
//! to UTC Unix seconds in SQL so the payload needs no local timezone.

use sqlx::FromRow;

/// The contest columns the initial payload uses.
#[derive(Debug, FromRow)]
pub(crate) struct ContestRow {
    pub(crate) id: i32,
    pub(crate) name: String,
    pub(crate) description: String,
    pub(crate) begin: i64,
    pub(crate) end: i64,
    pub(crate) score_precision: i32,
}

/// One contest by id, with its window read as UTC Unix seconds.
pub(crate) const CONTEST_BY_ID: &str = "\
    SELECT id, name, description, \
           extract(epoch from (start at time zone 'UTC'))::bigint AS begin, \
           extract(epoch from (stop at time zone 'UTC'))::bigint AS end, \
           score_precision \
    FROM contests WHERE id = $1";

/// One contest-task membership and the task columns its payload uses.
#[derive(Debug, FromRow)]
pub(crate) struct ContestTaskRow {
    pub(crate) id: i32,
    pub(crate) contest_id: i32,
    pub(crate) name: String,
    pub(crate) title: String,
    pub(crate) score_precision: i32,
    pub(crate) score_mode: String,
    pub(crate) task_order: Option<i32>,
    pub(crate) active_dataset: Option<i32>,
}

/// The memberships of one contest, in a stable order for `task_problems`.
pub(crate) const CONTEST_TASKS: &str = "\
    SELECT t.id, ct.contest_id, t.name, t.title, t.score_precision, \
           t.score_mode::text AS score_mode, ct.num AS task_order, \
           t.active_dataset_id AS active_dataset \
    FROM contest_tasks AS ct JOIN tasks AS t ON t.id = ct.task_id \
    WHERE ct.contest_id = $1 ORDER BY ct.num NULLS LAST, t.id";

/// One participation with the identity and team columns its payload uses.
#[derive(Debug, FromRow)]
pub(crate) struct ParticipationRow {
    pub(crate) user_id: i32,
    pub(crate) hidden: bool,
    pub(crate) username: String,
    pub(crate) first_name: String,
    pub(crate) last_name: String,
    pub(crate) team_code: Option<String>,
    pub(crate) team_name: Option<String>,
}

/// Every participation of one contest, with its user and optional team.
pub(crate) const PARTICIPATIONS: &str = "\
    SELECT p.user_id, p.hidden, u.username, u.first_name, u.last_name, \
           t.code AS team_code, t.name AS team_name \
    FROM participations AS p \
    JOIN users AS u ON u.id = p.user_id \
    LEFT JOIN teams AS t ON t.id = p.team_id \
    WHERE p.contest_id = $1 ORDER BY p.id";
