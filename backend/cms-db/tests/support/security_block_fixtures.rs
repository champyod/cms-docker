//! Fixtures used by the ledger-write live tests only.

use chrono::Duration;
use cms_db::{record_block, BlockKind};
use sqlx::postgres::PgConnection;

use super::support::event;

/// Seed four exemptions: global, account-only, address-only and pair.
pub async fn seed_exemptions(connection: &mut PgConnection) {
    for (index, (ip, subject)) in [
        (None, None),
        (None, Some("ada")),
        (Some("10.0.0.9"), None),
        (Some("10.0.0.9"), Some("ada")),
    ]
    .into_iter()
    .enumerate()
    {
        let mut input = event(
            BlockKind::LoginExemption,
            ip,
            subject,
            "2026-10-09T13:00:00",
        );
        input.started_at += Duration::seconds(index as i64);
        record_block(connection, input)
            .await
            .expect("recording an exemption");
    }
}

/// Refuse an insert carrying the marker detail, so a rollback can be observed.
pub async fn install_refusing_trigger(connection: &mut PgConnection) {
    sqlx::query(
        "CREATE FUNCTION refuse_atomic_insert() RETURNS trigger AS $$ BEGIN \
         IF NEW.detail = to_jsonb('boom'::text) THEN RAISE EXCEPTION 'refused by test trigger'; END IF; \
         RETURN NEW; END; $$ LANGUAGE plpgsql",
    )
    .execute(&mut *connection)
    .await
    .expect("creating the test trigger function");
    sqlx::query(
        "CREATE TRIGGER refuse_atomic_insert BEFORE INSERT ON security_blocks \
         FOR EACH ROW EXECUTE FUNCTION refuse_atomic_insert()",
    )
    .execute(&mut *connection)
    .await
    .expect("creating the test trigger");
}
