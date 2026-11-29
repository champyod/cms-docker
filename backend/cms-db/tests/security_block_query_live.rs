//! Query, expiry, end and count rules against the panel's real migrations.
//!
//! RUN: CMS_DB_TEST_URL=postgres://…/cms_test cargo test -p cms-db
//! Every database is unique and dropped when its test ends.

use cms_db::{
    end_active_blocks, end_block, expire_stale_blocks, find_active_login_exemption, list_blocks,
    record_block, BlockIdentity, BlockKind, BlockQuery, SecurityBlockError,
};
#[path = "support/security_block.rs"]
mod support;

use support::{event, stamp, LedgerDb};

#[tokio::test]
async fn negative_limit_is_refused_before_sql() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    let error = list_blocks(
        &mut connection,
        BlockQuery {
            limit: Some(-1),
            ..BlockQuery::default()
        },
    )
    .await
    .unwrap_err();
    assert!(matches!(error, SecurityBlockError::InvalidLimit));
    assert_eq!(
        error.to_string(),
        "a negative block limit cannot select rows"
    );
}

#[tokio::test]
async fn end_active_closes_every_matching_active_row() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    sqlx::query(
        r#"INSERT INTO security_blocks (kind, source, ip, subject, started_at)
           VALUES ('fail2ban', 'app', '10.7.0.1', 'dup', '2026-10-09 20:00:00'),
                  ('fail2ban', 'agent', '10.7.0.1', 'dup', '2026-10-09 20:01:00')"#,
    )
    .execute(&mut connection)
    .await
    .expect("seeding two rows with one exact identity");
    let identity = BlockIdentity {
        kind: BlockKind::Fail2ban,
        ip: Some("10.7.0.1".to_owned()),
        subject: Some("dup".to_owned()),
    };
    assert_eq!(
        end_active_blocks(&mut connection, identity, 8, stamp("2026-10-09T20:10:00"))
            .await
            .expect("closing both rows"),
        2
    );
    assert_eq!(
        list_blocks(
            &mut connection,
            BlockQuery {
                active: Some(true),
                ..BlockQuery::default()
            }
        )
        .await
        .expect("listing active rows")
        .len(),
        0
    );
}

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
async fn expiry_preserves_ended_by_on_a_raw_active_row() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    sqlx::query(
        r#"INSERT INTO security_blocks
           (kind, source, ip, started_at, expires_at, ended_by, active)
           VALUES ('waf', 'app', '10.2.9.9', '2026-10-09 14:00:00',
                   '2026-10-09 15:00:00', 9, true)"#,
    )
    .execute(&mut connection)
    .await
    .expect("seeding an expired active row with ended_by set");
    assert_eq!(
        expire_stale_blocks(&mut connection, stamp("2026-10-09T15:00:00"))
            .await
            .expect("expiring the raw row"),
        1
    );
    let rows = list_blocks(&mut connection, BlockQuery::default())
        .await
        .expect("listing expired rows");
    assert_eq!(rows.len(), 1);
    assert!(!rows[0].active);
    assert_eq!(rows[0].ended_at, Some(stamp("2026-10-09T15:00:00")));
    assert_eq!(rows[0].ended_by, Some(9));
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
