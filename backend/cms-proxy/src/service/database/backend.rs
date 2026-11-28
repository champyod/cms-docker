//! A synchronous database port over one multi-thread runtime and one lazy pool.
//!
//! The URL is parsed once to check the scratch database name, handed to the
//! pool and never stored, logged or shown in an error. Each call acquires its
//! own connection inside the one runtime so the pool decides concurrency. The
//! contest is resolved per operation from the registry, not frozen at startup.

use std::str::FromStr;

use cms_db::{
    contest_binding, write_projection, ContestOverride, ProjectionBatch, ProjectionScopes,
    SubmissionId,
};
use sqlx::pool::PoolConnection;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::PgPool;
use sqlx::Postgres;
use tokio::runtime::{Handle, Runtime};

use crate::{
    read_contest_snapshot, read_submission_projection, read_task_submission_projections,
    ContestSnapshot, SnapshotError, SubmissionProjection,
};

use super::super::error::{ProxyError, TaskContestProjection};
use super::super::ProxyBackend;
use super::tasks::read_task_contest_projection;

const REQUIRED_NAME_FRAGMENT: &str = "test";
const INVALID_URL: &str = "refusing a database URL that cannot be parsed";
const NOT_SCRATCH: &str = "refusing a pool whose database name lacks \"test\"";
const NO_CONTEST: &str = "no contest bound for a single-contest service";

/// The database-backed implementation of [`ProxyBackend`].
///
/// It intentionally has no `Debug` implementation: the pool holds connection
/// options, and no derived output may carry their credentials.
pub struct DatabaseBackend {
    runtime: Runtime,
    pool: PgPool,
    role: String,
    shard: i32,
    contest_override: ContestOverride,
}

impl DatabaseBackend {
    /// Build a lazy pool from `url` over one multi-thread runtime.
    ///
    /// `role`, `shard` and `contest_override` are the registry lookup keys used
    /// by [`ProxyBackend::contest_binding`] on every operation.
    ///
    /// # Errors
    ///
    /// Returns [`ProxyError::Database`] for a malformed URL or a database name
    /// without `test`, and [`ProxyError::Runtime`] when the runtime cannot be
    /// built. No URL or credential appears in either message.
    pub fn new(
        url: &str,
        role: &str,
        shard: i32,
        contest_override: ContestOverride,
    ) -> Result<Self, ProxyError> {
        let options = PgConnectOptions::from_str(url)
            .map_err(|_| ProxyError::Database(INVALID_URL.into()))?;
        let is_scratch = options
            .get_database()
            .is_some_and(|name| name.to_ascii_lowercase().contains(REQUIRED_NAME_FRAGMENT));
        if !is_scratch {
            return Err(ProxyError::Database(NOT_SCRATCH.into()));
        }
        let runtime = Runtime::new()
            .map_err(|error| ProxyError::Runtime(format!("building the runtime: {error}")))?;
        // WHY: sqlx starts pool maintenance on the ambient Tokio runtime when one exists.
        let pool = match Handle::try_current() {
            Ok(_) => PgPoolOptions::new().connect_lazy_with(options),
            Err(_) => runtime.block_on(async { PgPoolOptions::new().connect_lazy_with(options) }),
        };
        Ok(Self {
            runtime,
            pool,
            role: role.to_owned(),
            shard,
            contest_override,
        })
    }

    async fn connection(&self) -> Result<PoolConnection<Postgres>, ProxyError> {
        self.pool
            .acquire()
            .await
            .map_err(|error| ProxyError::Database(format!("acquiring a connection: {error}")))
    }
}

impl ProxyBackend for DatabaseBackend {
    fn contest_binding(&self) -> Result<i32, ProxyError> {
        self.runtime.block_on(async {
            let mut connection = self.connection().await?;
            let contest_id = contest_binding(
                &mut connection,
                &self.role,
                self.shard,
                self.contest_override,
                true,
            )
            .await
            .map_err(|error| ProxyError::Database(format!("binding this service: {error}")))?;
            contest_id.ok_or_else(|| ProxyError::Database(NO_CONTEST.into()))
        })
    }

    fn contest_snapshot(&self, contest_id: i32) -> Result<ContestSnapshot, ProxyError> {
        self.runtime.block_on(async {
            let mut connection = self.connection().await?;
            read_contest_snapshot(&mut connection, contest_id)
                .await
                .map_err(|error| match error {
                    SnapshotError::ContestNotFound { .. } => ProxyError::ContestNotFound,
                    other => ProxyError::Snapshot { source: other },
                })
        })
    }

    fn submission_projection(
        &self,
        submission_id: SubmissionId,
    ) -> Result<Option<SubmissionProjection>, ProxyError> {
        self.runtime.block_on(async {
            let mut connection = self.connection().await?;
            read_submission_projection(&mut connection, submission_id)
                .await
                .map_err(Into::into)
        })
    }

    fn task_contest_projection(
        &self,
        task_id: i32,
        contest_id: i32,
    ) -> Result<Option<TaskContestProjection>, ProxyError> {
        self.runtime.block_on(async {
            let mut connection = self.connection().await?;
            read_task_contest_projection(&mut connection, task_id, contest_id).await
        })
    }

    fn task_submission_projections(
        &self,
        task_id: i32,
    ) -> Result<Vec<SubmissionProjection>, ProxyError> {
        self.runtime.block_on(async {
            let mut connection = self.connection().await?;
            read_task_submission_projections(&mut connection, task_id)
                .await
                .map_err(Into::into)
        })
    }

    fn write_projection(
        &self,
        batches: &[ProjectionBatch],
        scopes: &ProjectionScopes,
    ) -> Result<(), ProxyError> {
        self.runtime.block_on(async {
            let mut connection = self.connection().await?;
            write_projection(&mut connection, batches, scopes)
                .await
                .map_err(Into::into)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{DatabaseBackend, ProxyError};
    use cms_db::ContestOverride;

    const ROLE: &str = "proxyservice";

    #[test]
    fn a_production_name_is_refused_before_a_pool_exists() {
        let url = "postgres://user:secret@db.example.invalid:15433/cmsdb_evaluate";
        let error = refused(DatabaseBackend::new(
            url,
            ROLE,
            0,
            ContestOverride::Registry,
        ));
        assert!(matches!(error, ProxyError::Database(_)));
        assert!(!error.to_string().contains("secret"), "{error}");
    }

    fn refused(result: Result<DatabaseBackend, ProxyError>) -> ProxyError {
        match result {
            Err(error) => error,
            Ok(_) => panic!("a refused URL was accepted"),
        }
    }

    #[test]
    fn a_scratch_name_builds_a_pool_without_connecting() {
        let url = "postgres://user:secret@db.example.invalid:15433/cmsdb_test";
        assert!(DatabaseBackend::new(url, ROLE, 0, ContestOverride::Registry).is_ok());
    }

    #[test]
    fn a_malformed_url_is_refused_without_echoing_credentials() {
        let error = refused(DatabaseBackend::new(
            "not a url with secret",
            ROLE,
            0,
            ContestOverride::Registry,
        ));
        assert!(!error.to_string().contains("secret"), "{error}");
    }
}
