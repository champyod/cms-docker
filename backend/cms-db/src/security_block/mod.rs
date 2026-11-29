//! The security-block ledger: one ban or lockout per row.
//!
//! The behavior owner is `admin-panel/src/lib/security/block-ledger.ts`: the
//! Python ORM `src/cms/db/security_block.py` declares columns only. The row
//! shape comes from the Prisma model and both real migrations, including the
//! nullable `surface_id` the ledger never writes. Every statement binds values,
//! carries explicit timestamps, and runs on a caller-owned `PgConnection`.

mod model;
mod read;
mod sql;
mod write;

pub use model::{
    ActiveBlockCounts, BlockEventInput, BlockIdentity, BlockKind, BlockQuery, BlockSource,
    SecurityBlock, SecurityBlockError, DEFAULT_BLOCK_LIMIT, SECURITY_BLOCK,
};
pub use read::{
    checked_count, count_active_by_kind, find_active_login_exemption, list_active_login_exemptions,
    list_blocks,
};
pub use write::{end_active_blocks, end_block, expire_stale_blocks, record_block};
