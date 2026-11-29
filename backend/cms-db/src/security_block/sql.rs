//! The one static statement set, column list and identity predicate.
//!
//! Every statement binds values; `columns!` is the only column projection and
//! `identity_where!` is the only identity predicate. Raw strings keep each
//! statement readable without changing the SQL the driver receives.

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

macro_rules! identity_where {
    ($kind:literal, $ip:literal, $subject:literal) => {
        concat!(
            "active AND kind = ",
            $kind,
            " AND ip IS NOT DISTINCT FROM ",
            $ip,
            " AND subject IS NOT DISTINCT FROM ",
            $subject
        )
    };
}

/// A record only deactivates the old row; a pre-existing `ended_by` stays put.
pub(super) const CLOSE_RECORD: &str = concat!(
    "UPDATE security_blocks SET active = false, ended_at = $1 WHERE ",
    identity_where!("$2", "$3", "$4")
);

/// An explicit end also records which admin closed the rows.
pub(super) const CLOSE_IDENTITY: &str = concat!(
    "UPDATE security_blocks SET active = false, ended_at = $1, ended_by = $2 WHERE ",
    identity_where!("$3", "$4", "$5")
);

pub(super) const INSERT_BLOCK: &str = columns!(
    r#"INSERT INTO security_blocks
       (kind, source, ip, subject, detail, started_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING "#,
    ""
);

pub(super) const END_ONE: &str = columns!(
    r#"UPDATE security_blocks SET active = false, ended_at = $1, ended_by = $2
       WHERE id = $3 AND active RETURNING "#,
    ""
);

pub(super) const LIST: &str = columns!(
    "SELECT ",
    r#" FROM security_blocks
       WHERE ($1::text IS NULL OR kind = $1)
         AND ($2::boolean IS NULL OR active = $2)
       ORDER BY started_at DESC, id DESC LIMIT $3"#
);

pub(super) const EXEMPTION: &str = columns!(
    "SELECT ",
    r#" FROM security_blocks
       WHERE kind = 'login_exemption' AND active
         AND (subject = $1 OR subject IS NULL)
         AND (ip = $2 OR ip IS NULL)
         AND NOT (subject IS NULL AND ip IS NULL)
       ORDER BY started_at DESC, id DESC LIMIT 1"#
);

pub(super) const EXPIRE: &str = r#"UPDATE security_blocks
    SET active = false, ended_at = $1
    WHERE active AND expires_at IS NOT NULL AND expires_at <= $1"#;

pub(super) const COUNTS: &str = r#"SELECT kind, COUNT(*)::bigint AS n
    FROM security_blocks WHERE active GROUP BY kind"#;
