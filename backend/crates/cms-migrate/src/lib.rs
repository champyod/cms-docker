//! The ordered migration set, authored once here so the migrator and `db init` apply the same SQL in the
//! same order. The files are embedded: a run never depends on the working directory carrying them.

pub const MIGRATIONS: &[(&str, &str)] = &[
    ("0000_roles", include_str!("../migrations/0000_roles.sql")),
    (
        "0001_core_schema",
        include_str!("../migrations/0001_core_schema.sql"),
    ),
];
