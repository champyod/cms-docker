//! Reads and counts of the security-block ledger.

use sqlx::postgres::PgConnection;
use sqlx::Row;

use super::model::{
    decode, ActiveBlockCounts, BlockKind, BlockQuery, SecurityBlock, SecurityBlockError,
};
use super::sql::{COUNTS, EXEMPTION, LIST};
use super::DEFAULT_BLOCK_LIMIT;

/// Convert a PostgreSQL `COUNT(*)` to an unsigned row count.
///
/// # Errors
///
/// Returns [`SecurityBlockError::CountOverflow`] for a negative or otherwise
/// unrepresentable value; no narrowing cast is used.
pub fn checked_count(value: i64) -> Result<u64, SecurityBlockError> {
    u64::try_from(value).map_err(|_| SecurityBlockError::CountOverflow)
}

/// List blocks newest first, with `id DESC` as a deterministic tie-break.
///
/// # Errors
///
/// Returns `InvalidLimit` for a negative limit, a named kind/source error for
/// a raw row, or `Database` with the driver's source intact. Default 200,
/// zero valid.
pub async fn list_blocks(
    connection: &mut PgConnection,
    query: BlockQuery,
) -> Result<Vec<SecurityBlock>, SecurityBlockError> {
    let limit = match query.limit {
        Some(value) if value < 0 => return Err(SecurityBlockError::InvalidLimit),
        Some(value) => value,
        None => DEFAULT_BLOCK_LIMIT,
    };
    let rows = sqlx::query(LIST)
        .bind(query.kind.map(BlockKind::as_str))
        .bind(query.active)
        .bind(limit)
        .fetch_all(connection)
        .await?;
    rows.iter().map(decode).collect()
}

/// Find the active exemption covering an account/address attempt.
///
/// # Errors
///
/// Returns a named kind/source error for a raw row or `Database` with the
/// driver's source intact. A row blank on both dimensions never matches.
pub async fn find_active_login_exemption(
    connection: &mut PgConnection,
    subject: &str,
    ip: &str,
) -> Result<Option<SecurityBlock>, SecurityBlockError> {
    let row = sqlx::query(EXEMPTION)
        .bind(subject)
        .bind(ip)
        .fetch_optional(connection)
        .await?;
    row.as_ref().map(decode).transpose()
}

/// List active exemptions under the same 200-row default cap as [`list_blocks`].
///
/// # Errors
///
/// Returns the same errors as [`list_blocks`] for the filtered query.
pub async fn list_active_login_exemptions(
    connection: &mut PgConnection,
) -> Result<Vec<SecurityBlock>, SecurityBlockError> {
    list_blocks(
        connection,
        BlockQuery {
            kind: Some(BlockKind::LoginExemption),
            active: Some(true),
            limit: None,
        },
    )
    .await
}

/// Count active rows of every registered kind; unknown raw kinds are ignored.
///
/// # Errors
///
/// Returns `CountOverflow` for an unrepresentable count or `Database` with
/// the driver's source intact. All four kinds appear, including zeros.
pub async fn count_active_by_kind(
    connection: &mut PgConnection,
) -> Result<ActiveBlockCounts, SecurityBlockError> {
    let rows = sqlx::query(COUNTS).fetch_all(connection).await?;
    let mut counts = ActiveBlockCounts::default();
    for row in rows {
        let Ok(kind) = BlockKind::parse(row.get::<&str, _>("kind")) else {
            continue;
        };
        let count = checked_count(row.get::<i64, _>("n"))?;
        match kind {
            BlockKind::Waf => counts.waf = count,
            BlockKind::Fail2ban => counts.fail2ban = count,
            BlockKind::LoginLockout => counts.login_lockout = count,
            BlockKind::LoginExemption => counts.login_exemption = count,
        }
    }
    Ok(counts)
}
