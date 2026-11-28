//! Static upsert and prune statements, one per production table.
//!
//! Reserved identifiers are quoted here, in the only place SQL is defined, so
//! the binding order and the assignment list cannot drift from the columns.

use super::{ProjectionError, RankingResource};

const UPSERT_CONTESTS: &str = "INSERT INTO ranking_contests \
    (key, name, \"begin\", \"end\", score_precision, contest_id) \
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (key) DO UPDATE SET \
    name = EXCLUDED.name, \"begin\" = EXCLUDED.\"begin\", \"end\" = EXCLUDED.\"end\", \
    score_precision = EXCLUDED.score_precision, contest_id = EXCLUDED.contest_id, \
    updated_at = CURRENT_TIMESTAMP";

const UPSERT_TASKS: &str = "INSERT INTO ranking_tasks \
    (key, name, short_name, contest, contest_id, max_score, score_precision, \
    extra_headers, display_order, score_mode) \
    VALUES ($1, $2, $3, $4, $5, $6, $7, CAST($8 AS jsonb), $9, $10) \
    ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, \
    short_name = EXCLUDED.short_name, contest = EXCLUDED.contest, \
    contest_id = EXCLUDED.contest_id, max_score = EXCLUDED.max_score, \
    score_precision = EXCLUDED.score_precision, extra_headers = EXCLUDED.extra_headers, \
    display_order = EXCLUDED.display_order, score_mode = EXCLUDED.score_mode, \
    updated_at = CURRENT_TIMESTAMP";

const UPSERT_TEAMS: &str = "INSERT INTO ranking_teams (key, name) VALUES ($1, $2) \
    ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, updated_at = CURRENT_TIMESTAMP";

const UPSERT_USERS: &str = "INSERT INTO ranking_users (key, f_name, l_name, team) \
    VALUES ($1, $2, $3, $4) ON CONFLICT (key) DO UPDATE SET \
    f_name = EXCLUDED.f_name, l_name = EXCLUDED.l_name, team = EXCLUDED.team, \
    updated_at = CURRENT_TIMESTAMP";

const UPSERT_SUBMISSIONS: &str = "INSERT INTO ranking_submissions (key, \"user\", task, time) \
    VALUES ($1, $2, $3, $4) ON CONFLICT (key) DO UPDATE SET \
    \"user\" = EXCLUDED.\"user\", task = EXCLUDED.task, time = EXCLUDED.time, \
    updated_at = CURRENT_TIMESTAMP";

const UPSERT_SUBCHANGES: &str = "INSERT INTO ranking_subchanges \
    (key, submission, time, score, token, extra) \
    VALUES ($1, $2, $3, $4, $5, CAST($6 AS jsonb)) ON CONFLICT (key) DO UPDATE SET \
    submission = EXCLUDED.submission, time = EXCLUDED.time, score = EXCLUDED.score, \
    token = EXCLUDED.token, extra = EXCLUDED.extra, updated_at = CURRENT_TIMESTAMP";

const UPSERT_HIDDEN: &str = "INSERT INTO ranking_hidden (key, contest_id) VALUES ($1, $2) \
    ON CONFLICT (key, contest_id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP";

const PRUNE_TASKS: &str = "DELETE FROM ranking_tasks \
    WHERE contest = ANY($1) AND key <> ALL($2)";

const PRUNE_HIDDEN: &str = "DELETE FROM ranking_hidden \
    WHERE contest_id = ANY($1) AND key <> ALL($2)";

/// The upsert for one resource, with binds in column order.
pub fn upsert_statement(resource: RankingResource) -> &'static str {
    match resource {
        RankingResource::Contests => UPSERT_CONTESTS,
        RankingResource::Tasks => UPSERT_TASKS,
        RankingResource::Teams => UPSERT_TEAMS,
        RankingResource::Users => UPSERT_USERS,
        RankingResource::Submissions => UPSERT_SUBMISSIONS,
        RankingResource::Subchanges => UPSERT_SUBCHANGES,
        RankingResource::Hidden => UPSERT_HIDDEN,
    }
}

/// The scoped delete for one snapshot resource.
pub fn prune_statement(resource: RankingResource) -> Result<&'static str, ProjectionError> {
    match resource {
        RankingResource::Tasks => Ok(PRUNE_TASKS),
        RankingResource::Hidden => Ok(PRUNE_HIDDEN),
        _ => Err(ProjectionError::Mapping(format!(
            "no snapshot scope for resource: {}",
            resource.as_str()
        ))),
    }
}
