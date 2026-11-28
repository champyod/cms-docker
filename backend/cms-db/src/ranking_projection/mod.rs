//! The ranking projection the proxy pushes, as one closed set of resources.
//!
//! The mapping is pure: a payload becomes typed bind values without a
//! connection, so it can be checked against the Python reference in isolation.
//! The writer owns the one transaction boundary; a refused payload or a failed
//! statement rolls the whole push back, which is what the reference's retry of
//! the whole push needs.

mod identifier;
mod mapping;
mod prune;
mod statement;
mod writer;

pub use identifier::encode_ranking_id;
pub use mapping::{project_row, ProjectionRow, Value};
pub use prune::{snapshot_prune, ProjectionPrune, Scope};
pub use statement::{prune_statement, upsert_statement};
pub use writer::{write_projection, ProjectionBatch, ProjectionError, ProjectionScopes};

/// The seven resources the proxy pushes, and no others.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum RankingResource {
    /// Contest metadata, keyed by the encoded contest name.
    Contests,
    /// The contest's tasks.
    Tasks,
    /// Teams shared across contests.
    Teams,
    /// Users shared across contests.
    Users,
    /// Incremental submission rows.
    Submissions,
    /// Incremental subchange rows.
    Subchanges,
    /// One hide tombstone per user and contest.
    Hidden,
}

impl RankingResource {
    /// Every resource, in the type order the proxy already uses.
    pub const ALL: [Self; 7] = [
        Self::Contests,
        Self::Tasks,
        Self::Teams,
        Self::Users,
        Self::Submissions,
        Self::Subchanges,
        Self::Hidden,
    ];

    /// The wire name of the resource.
    pub fn as_str(self) -> &'static str {
        self.spec()
            .table
            .strip_prefix("ranking_")
            .expect("a ranking projection table")
    }

    /// The production table that holds the resource.
    pub fn table(self) -> &'static str {
        self.spec().table
    }

    /// The columns in the order their binds and upsert use.
    pub fn columns(self) -> &'static [&'static str] {
        self.spec().columns
    }

    /// The fields a payload must carry, whether or not their value is nullable.
    pub fn required(self) -> &'static [&'static str] {
        self.spec().required
    }

    /// The owner field a snapshot delete is scoped by, if the resource has one.
    pub fn scope_field(self) -> Option<&'static str> {
        self.spec().scope_field
    }

    /// The conflict target of the upsert.
    pub fn conflict_columns(self) -> &'static [&'static str] {
        self.spec().conflict
    }

    fn spec(self) -> &'static Spec {
        &SPECS[self as usize]
    }
}

#[derive(Debug)]
struct Spec {
    table: &'static str,
    columns: &'static [&'static str],
    required: &'static [&'static str],
    scope_field: Option<&'static str>,
    conflict: &'static [&'static str],
}

const KEY: &[&str] = &["key"];
const KEY_CONTEST: &[&str] = &["key", "contest_id"];

/// ONE definition of each resource's shape, read by the mapping, SQL and prune.
const SPECS: [Spec; 7] = [
    Spec {
        table: "ranking_contests",
        columns: &[
            "key",
            "name",
            "begin",
            "end",
            "score_precision",
            "contest_id",
        ],
        required: &["name", "begin", "end", "score_precision", "contest_id"],
        scope_field: None,
        conflict: KEY,
    },
    Spec {
        table: "ranking_tasks",
        columns: &[
            "key",
            "name",
            "short_name",
            "contest",
            "contest_id",
            "max_score",
            "score_precision",
            "extra_headers",
            "display_order",
            "score_mode",
        ],
        required: &[
            "name",
            "short_name",
            "contest",
            "contest_id",
            "max_score",
            "score_precision",
            "extra_headers",
            "order",
            "score_mode",
        ],
        scope_field: Some("contest"),
        conflict: KEY,
    },
    Spec {
        table: "ranking_teams",
        columns: &["key", "name"],
        required: &["name"],
        scope_field: None,
        conflict: KEY,
    },
    Spec {
        table: "ranking_users",
        columns: &["key", "f_name", "l_name", "team"],
        required: &["f_name", "l_name"],
        scope_field: None,
        conflict: KEY,
    },
    Spec {
        table: "ranking_submissions",
        columns: &["key", "user", "task", "time"],
        required: &["user", "task", "time"],
        scope_field: None,
        conflict: KEY,
    },
    Spec {
        table: "ranking_subchanges",
        columns: &["key", "submission", "time", "score", "token", "extra"],
        required: &["submission", "time"],
        scope_field: None,
        conflict: KEY,
    },
    Spec {
        table: "ranking_hidden",
        columns: &["key", "contest_id"],
        required: &["contest_id"],
        scope_field: Some("contest_id"),
        conflict: KEY_CONTEST,
    },
];
