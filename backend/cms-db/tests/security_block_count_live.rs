//! Limit, named-error and count rules against the panel's real migrations.
//!
//! RUN: CMS_DB_TEST_URL=postgres://…/cms_test cargo test -p cms-db
//! Every database is unique and dropped when its test ends.

use cms_db::{
    count_active_by_kind, list_blocks, record_block, ActiveBlockCounts, BlockKind, BlockQuery,
};
#[path = "support/security_block.rs"]
mod support;

use support::{cleanup_error_is_named, event, stamp, LedgerDb};

#[test]
fn fixed_stamps_are_millisecond_aligned() {
    assert_eq!(
        stamp("2026-10-09T19:00:00").to_string(),
        "2026-10-09 19:00:00"
    );
}

#[test]
fn cleanup_failure_names_only_the_database() {
    let message = cleanup_error_is_named();
    assert!(message.contains("cms_test_cleanup_probe"));
    assert!(!message.contains("not-a-url"));
}

#[tokio::test]
async fn default_zero_and_explicit_limits_are_honoured() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    seed_limit_rows(&mut connection).await;
    assert_eq!(
        list_blocks(&mut connection, BlockQuery::default())
            .await
            .expect("the default limit")
            .len(),
        200
    );
    assert_eq!(
        list_blocks(
            &mut connection,
            BlockQuery {
                limit: Some(0),
                ..BlockQuery::default()
            }
        )
        .await
        .expect("a zero limit")
        .len(),
        0
    );
    assert_eq!(
        list_blocks(
            &mut connection,
            BlockQuery {
                limit: Some(3),
                ..BlockQuery::default()
            }
        )
        .await
        .expect("an explicit limit")
        .len(),
        3
    );
}

async fn seed_limit_rows(connection: &mut sqlx::postgres::PgConnection) {
    sqlx::query(
        "INSERT INTO security_blocks (kind, source, ip, subject, started_at) \
         SELECT 'waf', 'app', '10.5.0.1', NULL, TIMESTAMP '2026-10-09 18:00:00' \
         + (n || ' seconds')::interval FROM generate_series(1, 205) AS n",
    )
    .execute(connection)
    .await
    .expect("seeding limit rows");
}

#[tokio::test]
async fn unknown_kind_and_source_are_named_on_list() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    seed_limit_rows(&mut connection).await;
    sqlx::query(
        "INSERT INTO security_blocks (kind, source, started_at) \
         VALUES ('waf', 'worker', '2026-10-10 00:00:00'), \
                ('mystery', 'app', '2026-10-10 00:01:00')",
    )
    .execute(&mut connection)
    .await
    .expect("seeding unknown rows");
    assert_eq!(
        list_blocks(&mut connection, BlockQuery::default())
            .await
            .unwrap_err()
            .to_string(),
        "Unknown security block kind: mystery"
    );
    sqlx::query("DELETE FROM security_blocks WHERE kind = 'mystery'")
        .execute(&mut connection)
        .await
        .expect("removing the unknown kind row");
    assert_eq!(
        list_blocks(&mut connection, BlockQuery::default())
            .await
            .unwrap_err()
            .to_string(),
        "Unknown security block source: worker"
    );
}

#[tokio::test]
async fn counts_include_every_kind_and_ignore_unknown_kinds() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    for kind in [BlockKind::Waf, BlockKind::Fail2ban, BlockKind::LoginLockout] {
        record_block(
            &mut connection,
            event(kind, None, None, "2026-10-09T19:00:00"),
        )
        .await
        .expect("recording a counted row");
    }
    sqlx::query("INSERT INTO security_blocks (kind, source, started_at) VALUES ('mystery', 'app', '2026-10-09 19:00:00')")
        .execute(&mut connection)
        .await
        .expect("seeding an unknown kind");
    assert_eq!(
        count_active_by_kind(&mut connection)
            .await
            .expect("counting"),
        ActiveBlockCounts {
            waf: 1,
            fail2ban: 1,
            login_lockout: 1,
            login_exemption: 0,
        }
    );
}
