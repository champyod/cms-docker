//! The security-block ledger: one ban or lockout per row.
//!
//! The behavior owner is `admin-panel/src/lib/security/block-ledger.ts`: the
//! Python ORM `src/cms/db/security_block.py` declares columns only. The row
//! shape comes from the Prisma model and both real migrations, including the
//! nullable `surface_id` the ledger never writes. Every statement binds values,
//! carries explicit timestamps, and runs on a caller-owned `PgConnection`.

use chrono::NaiveDateTime;
use serde_json::Value;
use sqlx::{postgres::PgConnection, types::Json, Connection, Row};

use crate::base::{Column, ColumnKind, Declaration};
use crate::{ActiveBlockCounts, BlockIdentity, BlockQuery};

/// The panel's default cap when a block query gives no limit.
pub const DEFAULT_BLOCK_LIMIT: i64 = 200;

macro_rules! block_enum {
    ($name:ident, $error:ident: $($variant:ident => $text:literal),+ $(,)?) => {
        #[doc = concat!("The registered ", stringify!($name), " values.")]
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub enum $name {
            $(#[doc = concat!("The `", $text, "` value.")] $variant,)+
        }
        impl $name {
            #[doc = "The database spelling of this value."]
            pub const fn as_str(self) -> &'static str {
                match self { $(Self::$variant => $text),+ }
            }
            #[doc = "Parse a stored value with the panel's fail-closed rule."]
            ///
            /// # Errors
            ///
            /// Returns the panel's exact unknown-value message.
            pub fn parse(value: &str) -> Result<Self, SecurityBlockError> {
                match value {
                    $($text => Ok(Self::$variant),)+
                    other => Err(SecurityBlockError::$error(other.to_owned())),
                }
            }
        }
    };
}
block_enum!(BlockKind, UnknownKind: Waf => "waf", Fail2ban => "fail2ban",
    LoginLockout => "login_lockout", LoginExemption => "login_exemption");
block_enum!(BlockSource, UnknownSource: App => "app", Agent => "agent");
macro_rules! columns {
    ($prefix:literal, $suffix:literal) => {
        concat!(
            $prefix,
            "id, kind, source, ip, subject, surface_id, detail, started_at, ",
            "expires_at, ended_at, ended_by, active, created_at",
            $suffix
        )
    };
}
const CLOSE_IDENTITY: &str = "UPDATE security_blocks SET active = false, ended_at = $1 WHERE active AND kind = $2 AND ip IS NOT DISTINCT FROM $3 AND subject IS NOT DISTINCT FROM $4";
const INSERT_BLOCK: &str = columns!("INSERT INTO security_blocks (kind, source, ip, subject, detail, started_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ", "");
const END_ONE: &str = columns!("UPDATE security_blocks SET active = false, ended_at = $1, ended_by = $2 WHERE id = $3 AND active RETURNING ", "");
const END_IDENTITY: &str = "UPDATE security_blocks SET active = false, ended_at = $1, ended_by = $2 WHERE active AND kind = $3 AND ip IS NOT DISTINCT FROM $4 AND subject IS NOT DISTINCT FROM $5";
const LIST: &str = columns!("SELECT ", " FROM security_blocks WHERE ($1::text IS NULL OR kind = $1) AND ($2::boolean IS NULL OR active = $2) ORDER BY started_at DESC, id DESC LIMIT $3");
const EXEMPTION: &str = columns!("SELECT ", " FROM security_blocks WHERE kind = 'login_exemption' AND active AND (subject = $1 OR subject IS NULL) AND (ip = $2 OR ip IS NULL) AND NOT (subject IS NULL AND ip IS NULL) ORDER BY started_at DESC, id DESC LIMIT 1");
const EXPIRE: &str = "UPDATE security_blocks SET active = false, ended_at = $1 WHERE active AND expires_at IS NOT NULL AND expires_at <= $1";
const COUNTS: &str =
    "SELECT kind, COUNT(*)::bigint AS n FROM security_blocks WHERE active GROUP BY kind";

/// Why a ledger operation could not complete.
#[derive(Debug, thiserror::Error)]
pub enum SecurityBlockError {
    /// A row carries a kind the panel does not register.
    #[error("Unknown security block kind: {0}")]
    UnknownKind(String),
    /// A row carries a source the panel does not register.
    #[error("Unknown security block source: {0}")]
    UnknownSource(String),
    /// A row the decoder refused, carrying the panel's exact message.
    #[error("{0}")]
    Decoded(String),
    /// A statement the driver refused.
    #[error(transparent)]
    Database(sqlx::Error),
}

impl From<sqlx::Error> for SecurityBlockError {
    fn from(error: sqlx::Error) -> Self {
        if let sqlx::Error::Decode(source) = error {
            return Self::Decoded(source.to_string());
        }
        Self::Database(error)
    }
}

/// One event to record; timestamps are explicit, never read from the clock here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockEventInput {
    /// The kind of block.
    pub kind: BlockKind,
    /// The writer of the event.
    pub source: BlockSource,
    /// The covered address, or NULL as a wildcard.
    pub ip: Option<String>,
    /// The covered account, or NULL as a wildcard.
    pub subject: Option<String>,
    /// The JSON payload, preserved exactly; `None` inserts SQL NULL.
    pub detail: Option<Value>,
    /// The event's start, in timestamp(3) resolution.
    pub started_at: NaiveDateTime,
    /// An optional expiry, in timestamp(3) resolution.
    pub expires_at: Option<NaiveDateTime>,
}

/// One row of `security_blocks`, carrying every current column.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecurityBlock {
    /// `security_blocks.id`.
    pub id: i64,
    /// `security_blocks.kind`.
    pub kind: BlockKind,
    /// `security_blocks.source`.
    pub source: BlockSource,
    /// `security_blocks.ip`.
    pub ip: Option<String>,
    /// `security_blocks.subject`.
    pub subject: Option<String>,
    /// `security_blocks.surface_id`, left NULL by this ledger.
    pub surface_id: Option<i32>,
    /// `security_blocks.detail`, decoded as typed JSON.
    pub detail: Option<Json<Value>>,
    /// `security_blocks.started_at`.
    pub started_at: NaiveDateTime,
    /// `security_blocks.expires_at`.
    pub expires_at: Option<NaiveDateTime>,
    /// `security_blocks.ended_at`.
    pub ended_at: Option<NaiveDateTime>,
    /// `security_blocks.ended_by`.
    pub ended_by: Option<i32>,
    /// `security_blocks.active`.
    pub active: bool,
    /// `security_blocks.created_at`.
    pub created_at: NaiveDateTime,
}

impl<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow> for SecurityBlock {
    fn from_row(row: &'r sqlx::postgres::PgRow) -> Result<Self, sqlx::Error> {
        let kind = row.try_get::<String, _>("kind")?;
        let source = row.try_get::<String, _>("source")?;
        let parsed_kind = BlockKind::parse(&kind)
            .map_err(|error| sqlx::Error::Decode(error.to_string().into()))?;
        let parsed_source = BlockSource::parse(&source)
            .map_err(|error| sqlx::Error::Decode(error.to_string().into()))?;
        Ok(Self {
            id: row.try_get("id")?,
            kind: parsed_kind,
            source: parsed_source,
            ip: row.try_get("ip")?,
            subject: row.try_get("subject")?,
            surface_id: row.try_get("surface_id")?,
            detail: row.try_get("detail")?,
            started_at: row.try_get("started_at")?,
            expires_at: row.try_get("expires_at")?,
            ended_at: row.try_get("ended_at")?,
            ended_by: row.try_get("ended_by")?,
            active: row.try_get("active")?,
            created_at: row.try_get("created_at")?,
        })
    }
}

/// The `security_blocks` table as the Prisma model and its migrations declare it.
pub const SECURITY_BLOCK: Declaration = Declaration {
    table: "security_blocks",
    columns: &[
        Column::key("id", ColumnKind::BigInteger),
        Column::required("kind", ColumnKind::Text),
        Column::required("source", ColumnKind::Text),
        Column::optional("ip", ColumnKind::Text),
        Column::optional("subject", ColumnKind::Text),
        Column::optional_reference("surface_id", ColumnKind::Integer),
        Column::optional("detail", ColumnKind::Jsonb),
        Column::generated("started_at", ColumnKind::Timestamp),
        Column::optional("expires_at", ColumnKind::Timestamp),
        Column::optional("ended_at", ColumnKind::Timestamp),
        Column::optional("ended_by", ColumnKind::Integer),
        Column::generated("active", ColumnKind::Boolean),
        Column::generated("created_at", ColumnKind::Timestamp),
    ],
    relationships: &["surfaces"],
};

/// Close every active row with this identity, then insert the new row.
///
/// # Errors
///
/// Returns the driver's error. The caller owns the transaction: a failed
/// insert leaves the old row active because both statements commit together.
pub async fn record_block(
    connection: &mut PgConnection,
    input: BlockEventInput,
) -> Result<SecurityBlock, SecurityBlockError> {
    let mut transaction = connection.begin().await?;
    sqlx::query(CLOSE_IDENTITY)
        .bind(input.started_at)
        .bind(input.kind.as_str())
        .bind(input.ip.as_deref())
        .bind(input.subject.as_deref())
        .execute(&mut *transaction)
        .await?;
    let row = sqlx::query_as::<_, SecurityBlock>(INSERT_BLOCK)
        .bind(input.kind.as_str())
        .bind(input.source.as_str())
        .bind(input.ip)
        .bind(input.subject)
        .bind(input.detail.map(Json))
        .bind(input.started_at)
        .bind(input.expires_at)
        .fetch_one(&mut *transaction)
        .await?;
    transaction.commit().await?;
    Ok(row)
}

/// Close one active row by id and return it; None means closed or unknown id.
///
/// # Errors
///
/// Returns an unknown kind/source error for a raw row, or the driver's error.
pub async fn end_block(
    connection: &mut PgConnection,
    id: i64,
    admin_id: i32,
    now: NaiveDateTime,
) -> Result<Option<SecurityBlock>, SecurityBlockError> {
    let row = sqlx::query_as::<_, SecurityBlock>(END_ONE)
        .bind(now)
        .bind(admin_id)
        .bind(id)
        .fetch_optional(connection)
        .await?;
    Ok(row)
}

/// Close every active row matching the identity, NULL matching NULL.
///
/// # Errors
///
/// Returns the driver's error for a statement it could not run.
pub async fn end_active_blocks(
    connection: &mut PgConnection,
    identity: BlockIdentity,
    admin_id: i32,
    now: NaiveDateTime,
) -> Result<u64, SecurityBlockError> {
    let result = sqlx::query(END_IDENTITY)
        .bind(now)
        .bind(admin_id)
        .bind(identity.kind.as_str())
        .bind(identity.ip)
        .bind(identity.subject)
        .execute(connection)
        .await?;
    Ok(result.rows_affected())
}

/// List blocks newest first, with `id DESC` as a deterministic tie-break.
///
/// # Errors
///
/// Returns an unknown kind/source error for a raw row or the driver's error
/// (a negative limit is refused by PostgreSQL). The default cap is 200 and
/// zero is a valid cap.
pub async fn list_blocks(
    connection: &mut PgConnection,
    query: BlockQuery,
) -> Result<Vec<SecurityBlock>, SecurityBlockError> {
    let limit = query.limit.unwrap_or(DEFAULT_BLOCK_LIMIT);
    let rows = sqlx::query_as::<_, SecurityBlock>(LIST)
        .bind(query.kind.map(BlockKind::as_str))
        .bind(query.active)
        .bind(limit)
        .fetch_all(connection)
        .await?;
    Ok(rows)
}

/// Find the active exemption covering an account/address attempt.
///
/// # Errors
///
/// Returns an unknown kind/source error for a raw row, or the driver's error.
pub async fn find_active_login_exemption(
    connection: &mut PgConnection,
    subject: &str,
    ip: &str,
) -> Result<Option<SecurityBlock>, SecurityBlockError> {
    let row = sqlx::query_as::<_, SecurityBlock>(EXEMPTION)
        .bind(subject)
        .bind(ip)
        .fetch_optional(connection)
        .await?;
    Ok(row)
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

/// Close active rows whose expiry has passed or equals `now`, leaving `ended_by` NULL.
///
/// # Errors
///
/// Returns the driver's error for a statement it could not run.
pub async fn expire_stale_blocks(
    connection: &mut PgConnection,
    now: NaiveDateTime,
) -> Result<u64, SecurityBlockError> {
    let result = sqlx::query(EXPIRE).bind(now).execute(connection).await?;
    Ok(result.rows_affected())
}

/// Count active rows of every registered kind; unknown raw kinds are ignored.
///
/// # Errors
///
/// Returns the driver's error for a statement it could not run.
pub async fn count_active_by_kind(
    connection: &mut PgConnection,
) -> Result<ActiveBlockCounts, SecurityBlockError> {
    let rows = sqlx::query(COUNTS).fetch_all(connection).await?;
    let mut counts = ActiveBlockCounts::default();
    for row in rows {
        let Ok(kind) = BlockKind::parse(row.get::<&str, _>("kind")) else {
            continue;
        };
        let count = row.get::<i64, _>("n") as u64;
        match kind {
            BlockKind::Waf => counts.waf = count,
            BlockKind::Fail2ban => counts.fail2ban = count,
            BlockKind::LoginLockout => counts.login_lockout = count,
            BlockKind::LoginExemption => counts.login_exemption = count,
        }
    }
    Ok(counts)
}
