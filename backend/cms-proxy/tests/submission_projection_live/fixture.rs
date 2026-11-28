//! The live fixture: a scratch-URL guard and connection-local CMS tables.
//!
//! Every table is `TEMP`, so two runs against the same scratch server start
//! from the same rows. Only `CMS_DB_TEST_URL` is read; the database name must
//! contain `test` before a connection is attempted. Host and port stay free
//! for lane isolation.

use sqlx::postgres::{PgConnectOptions, PgConnection};
use sqlx::{AssertSqlSafe, Connection};
use std::env::VarError;
use std::str::FromStr;

/// The only environment variable this fixture consults.
pub const URL_ENV: &str = "CMS_DB_TEST_URL";

/// The message a missing, empty, malformed or production-like URL produces.
pub const PRECONDITION: &str = "CMS_DB_TEST_URL must name a scratch database with \"test\" \
    in its name; DATABASE_URL is never a fallback";

const REQUIRED_NAME_FRAGMENT: &str = "test";

const TABLES: &[&str] = &[
    "CREATE TEMP TABLE users (id integer PRIMARY KEY, first_name varchar NOT NULL, \
     last_name varchar NOT NULL, username varchar NOT NULL, \
     password varchar NOT NULL DEFAULT 'plaintext:fixture')",
    "CREATE TEMP TABLE participations (id integer PRIMARY KEY, contest_id integer NOT NULL, \
     user_id integer NOT NULL, team_id integer, hidden boolean NOT NULL)",
    "CREATE TEMP TABLE tasks (id integer PRIMARY KEY, name varchar NOT NULL, \
     title varchar NOT NULL, active_dataset_id integer)",
    "CREATE TEMP TABLE submissions (id integer PRIMARY KEY, participation_id integer NOT NULL, \
     task_id integer NOT NULL, timestamp timestamp NOT NULL, official boolean NOT NULL)",
    "CREATE TEMP TABLE submission_results (submission_id integer NOT NULL, \
     dataset_id integer NOT NULL, score double precision, score_details jsonb, \
     public_score double precision, public_score_details jsonb, \
     ranking_score_details varchar[])",
    "CREATE TEMP TABLE tokens (id integer PRIMARY KEY, submission_id integer NOT NULL UNIQUE, \
     timestamp timestamp NOT NULL)",
];

const ROWS: &[&str] = &[
    "INSERT INTO users (id, first_name, last_name, username) VALUES \
     (101, 'Real', 'User', 'alias.user'), (102, 'Hidden', 'User', 'hidden.user'), \
     (103, 'Token', 'User', 'token_user')",
    "INSERT INTO participations VALUES (501, 7002, 101, NULL, false), \
     (502, 7002, 102, NULL, true), (503, 7002, 103, NULL, false)",
    "INSERT INTO tasks VALUES (1, 'Sum', 'Sum of testcases', 801), \
     (2, 'Echo', 'Echo', 802)",
    "INSERT INTO submissions VALUES \
     (10, 501, 1, '2026-11-28 09:15:00', true), \
     (20, 501, 1, '2026-11-28 09:30:00', true), \
     (30, 501, 1, '2026-11-28 09:35:00', true), \
     (40, 503, 2, '2026-11-28 09:30:00', true), \
     (50, 502, 2, '2026-11-28 10:00:00', false)",
    "INSERT INTO submission_results VALUES \
     (10, 801, 42.25, '{\"total\": 42.25}', 40.0, '{\"public\": 40}', \
      ARRAY['Subtask 0 (30)', 'Subtask 1 (70)']::varchar[]), \
     (20, 801, 9.5, '{\"partial\": true}', NULL, NULL, NULL)",
    "INSERT INTO tokens VALUES (55, 40, '2026-11-28 09:45:00')",
];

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

fn validated_url(value: Result<String, VarError>) -> Result<(String, String), String> {
    let url = value.map_err(|_| PRECONDITION.to_string())?;
    let name = require_scratch_url(&url)?;
    Ok((url, name))
}

/// Open the guarded scratch database and seed one connection-local submission set.
pub async fn open() -> PgConnection {
    let (url, database) =
        validated_url(std::env::var(URL_ENV)).unwrap_or_else(|reason| panic!("{reason}"));
    let mut connection = PgConnection::connect(&url)
        .await
        .unwrap_or_else(|error| panic!("connecting to scratch database {database}: {error}"));
    for statement in TABLES {
        sqlx::raw_sql(AssertSqlSafe(*statement))
            .execute(&mut connection)
            .await
            .expect("creating the submission fixture tables");
    }
    for statement in ROWS {
        sqlx::query(*statement)
            .execute(&mut connection)
            .await
            .expect("seeding the submission fixture row");
    }
    connection
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scratch_name_is_accepted_and_the_host_is_ignored() {
        let url = "postgres://user:***@db.example.invalid:15433/cmsdb_test_02";
        assert_eq!(
            validated_url(Ok(url.to_owned()))
                .expect("a scratch target")
                .1,
            "cmsdb_test_02"
        );
    }

    #[test]
    fn a_production_name_is_refused_before_connecting() {
        let url = "postgres://user:***@db.example.invalid:15433/cmsdb_evaluate";
        let error = validated_url(Ok(url.to_owned())).expect_err("a refusal");
        assert!(error.contains("not scratch"), "{error}");
    }

    #[test]
    fn an_empty_url_is_refused_by_name() {
        assert_eq!(
            validated_url(Ok(String::new())).expect_err("a refusal"),
            PRECONDITION
        );
    }

    #[test]
    fn a_missing_url_has_no_database_url_fallback() {
        assert_eq!(
            validated_url(Err(VarError::NotPresent)).expect_err("a refusal"),
            PRECONDITION
        );
    }

    #[test]
    fn a_malformed_url_is_refused_by_name() {
        let error = validated_url(Ok("not a url".to_owned())).expect_err("a refusal");
        assert!(error.contains("invalid URL"), "{error}");
    }
}
