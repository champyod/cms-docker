//! Scratch schema for the live ranking-projection proof.
//!
//! The seven tables are `TEMP`, so each connection creates its own copy and a
//! run leaves the scratch database as it found it. No production migration is
//! touched: the frozen core schema has no ranking tables, and these mirror the
//! shapes in `admin-panel/prisma/schema.prisma` for the proof only.

use sqlx::postgres::{PgConnectOptions, PgConnection};
use sqlx::{AssertSqlSafe, Connection};
use std::collections::BTreeMap;
use std::str::FromStr;

/// Printed when the live precondition is missing; no other URL is consulted.
pub const PRECONDITION: &str = "CMS_DB_TEST_URL must name a scratch database with \"test\" \
    in its name; DATABASE_URL is never a fallback";

/// The name rule `tests/schema_live.rs:27` already uses to keep real databases out.
const REQUIRED_NAME_FRAGMENT: &str = "test";

const TABLES: &[&str] = &[
    "CREATE TEMP TABLE ranking_contests (
        key varchar PRIMARY KEY, name varchar NOT NULL, \"begin\" integer NOT NULL,
        \"end\" integer NOT NULL, score_precision integer NOT NULL, contest_id integer,
        updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TEMP TABLE ranking_tasks (
        key varchar PRIMARY KEY, name varchar NOT NULL, short_name varchar NOT NULL,
        contest varchar NOT NULL, contest_id integer, max_score double precision NOT NULL,
        score_precision integer NOT NULL, extra_headers jsonb NOT NULL,
        display_order integer NOT NULL, score_mode varchar NOT NULL,
        updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TEMP TABLE ranking_teams (
        key varchar PRIMARY KEY, name varchar NOT NULL,
        updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TEMP TABLE ranking_users (
        key varchar PRIMARY KEY, f_name varchar NOT NULL, l_name varchar NOT NULL,
        team varchar, updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TEMP TABLE ranking_submissions (
        key varchar PRIMARY KEY, \"user\" varchar NOT NULL, task varchar NOT NULL,
        time integer NOT NULL, updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TEMP TABLE ranking_subchanges (
        key varchar PRIMARY KEY, submission varchar NOT NULL, time integer NOT NULL,
        score double precision, token boolean, extra jsonb,
        updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP)",
    "CREATE TEMP TABLE ranking_hidden (
        key varchar NOT NULL, contest_id integer NOT NULL,
        updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (key, contest_id))",
];

/// Classify the URL before a connection, ignoring host and port entirely.
fn require_scratch_url(url: &str) -> Result<String, String> {
    if url.trim().is_empty() {
        return Err(PRECONDITION.to_string());
    }
    let options = PgConnectOptions::from_str(url)
        .map_err(|error| format!("{PRECONDITION}: invalid URL ({error})"))?;
    let name = options.get_database().unwrap_or_default();
    if !name.to_ascii_lowercase().contains(REQUIRED_NAME_FRAGMENT) {
        return Err(format!("{PRECONDITION}: database {name:?} is not scratch"));
    }
    Ok(name.to_string())
}

/// Open the scratch database or fail with the exact precondition.
pub async fn open() -> PgConnection {
    let url = std::env::var("CMS_DB_TEST_URL").unwrap_or_else(|_| panic!("{PRECONDITION}"));
    let database = require_scratch_url(&url).unwrap_or_else(|reason| panic!("{reason}"));
    let mut connection = PgConnection::connect(&url)
        .await
        .unwrap_or_else(|error| panic!("connecting to scratch database {database}: {error}"));
    for statement in TABLES {
        sqlx::raw_sql(AssertSqlSafe(*statement))
            .execute(&mut connection)
            .await
            .expect("creating the projection scratch tables");
    }
    connection
}

/// One payload map, written in the same key order the writer uses.
pub fn payloads(entries: &[(&str, &str)]) -> BTreeMap<String, sqlx::types::JsonValue> {
    entries
        .iter()
        .map(|(key, text)| ((*key).to_string(), text.parse().expect("a JSON payload")))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_canonical_test_database_is_accepted() {
        let url = "postgres://user:pass@db.example.invalid:5432/cmsdb_test";
        assert_eq!(
            require_scratch_url(url).expect("a scratch target"),
            "cmsdb_test"
        );
    }

    #[test]
    fn a_production_database_name_is_refused_without_connecting() {
        let url = "postgres://user:pass@db.example.invalid:5432/cmsdb_evaluate";
        let error = require_scratch_url(url).expect_err("a refusal");
        assert!(error.contains("not scratch"), "{error}");
    }

    #[test]
    fn an_empty_url_is_refused() {
        assert_eq!(
            require_scratch_url("").expect_err("a refusal"),
            PRECONDITION
        );
    }
}
