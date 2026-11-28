//! The submission live fixture: connection-local CMS tables.
//!
//! Every table is `TEMP`, so two runs against the same scratch server start
//! from the same rows. The shared `support/scratch` module owns the URL guard
//! and is tested once in `scratch_guard.rs`.

#[path = "../support/scratch.rs"]
mod scratch;

use sqlx::postgres::PgConnection;
use sqlx::{AssertSqlSafe, Connection};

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
     (103, 'Token', 'User', 'token_user'), \
     (104, 'Other', 'Contest', 'other.user')",
    "INSERT INTO participations VALUES (501, 7002, 101, NULL, false), \
     (502, 7002, 102, NULL, true), (503, 7002, 103, NULL, false), \
     (504, 7003, 104, NULL, false)",
    "INSERT INTO tasks VALUES (1, 'Sum', 'Sum of testcases', 801), \
     (2, 'Echo', 'Echo', 802)",
    "INSERT INTO submissions VALUES \
     (10, 501, 1, '2026-11-28 09:15:00', true), \
     (20, 501, 1, '2026-11-28 09:30:00', true), \
     (30, 501, 1, '2026-11-28 09:35:00', true), \
     (40, 503, 2, '2026-11-28 09:30:00', true), \
     (50, 502, 2, '2026-11-28 10:00:00', false), \
     (60, 504, 1, '2026-11-28 11:00:00', true)",
    "INSERT INTO submission_results VALUES \
     (10, 801, 42.25, '{\"total\": 42.25}', 40.0, '{\"public\": 40}', \
      ARRAY['Subtask 0 (30)', 'Subtask 1 (70)']::varchar[]), \
     (20, 801, 9.5, '{\"partial\": true}', NULL, NULL, NULL)",
    "INSERT INTO tokens VALUES (55, 40, '2026-11-28 09:45:00')",
];

async fn connection() -> PgConnection {
    let (url, database) = scratch::validated_url(std::env::var(scratch::URL_ENV))
        .unwrap_or_else(|reason| panic!("{reason}"));
    PgConnection::connect(&url)
        .await
        .unwrap_or_else(|error| panic!("connecting to scratch database {database}: {error}"))
}

/// Open the guarded scratch database and seed one connection-local submission set.
pub async fn open() -> PgConnection {
    let mut connection = connection().await;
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
