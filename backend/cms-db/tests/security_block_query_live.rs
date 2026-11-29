//! Query, expiry, end and count rules against the panel's real migrations.
//!
//! RUN: CMS_DB_TEST_URL=postgres://…/cms_test cargo test -p cms-db
//! Every database is unique and dropped when its test ends.

use cms_db::{
    count_active_by_kind, end_active_blocks, end_block, expire_stale_blocks,
    find_active_login_exemption, list_blocks, record_block, ActiveBlockCounts, BlockIdentity,
    BlockKind, BlockQuery,
};
#[path = "support/security_block.rs"]
mod support;

use support::{event, stamp, LedgerDb};

#[tokio::test]
async fn expiry_closes_past_and_equal_but_not_future_or_null() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    for (ip, expiry) in [
        (Some("10.2.0.1"), Some("2026-10-09T14:59:59")),
        (Some("10.2.0.2"), Some("2026-10-09T15:00:00")),
        (Some("10.2.0.3"), Some("2026-10-09T15:00:01")),
        (Some("10.2.0.4"), None),
    ] {
        let mut input = event(BlockKind::Waf, ip, None, "2026-10-09T15:00:00");
        input.expires_at = expiry.map(stamp);
        record_block(&mut connection, input)
            .await
            .expect("recording expiry rows");
    }
    assert_eq!(
        expire_stale_blocks(&mut connection, stamp("2026-10-09T15:00:00"))
            .await
            .expect("expiring stale rows"),
        2
    );
    let rows = list_blocks(&mut connection, BlockQuery::default())
        .await
        .expect("listing expiry rows");
    assert_eq!(rows.iter().filter(|row| row.active).count(), 2);
    for row in rows.iter().filter(|row| !row.active) {
        assert_eq!(row.ended_at, Some(stamp("2026-10-09T15:00:00")));
        assert_eq!(row.ended_by, None);
    }
}

#[tokio::test]
async fn equal_timestamps_are_ordered_by_descending_id() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    let mut first = event(
        BlockKind::Waf,
        Some("10.3.0.1"),
        None,
        "2026-10-09T16:00:00",
    );
    first.detail = Some(serde_json::json!("first"));
    let mut second = event(
        BlockKind::LoginExemption,
        Some("10.3.0.2"),
        Some("ada"),
        "2026-10-09T16:00:00",
    );
    second.detail = Some(serde_json::json!("second"));
    let older = record_block(&mut connection, first)
        .await
        .expect("the older row");
    let newer = record_block(&mut connection, second)
        .await
        .expect("the newer row");
    let rows = list_blocks(&mut connection, BlockQuery::default())
        .await
        .expect("listing tied rows");
    assert_eq!(rows[0].id, newer.id);
    assert_eq!(rows[1].id, older.id);
    let found = find_active_login_exemption(&mut connection, "ada", "10.3.0.2")
        .await
        .expect("looking up a tied exemption")
        .expect("the exemption");
    assert_eq!(found.id, newer.id);
}

#[tokio::test]
async fn end_block_closes_one_row_and_records_the_admin() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    let one = record_block(
        &mut connection,
        event(
            BlockKind::Waf,
            Some("10.4.0.1"),
            None,
            "2026-10-09T17:00:00",
        ),
    )
    .await
    .expect("the row to end");
    let closed = end_block(&mut connection, one.id, 42, stamp("2026-10-09T17:10:00"))
        .await
        .expect("ending the row")
        .expect("the closed row");
    assert!(!closed.active);
    assert_eq!(closed.ended_by, Some(42));
    assert_eq!(closed.ended_at, Some(stamp("2026-10-09T17:10:00")));
    assert!(
        end_block(&mut connection, one.id, 42, stamp("2026-10-09T17:11:00"))
            .await
            .expect("ending an already closed row")
            .is_none()
    );
}

#[tokio::test]
async fn end_active_closes_an_exact_identity_with_null_address() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    for _ in 0..2 {
        record_block(
            &mut connection,
            event(
                BlockKind::Fail2ban,
                None,
                Some("ada"),
                "2026-10-09T17:20:00",
            ),
        )
        .await
        .expect("a null-address row");
    }
    let identity = BlockIdentity {
        kind: BlockKind::Fail2ban,
        ip: None,
        subject: Some("ada".to_owned()),
    };
    assert_eq!(
        end_active_blocks(&mut connection, identity, 7, stamp("2026-10-09T17:30:00"))
            .await
            .expect("ending the exact identity"),
        1
    );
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
