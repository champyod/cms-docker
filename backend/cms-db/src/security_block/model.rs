//! The typed row, its declaration and its named errors.
//!
//! Decoding is a fallible function, not a derived trait: a raw kind or source
//! must become `UnknownKind`/`UnknownSource`, while every driver failure keeps
//! its `sqlx::Error` source in `Database`.

use chrono::NaiveDateTime;
use serde_json::Value;
use sqlx::{postgres::PgRow, types::Json, Row};

use crate::base::{Column, ColumnKind, Declaration};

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

/// Why a ledger operation could not complete.
#[derive(Debug, thiserror::Error)]
pub enum SecurityBlockError {
    /// A row carries a kind the panel does not register.
    #[error("Unknown security block kind: {0}")]
    UnknownKind(String),
    /// A row carries a source the panel does not register.
    #[error("Unknown security block source: {0}")]
    UnknownSource(String),
    /// A query asked for a negative number of rows; zero is valid.
    #[error("a negative block limit cannot select rows")]
    InvalidLimit,
    /// A count cannot be represented as an unsigned row count.
    #[error("security block count overflow")]
    CountOverflow,
    /// A statement the driver refused, with its source intact.
    #[error(transparent)]
    Database(#[from] sqlx::Error),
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

/// The exact identity a close operation matches, NULL matching NULL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockIdentity {
    /// The kind to match.
    pub kind: BlockKind,
    /// The address to match.
    pub ip: Option<String>,
    /// The account to match.
    pub subject: Option<String>,
}

/// Optional filters for [`list_blocks`](super::list_blocks); default limit 200.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct BlockQuery {
    /// Restrict to one kind.
    pub kind: Option<BlockKind>,
    /// Restrict to active or closed rows.
    pub active: Option<bool>,
    /// Cap the rows returned; zero returns none and negatives are refused.
    pub limit: Option<i64>,
}

/// Active counts for all four registered kinds, with zeros present.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ActiveBlockCounts {
    /// Active WAF blocks.
    pub waf: u64,
    /// Active fail2ban bans.
    pub fail2ban: u64,
    /// Active login lockouts.
    pub login_lockout: u64,
    /// Active login exemptions.
    pub login_exemption: u64,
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

/// Decode one row without stringifying a driver error.
///
/// # Errors
///
/// Returns [`SecurityBlockError::UnknownKind`] or `UnknownSource` for a raw
/// value outside the registries, and `Database` for a column the driver could
/// not decode. Neither error loses its source or its exact panel message.
pub(super) fn decode(row: &PgRow) -> Result<SecurityBlock, SecurityBlockError> {
    let raw_kind = row.try_get::<String, _>("kind")?;
    let raw_source = row.try_get::<String, _>("source")?;
    Ok(SecurityBlock {
        id: row.try_get("id")?,
        kind: BlockKind::parse(&raw_kind)?,
        source: BlockSource::parse(&raw_source)?,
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
