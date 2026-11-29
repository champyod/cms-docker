//! The declaration and parser rules of the security-block ledger.
//!
//! These checks need no database: they pin the Prisma column order and flags,
//! and the fail-closed parsing of the two registered value sets.

use cms_db::{
    checked_count, BlockKind, BlockSource, ColumnKind, SecurityBlockError, SECURITY_BLOCK,
};

type Flags = (String, ColumnKind, bool, bool, bool, bool);

const EXPECTED: &[(&str, ColumnKind, bool, bool, bool, bool)] = &[
    ("id", ColumnKind::BigInteger, false, true, true, false),
    ("kind", ColumnKind::Text, false, false, false, false),
    ("source", ColumnKind::Text, false, false, false, false),
    ("ip", ColumnKind::Text, true, false, false, false),
    ("subject", ColumnKind::Text, true, false, false, false),
    ("surface_id", ColumnKind::Integer, true, false, false, true),
    ("detail", ColumnKind::Jsonb, true, false, false, false),
    (
        "started_at",
        ColumnKind::Timestamp,
        false,
        true,
        false,
        false,
    ),
    (
        "expires_at",
        ColumnKind::Timestamp,
        true,
        false,
        false,
        false,
    ),
    ("ended_at", ColumnKind::Timestamp, true, false, false, false),
    ("ended_by", ColumnKind::Integer, true, false, false, false),
    ("active", ColumnKind::Boolean, false, true, false, false),
    (
        "created_at",
        ColumnKind::Timestamp,
        false,
        true,
        false,
        false,
    ),
];

fn flags() -> Vec<Flags> {
    SECURITY_BLOCK
        .columns
        .iter()
        .map(|column| {
            (
                column.name.to_owned(),
                column.kind,
                column.nullable,
                column.has_default,
                column.primary_key,
                column.foreign_key,
            )
        })
        .collect()
}

#[test]
fn the_declaration_matches_the_prisma_model_column_by_column() {
    let expected: Vec<Flags> = EXPECTED
        .iter()
        .map(|(name, kind, null, default, key, fk)| {
            ((*name).to_owned(), *kind, *null, *default, *key, *fk)
        })
        .collect();
    assert_eq!(flags(), expected);
    assert_eq!(SECURITY_BLOCK.validate(), Ok(()));
    assert_eq!(SECURITY_BLOCK.relationships, &["surfaces"]);
}

#[test]
fn count_conversion_accepts_i64_max_and_refuses_negative() {
    assert_eq!(checked_count(i64::MAX).unwrap(), i64::MAX as u64);
    assert!(matches!(
        checked_count(-1),
        Err(SecurityBlockError::CountOverflow)
    ));
    assert_eq!(
        SecurityBlockError::CountOverflow.to_string(),
        "security block count overflow"
    );
}

#[test]
fn parsing_fails_closed_with_the_panel_message() {
    assert_eq!(
        BlockKind::parse("login_exemption").unwrap(),
        BlockKind::LoginExemption
    );
    assert_eq!(
        BlockKind::parse("mystery").unwrap_err().to_string(),
        "Unknown security block kind: mystery"
    );
    assert_eq!(BlockSource::parse("agent").unwrap(), BlockSource::Agent);
    assert_eq!(
        BlockSource::parse("worker").unwrap_err().to_string(),
        "Unknown security block source: worker"
    );
}
