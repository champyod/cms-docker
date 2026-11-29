//! The one static statement set and the one column list for this ledger.
//!
//! Every statement binds values; only the fixed column projection comes from
//! `columns!`, so a result cannot silently lose a column the panel exposes.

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

/// The single identity-close statement: `ended_by` stays NULL for a record.
pub(super) const CLOSE_IDENTITY: &str = "UPDATE security_blocks SET active = false, \
    ended_at = $1, ended_by = $2 WHERE active AND kind = $3 \
    AND ip IS NOT DISTINCT FROM $4 AND subject IS NOT DISTINCT FROM $5";
pub(super) const INSERT_BLOCK: &str = columns!("INSERT INTO security_blocks (kind, source, ip, subject, detail, started_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ", "");
pub(super) const END_ONE: &str = columns!("UPDATE security_blocks SET active = false, ended_at = $1, ended_by = $2 WHERE id = $3 AND active RETURNING ", "");
pub(super) const LIST: &str = columns!("SELECT ", " FROM security_blocks WHERE ($1::text IS NULL OR kind = $1) AND ($2::boolean IS NULL OR active = $2) ORDER BY started_at DESC, id DESC LIMIT $3");
pub(super) const EXEMPTION: &str = columns!("SELECT ", " FROM security_blocks WHERE kind = 'login_exemption' AND active AND (subject = $1 OR subject IS NULL) AND (ip = $2 OR ip IS NULL) AND NOT (subject IS NULL AND ip IS NULL) ORDER BY started_at DESC, id DESC LIMIT 1");
pub(super) const EXPIRE: &str = "UPDATE security_blocks SET active = false, ended_at = $1 WHERE active AND expires_at IS NOT NULL AND expires_at <= $1";
pub(super) const COUNTS: &str =
    "SELECT kind, COUNT(*)::bigint AS n FROM security_blocks WHERE active GROUP BY kind";
