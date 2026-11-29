//! A disposable database for the security-block live tests.
//!
//! WHY real DDL: the declaration and every ledger statement are checked against
//! the panel's own migrations, not against a hand-written fixture. The base URL
//! must name a scratch database whose name contains `test`; `DATABASE_URL` is
//! never a fallback. Each test gets a uniquely named database, dropped when the
//! test ends even on panic.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use chrono::NaiveDateTime;
use cms_db::{BlockEventInput, BlockKind, BlockSource};
use sqlx::postgres::PgConnection;
use sqlx::{AssertSqlSafe, Connection};

/// The environment variable that names the disposable PostgreSQL database.
pub const URL_ENV: &str = "CMS_DB_TEST_URL";
const NAME_FRAGMENT: &str = "test";
static NEXT: AtomicU64 = AtomicU64::new(0);

/// One database created from the panel's real migrations.
pub struct LedgerDb {
    cleanup: Cleanup,
    /// The connection URL of this test's database.
    pub url: String,
}

pub struct Cleanup {
    base: String,
    name: String,
}

impl Cleanup {
    pub fn new(base: String, name: String) -> Self {
        Self { base, name }
    }

    pub fn run_sync(&self) -> Result<(), String> {
        let base = self.base.clone();
        let name = self.name.clone();
        std::thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|_| format!("cleanup runtime failed for {name}"))?;
            runtime.block_on(async {
                let mut connection = PgConnection::connect(&base)
                    .await
                    .map_err(|_| format!("cleanup connect failed for {name}"))?;
                sqlx::raw_sql(AssertSqlSafe(format!("DROP DATABASE IF EXISTS {name}")))
                    .execute(&mut connection)
                    .await
                    .map_err(|_| format!("cleanup drop failed for {name}"))?;
                Ok(())
            })
        })
        .join()
        .unwrap_or_else(|_| panic!("cleanup thread failed for {}", self.name))
    }
}

fn split_url(raw: &str) -> Option<(&str, &str)> {
    if raw.contains('?') || raw.contains('#') {
        return None;
    }
    let (scheme, rest) = raw.split_once("://")?;
    if scheme != "postgres" && scheme != "postgresql" {
        return None;
    }
    let (authority, name) = rest.split_once('/')?;
    let hostport = authority.rsplit('@').next()?;
    let host = if let Some(bracketed) = hostport.strip_prefix('[') {
        bracketed.split_once(']')?.0
    } else {
        hostport.split(':').next()?
    };
    if !matches!(host, "127.0.0.1" | "localhost" | "::1") {
        return None;
    }
    if name.is_empty() || name.contains('/') || !name.contains("test") {
        return None;
    }
    Some((&raw[..raw.len() - name.len()], name))
}

async fn apply_migrations(connection: &mut PgConnection) {
    for migration in [
        "20261009120000_security_blocks",
        "20261014030000_login_surfaces",
    ] {
        let path = migration_sql(migration);
        let sql =
            fs::read_to_string(&path).unwrap_or_else(|_| panic!("reading {}", path.display()));
        sqlx::raw_sql(AssertSqlSafe(sql))
            .execute(&mut *connection)
            .await
            .unwrap_or_else(|_| panic!("applying {migration}"));
    }
}

impl LedgerDb {
    /// Create a fresh database and apply both real migrations to it.
    pub async fn new() -> Self {
        let raw = env::var(URL_ENV)
            .unwrap_or_else(|_| panic!("{URL_ENV} is required; DATABASE_URL is never a fallback"));
        let Some((base_url, name)) = split_url(&raw) else {
            panic!("{URL_ENV} does not carry a database name");
        };
        assert!(
            name.contains(NAME_FRAGMENT),
            "{URL_ENV} must name a scratch database containing 'test'"
        );
        let unique = format!(
            "cms_ledger_{}_{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let url = format!("{base_url}{unique}");
        let mut base = PgConnection::connect(&raw)
            .await
            .expect("connecting to the scratch server");
        sqlx::raw_sql(AssertSqlSafe(format!("CREATE DATABASE {unique}")))
            .execute(&mut base)
            .await
            .expect("creating the test database");
        let cleanup = Cleanup::new(raw, unique.clone());
        let mut connection = PgConnection::connect(&url)
            .await
            .expect("connecting to the fresh test database");
        apply_migrations(&mut connection).await;
        drop(connection);
        Self { cleanup, url }
    }

    /// Open one connection to this test's database.
    pub async fn connect(&self) -> PgConnection {
        PgConnection::connect(&self.url)
            .await
            .expect("connecting to the ledger test database")
    }
}

fn migration_sql(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../admin-panel/prisma/migrations")
        .join(name)
        .join("migration.sql")
}

impl Drop for LedgerDb {
    fn drop(&mut self) {
        self.cleanup
            .run_sync()
            .unwrap_or_else(|message| panic!("{message}"));
    }
}

/// Parse a fixed millisecond-aligned test timestamp.
pub fn stamp(text: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S").expect("a fixed test timestamp")
}

/// Build one event at a fixed timestamp.
pub fn event(
    kind: BlockKind,
    ip: Option<&str>,
    subject: Option<&str>,
    at: &str,
) -> BlockEventInput {
    BlockEventInput {
        kind,
        source: BlockSource::App,
        ip: ip.map(str::to_owned),
        subject: subject.map(str::to_owned),
        detail: None,
        started_at: stamp(at),
        expires_at: None,
    }
}

#[cfg(test)]
mod guard_tests {
    use super::split_url;

    #[test]
    fn query_and_fragment_are_refused() {
        assert!(split_url("postgresql://cms@127.0.0.1:5432/cms_test_x?sslmode=disable").is_none());
        assert!(split_url("postgresql://cms@127.0.0.1:5432/cms_test_x#fragment").is_none());
        assert!(split_url("postgresql://cms@203.0.113.10:5432/cms_test_x").is_none());
        assert!(split_url("postgresql://cms@127.0.0.1:5432/cms_test_x/extra").is_none());
    }
}
