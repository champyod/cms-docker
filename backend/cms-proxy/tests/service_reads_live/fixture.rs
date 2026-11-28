//! Connection-local tables for the two service task reads.
//!
//! Every table is `TEMP`, so two runs against one scratch server start from
//! the same rows. The shared `support/scratch` module owns the URL guard and
//! its refusals are proved once in `scratch_guard.rs`.

#[path = "../support/scratch.rs"]
mod scratch;

use sqlx::postgres::PgConnection;
use sqlx::{AssertSqlSafe, Connection};

const TABLES: &[&str] = &[
    "CREATE TEMP TABLE tasks (id integer PRIMARY KEY, name varchar NOT NULL, \
     active_dataset_id integer)",
    "CREATE TEMP TABLE contest_tasks (contest_id integer NOT NULL, \
     task_id integer NOT NULL, num integer)",
    "CREATE TEMP TABLE users (id integer PRIMARY KEY, username varchar NOT NULL)",
    "CREATE TEMP TABLE participations (id integer PRIMARY KEY, contest_id integer NOT NULL, \
     user_id integer NOT NULL, hidden boolean NOT NULL)",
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
    "INSERT INTO tasks VALUES (11, 'Sum-1', 801), (12, 'Else', 802), \
     (13, 'NoDataset', NULL)",
    "INSERT INTO contest_tasks VALUES (7002, 11, 1), (7003, 12, 1), (7002, 13, 2)",
    "INSERT INTO users VALUES (101, 'alias.user'), (102, 'hidden.user'), \
     (103, 'token_user')",
    "INSERT INTO participations VALUES (501, 7002, 101, false), \
     (502, 7002, 102, true), (503, 7002, 103, false)",
    "INSERT INTO submissions VALUES \
     (42, 501, 11, '2026-11-28 09:15:00', true), \
     (20, 501, 11, '2026-11-28 09:30:00', true), \
     (30, 502, 11, '2026-11-28 09:35:00', false)",
    "INSERT INTO submission_results VALUES \
     (42, 801, 42.25, '{\"total\": 42.25}', 40.0, '{\"public\": 40}', \
      ARRAY['Subtask 0 (30)', 'Subtask 1 (70)']::varchar[]), \
     (20, 801, 9.5, '{\"partial\": true}', NULL, NULL, NULL)",
    "INSERT INTO tokens VALUES (55, 42, '2026-11-28 09:45:00')",
];

async fn connection() -> PgConnection {
    let (url, database) = scratch::validated_url(std::env::var(scratch::URL_ENV))
        .unwrap_or_else(|reason| panic!("{reason}"));
    PgConnection::connect(&url)
        .await
        .unwrap_or_else(|error| panic!("connecting to scratch database {database}: {error}"))
}

/// Open the guarded scratch database and seed the task-read fixture.
pub async fn open() -> PgConnection {
    let mut connection = connection().await;
    for statement in TABLES {
        sqlx::raw_sql(AssertSqlSafe(*statement))
            .execute(&mut connection)
            .await
            .expect("creating the service-read fixture tables");
    }
    for statement in ROWS {
        sqlx::query(*statement)
            .execute(&mut connection)
            .await
            .expect("seeding the service-read fixture row");
    }
    connection
}
