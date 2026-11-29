//! Mutations of the security-block ledger.

use chrono::NaiveDateTime;
use sqlx::postgres::PgConnection;
use sqlx::Connection;

use super::model::decode;
use super::sql::{CLOSE_IDENTITY, CLOSE_RECORD, END_ONE, EXPIRE, INSERT_BLOCK};
use super::{BlockEventInput, BlockIdentity, SecurityBlock, SecurityBlockError};

/// Close every active row with this identity, then insert the new row.
///
/// # Errors
///
/// Returns a named kind/source error or the driver's error with its source
/// intact. This function owns the transaction: it opens it, closes the old
/// row without touching `ended_by`, inserts the new row and commits both, so
/// a failed insert leaves the old row active.
pub async fn record_block(
    connection: &mut PgConnection,
    input: BlockEventInput,
) -> Result<SecurityBlock, SecurityBlockError> {
    let mut transaction = connection.begin().await?;
    sqlx::query(CLOSE_RECORD)
        .bind(input.started_at)
        .bind(input.kind.as_str())
        .bind(input.ip.as_deref())
        .bind(input.subject.as_deref())
        .execute(&mut *transaction)
        .await?;
    let row = sqlx::query(INSERT_BLOCK)
        .bind(input.kind.as_str())
        .bind(input.source.as_str())
        .bind(input.ip)
        .bind(input.subject)
        .bind(input.detail.map(sqlx::types::Json))
        .bind(input.started_at)
        .bind(input.expires_at)
        .fetch_one(&mut *transaction)
        .await?;
    transaction.commit().await?;
    decode(&row)
}

/// Close one active row by id and return it; None means closed or unknown id.
///
/// # Errors
///
/// Returns a named kind/source error for a raw row or `Database` for a driver
/// failure. One `UPDATE … RETURNING` avoids the panel's read-after-write gap.
pub async fn end_block(
    connection: &mut PgConnection,
    id: i64,
    admin_id: i32,
    now: NaiveDateTime,
) -> Result<Option<SecurityBlock>, SecurityBlockError> {
    let row = sqlx::query(END_ONE)
        .bind(now)
        .bind(admin_id)
        .bind(id)
        .fetch_optional(connection)
        .await?;
    row.as_ref().map(decode).transpose()
}

/// Close every active row matching the identity, NULL matching NULL.
///
/// # Errors
///
/// Returns the driver's error with its source intact.
pub async fn end_active_blocks(
    connection: &mut PgConnection,
    identity: BlockIdentity,
    admin_id: i32,
    now: NaiveDateTime,
) -> Result<u64, SecurityBlockError> {
    let result = sqlx::query(CLOSE_IDENTITY)
        .bind(now)
        .bind(Some(admin_id))
        .bind(identity.kind.as_str())
        .bind(identity.ip)
        .bind(identity.subject)
        .execute(connection)
        .await?;
    Ok(result.rows_affected())
}

/// Close active rows whose expiry has passed or equals `now`, without changing `ended_by`.
///
/// # Errors
///
/// Returns the driver's error with its source intact.
pub async fn expire_stale_blocks(
    connection: &mut PgConnection,
    now: NaiveDateTime,
) -> Result<u64, SecurityBlockError> {
    let result = sqlx::query(EXPIRE).bind(now).execute(connection).await?;
    Ok(result.rows_affected())
}
