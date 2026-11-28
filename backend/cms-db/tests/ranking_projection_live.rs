//! Live proof of the ranking-projection writer, against a real PostgreSQL.
//!
//! RUN: CMS_DB_TEST_URL=postgres://user:***@<test-host>:<port>/cmsdb_test \
//!        cargo test -p cms-db --test ranking_projection_live
//!
//! The host and port are whatever the isolated lane's scratch server uses; the
//! database name must contain `test` (`tests/schema_live.rs:27`). The schema is
//! created as TEMP tables in that database. A missing or production-like URL is
//! a failed precondition before any connection, never a skipped green test.

#[path = "support/ranking_projection.rs"]
mod support;

use cms_db::{
    write_projection, ProjectionBatch, ProjectionError, ProjectionScopes, RankingResource, Scope,
};
use sqlx::postgres::PgConnection;
use sqlx::types::JsonValue;
use std::collections::BTreeMap;

fn batch(resource: RankingResource, entries: &[(&str, &str)]) -> ProjectionBatch {
    ProjectionBatch {
        resource,
        payloads: payloads(entries),
    }
}

fn payloads(entries: &[(&str, &str)]) -> BTreeMap<String, JsonValue> {
    support::payloads(entries)
}

fn task(contest: &str, contest_id: i32, order: i32) -> String {
    format!(
        r#"{{"name":"Task","short_name":"T0","contest":"{contest}",
        "contest_id":{contest_id},"max_score":100.0,"score_precision":2,
        "extra_headers":["A","B"],"order":{order},"score_mode":"max"}}"#
    )
}

fn all_batches() -> Vec<ProjectionBatch> {
    let task_payload = task("c0", 7, 3);
    vec![
        batch(
            RankingResource::Contests,
            &[(
                "c0",
                r#"{"name":"the contest","begin":0,"end":1,
                    "score_precision":2,"contest_id":7}"#,
            )],
        ),
        batch(RankingResource::Tasks, &[("t0", &task_payload)]),
        batch(RankingResource::Teams, &[("team0", r#"{"name":"Italy"}"#)]),
        batch(
            RankingResource::Users,
            &[("u0", r#"{"f_name":"Ada","l_name":"Lovelace"}"#)],
        ),
        batch(
            RankingResource::Submissions,
            &[("s0", r#"{"user":"u0","task":"t0","time":100}"#)],
        ),
        batch(
            RankingResource::Subchanges,
            &[("sc0", r#"{"submission":"s0","time":101}"#)],
        ),
        batch(RankingResource::Hidden, &[("u0", r#"{"contest_id":7}"#)]),
    ]
}

async fn count(connection: &mut PgConnection, resource: RankingResource) -> i64 {
    let statement = match resource {
        RankingResource::Contests => "SELECT count(*) FROM ranking_contests",
        RankingResource::Tasks => "SELECT count(*) FROM ranking_tasks",
        RankingResource::Teams => "SELECT count(*) FROM ranking_teams",
        RankingResource::Users => "SELECT count(*) FROM ranking_users",
        RankingResource::Submissions => "SELECT count(*) FROM ranking_submissions",
        RankingResource::Subchanges => "SELECT count(*) FROM ranking_subchanges",
        RankingResource::Hidden => "SELECT count(*) FROM ranking_hidden",
    };
    sqlx::query_scalar(statement)
        .fetch_one(connection)
        .await
        .expect("counting the projected rows")
}

#[tokio::test]
async fn all_seven_upserts_execute_against_the_production_shaped_tables() {
    let mut connection = support::open().await;
    write_projection(&mut connection, &all_batches(), &ProjectionScopes::new())
        .await
        .expect("all seven batches write");
    for resource in RankingResource::ALL {
        assert_eq!(count(&mut connection, resource).await, 1, "{resource:?}");
    }
}

#[tokio::test]
async fn json_round_trips_and_absent_optionals_stay_sql_null() {
    let mut connection = support::open().await;
    write_projection(&mut connection, &all_batches(), &ProjectionScopes::new())
        .await
        .expect("the push");
    let headers: JsonValue =
        sqlx::query_scalar("SELECT extra_headers FROM ranking_tasks WHERE key = 't0'")
            .fetch_one(&mut connection)
            .await
            .expect("the jsonb column");
    assert_eq!(headers.to_string(), r#"["A","B"]"#);
    let extra: Option<JsonValue> =
        sqlx::query_scalar("SELECT extra FROM ranking_subchanges WHERE key = 'sc0'")
            .fetch_one(&mut connection)
            .await
            .expect("the optional jsonb column");
    assert_eq!(extra, None);
    let score: Option<f64> =
        sqlx::query_scalar("SELECT score FROM ranking_subchanges WHERE key = 'sc0'")
            .fetch_one(&mut connection)
            .await
            .expect("the optional score");
    assert_eq!(score, None);
    let team: Option<String> =
        sqlx::query_scalar("SELECT team FROM ranking_users WHERE key = 'u0'")
            .fetch_one(&mut connection)
            .await
            .expect("the optional team");
    assert_eq!(team, None);
}

#[tokio::test]
async fn a_conflict_updates_the_row_and_refreshes_updated_at() {
    let mut connection = support::open().await;
    let seed = batch(RankingResource::Hidden, &[("u0", r#"{"contest_id":7}"#)]);
    write_projection(&mut connection, &[seed], &ProjectionScopes::new())
        .await
        .expect("the first push");
    sqlx::query(
        "UPDATE ranking_hidden SET updated_at = TIMESTAMP '2000-01-01 00:00:00' \
         WHERE key = 'u0' AND contest_id = 7",
    )
    .execute(&mut connection)
    .await
    .expect("backdating the row");
    let before: String = sqlx::query_scalar(
        "SELECT updated_at::text FROM ranking_hidden WHERE key = 'u0' AND contest_id = 7",
    )
    .fetch_one(&mut connection)
    .await
    .expect("the old timestamp");
    let repeat = batch(RankingResource::Hidden, &[("u0", r#"{"contest_id":7}"#)]);
    write_projection(&mut connection, &[repeat], &ProjectionScopes::new())
        .await
        .expect("the second push");
    let after: String = sqlx::query_scalar(
        "SELECT updated_at::text FROM ranking_hidden WHERE key = 'u0' AND contest_id = 7",
    )
    .fetch_one(&mut connection)
    .await
    .expect("the refreshed timestamp");
    assert!(after > before, "{before} -> {after}");
    assert_eq!(count(&mut connection, RankingResource::Hidden).await, 1);
}

#[tokio::test]
async fn a_task_prune_removes_only_the_named_contests_dropped_keys() {
    let mut connection = support::open().await;
    let first = vec![
        batch(
            RankingResource::Tasks,
            &[("t0", &task("c0", 7, 0)), ("dropped", &task("c0", 7, 1))],
        ),
        batch(RankingResource::Tasks, &[("t1", &task("c1", 8, 0))]),
    ];
    write_projection(&mut connection, &first, &ProjectionScopes::new())
        .await
        .expect("the initial push");
    let kept = task("c0", 7, 0);
    let next = [batch(RankingResource::Tasks, &[("t0", &kept)])];
    write_projection(&mut connection, &next, &ProjectionScopes::new())
        .await
        .expect("the scoped push");
    let keys: Vec<String> = sqlx::query_scalar("SELECT key FROM ranking_tasks ORDER BY key")
        .fetch_all(&mut connection)
        .await
        .expect("the surviving task keys");
    assert_eq!(keys, vec!["t0", "t1"], "another contest survives the prune");
}

#[tokio::test]
async fn an_empty_scoped_push_prunes_the_named_owner() {
    let mut connection = support::open().await;
    let seed = batch(
        RankingResource::Hidden,
        &[("u0", r#"{"contest_id":7}"#), ("u1", r#"{"contest_id":8}"#)],
    );
    write_projection(&mut connection, &[seed], &ProjectionScopes::new())
        .await
        .expect("the seed push");
    let mut scopes = ProjectionScopes::new();
    scopes.set(RankingResource::Hidden, vec![Scope::Id(7)]);
    let empty = batch(RankingResource::Hidden, &[]);
    write_projection(&mut connection, &[empty], &scopes)
        .await
        .expect("the empty push");
    let keys: Vec<String> = sqlx::query_scalar("SELECT key FROM ranking_hidden ORDER BY key")
        .fetch_all(&mut connection)
        .await
        .expect("the surviving tombstones");
    assert_eq!(keys, vec!["u1"], "only the named contest was pruned");
}

#[tokio::test]
async fn an_invalid_later_batch_rolls_back_the_earlier_batches() {
    let mut connection = support::open().await;
    let batches = vec![
        batch(
            RankingResource::Contests,
            &[(
                "c0",
                r#"{"name":"the contest","begin":0,"end":1,
                    "score_precision":2,"contest_id":7}"#,
            )],
        ),
        batch(RankingResource::Users, &[("u0", r#"{"f_name":"Ada"}"#)]),
    ];
    let error = write_projection(&mut connection, &batches, &ProjectionScopes::new())
        .await
        .expect_err("a refused push");
    assert!(matches!(error, ProjectionError::Mapping(_)), "{error}");
    assert!(error.to_string().contains("l_name"), "{error}");
    assert_eq!(count(&mut connection, RankingResource::Contests).await, 0);
}
