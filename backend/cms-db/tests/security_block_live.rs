//! Ledger writes and exemption rules against the panel's real migrations.
//!
//! RUN: CMS_DB_TEST_URL=postgres://…/cms_test cargo test -p cms-db
//! The URL is required and must name a database with `test` in it; a missing
//! or dead server is a loud failure, never a skip.

use chrono::Duration;
use cms_db::{
    end_block, find_active_login_exemption, list_active_login_exemptions, list_blocks,
    record_block, BlockKind, BlockQuery,
};
use serde_json::{json, Value};

#[path = "support/security_block_fixtures.rs"]
mod fixtures;
#[path = "support/security_block.rs"]
mod support;

use fixtures::{install_refusing_trigger, seed_exemptions};
use support::{event, stamp, LedgerDb};

#[tokio::test]
async fn json_detail_round_trips_nested_object_array_scalar_and_null() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    let shapes = [
        json!({"outer": {"inner": [1, {"x": null}]}}),
        json!([1, "two", null]),
        json!("scalar"),
        json!(null),
        json!(42),
    ];
    for (index, detail) in shapes.iter().enumerate() {
        let mut input = event(
            BlockKind::Waf,
            Some("10.1.1.1"),
            None,
            "2026-10-09T10:00:00",
        );
        input.started_at += Duration::seconds(index as i64);
        input.detail = Some(detail.clone());
        record_block(&mut connection, input)
            .await
            .expect("recording a JSON detail row");
    }
    let rows = list_blocks(&mut connection, BlockQuery::default())
        .await
        .expect("listing JSON rows");
    let actual: Vec<Value> = rows
        .iter()
        .map(|row| {
            row.detail
                .clone()
                .map(|value| value.0)
                .unwrap_or(Value::Null)
        })
        .collect();
    let expected: Vec<Value> = shapes.iter().rev().cloned().collect();
    assert_eq!(actual, expected);
}

#[tokio::test]
async fn a_duplicate_closes_the_previous_null_identity_row() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    let first = record_block(
        &mut connection,
        event(BlockKind::Waf, None, None, "2026-10-09T11:00:00"),
    )
    .await
    .expect("the first null-identity block");
    let second = record_block(
        &mut connection,
        event(BlockKind::Waf, None, None, "2026-10-09T11:05:00"),
    )
    .await
    .expect("the second null-identity block");
    let rows = list_blocks(&mut connection, BlockQuery::default())
        .await
        .expect("listing both rows");
    let old = rows
        .iter()
        .find(|row| row.id == first.id)
        .expect("the old row");
    assert!(!old.active);
    assert_eq!(old.ended_at, Some(second.started_at));
    assert_eq!(old.ended_by, None);
    assert!(
        rows.iter()
            .find(|row| row.id == second.id)
            .expect("the new row")
            .active
    );
}

#[tokio::test]
async fn a_failed_insert_rolls_back_the_close_step() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    install_refusing_trigger(&mut connection).await;
    let mut first_input = event(
        BlockKind::Waf,
        Some("10.9.9.9"),
        Some("atomic"),
        "2026-10-09T12:00:00",
    );
    first_input.detail = Some(json!("keep"));
    let first = record_block(&mut connection, first_input)
        .await
        .expect("the first block");
    let mut second_input = event(
        BlockKind::Waf,
        Some("10.9.9.9"),
        Some("atomic"),
        "2026-10-09T12:10:00",
    );
    second_input.detail = Some(json!("boom"));
    assert!(record_block(&mut connection, second_input).await.is_err());
    let rows = list_blocks(&mut connection, BlockQuery::default())
        .await
        .expect("listing after the failed insert");
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].id, first.id);
    assert!(rows[0].active);
    assert_eq!(rows[0].ended_at, None);
}

#[tokio::test]
async fn wildcard_exemptions_match_only_one_blank_dimension() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    seed_exemptions(&mut connection).await;
    let pair = find_active_login_exemption(&mut connection, "ada", "10.0.0.9")
        .await
        .expect("looking up the pair")
        .expect("the pair exemption");
    assert_eq!(pair.subject.as_deref(), Some("ada"));
    let account = find_active_login_exemption(&mut connection, "ada", "10.0.0.1")
        .await
        .expect("looking up the account-only exemption")
        .expect("the account exemption");
    assert_eq!(account.ip, None);
    let address = find_active_login_exemption(&mut connection, "bob", "10.0.0.9")
        .await
        .expect("looking up the address-only exemption")
        .expect("the address exemption");
    assert_eq!(address.subject, None);
    assert!(
        find_active_login_exemption(&mut connection, "bob", "10.0.0.8")
            .await
            .expect("a nonmatch")
            .is_none()
    );
}

#[tokio::test]
async fn a_closed_exemption_stops_matching_and_leaves_the_list() {
    let db = LedgerDb::new().await;
    let mut connection = db.connect().await;
    seed_exemptions(&mut connection).await;
    let pair = find_active_login_exemption(&mut connection, "ada", "10.0.0.9")
        .await
        .expect("looking up the pair")
        .expect("the pair exemption");
    end_block(&mut connection, pair.id, 3, stamp("2026-10-09T14:00:00"))
        .await
        .expect("closing the pair");
    let account = find_active_login_exemption(&mut connection, "ada", "10.0.0.9")
        .await
        .expect("looking up after closing")
        .expect("the account exemption");
    assert!(account.subject.is_none());
    assert_eq!(
        list_active_login_exemptions(&mut connection)
            .await
            .expect("listing exemptions")
            .len(),
        3
    );
}
