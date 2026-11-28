//! The one-transaction writer for a whole projection push.

use super::mapping::{project_row, ProjectionRow, Value};
use super::prune::{snapshot_prune, ProjectionPrune};
use super::statement::{prune_statement, upsert_statement};
use super::{RankingResource, Scope};
use sqlx::postgres::{PgArguments, PgConnection};
use sqlx::query::Query;
use sqlx::types::{Json, JsonValue};
use sqlx::{Acquire, Postgres, Transaction};
use std::collections::BTreeMap;

/// One resource's payloads, with keys in the order the push will write them.
pub struct ProjectionBatch {
    /// The resource whose table receives the rows.
    pub resource: RankingResource,
    /// Entity key to payload.
    pub payloads: BTreeMap<String, JsonValue>,
}

/// Owner scopes for pushes whose payloads carry no row to read an owner from.
#[derive(Debug, Default)]
pub struct ProjectionScopes {
    entries: BTreeMap<RankingResource, Vec<Scope>>,
}

impl ProjectionScopes {
    /// No explicit scopes.
    pub fn new() -> Self {
        Self::default()
    }

    /// Name the owners one resource's push covers.
    pub fn set(&mut self, resource: RankingResource, scopes: Vec<Scope>) {
        self.entries.insert(resource, scopes);
    }

    /// The owners named for a resource.
    pub fn get(&self, resource: RankingResource) -> &[Scope] {
        self.entries.get(&resource).map_or(&[], Vec::as_slice)
    }
}

/// A refused payload or a failed statement, named for the retry caller.
#[derive(Debug, thiserror::Error)]
pub enum ProjectionError {
    /// The payload or scope does not carry the promised shape.
    #[error("invalid projection payload: {0}")]
    Mapping(String),
    /// A statement failed; the whole push rolls back.
    #[error("projection database failure: {0}")]
    Database(#[from] sqlx::Error),
}

/// Write every batch and every prune as one all-or-nothing push.
pub async fn write_projection(
    connection: &mut PgConnection,
    batches: &[ProjectionBatch],
    scopes: &ProjectionScopes,
) -> Result<(), ProjectionError> {
    let mut transaction = connection.begin().await?;
    for batch in batches {
        write_batch(&mut transaction, batch, scopes).await?;
    }
    transaction.commit().await?;
    Ok(())
}

/// Upsert one batch's rows in key order, then reclaim its dropped snapshot keys.
async fn write_batch(
    transaction: &mut Transaction<'_, Postgres>,
    batch: &ProjectionBatch,
    scopes: &ProjectionScopes,
) -> Result<(), ProjectionError> {
    let statement = upsert_statement(batch.resource);
    for (key, payload) in &batch.payloads {
        let row = project_row(batch.resource, key, payload)?;
        execute_upsert(transaction, statement, row).await?;
    }
    if let Some(plan) = snapshot_prune(batch.resource, &batch.payloads, scopes.get(batch.resource))?
    {
        execute_prune(transaction, batch.resource, &plan).await?;
    }
    Ok(())
}

/// Bind a row's values in column order and execute its static upsert.
async fn execute_upsert(
    transaction: &mut Transaction<'_, Postgres>,
    statement: &'static str,
    row: ProjectionRow,
) -> Result<(), ProjectionError> {
    let mut query = sqlx::query(statement);
    for value in row.values() {
        query = bind_value(query, value.clone());
    }
    query.execute(&mut **transaction).await?;
    Ok(())
}

/// Bind one typed value, including a typed NULL for an absent optional field.
fn bind_value<'query>(
    query: Query<'query, Postgres, PgArguments>,
    value: Value,
) -> Query<'query, Postgres, PgArguments> {
    match value {
        Value::Text(value) => query.bind(value),
        Value::Int(value) => query.bind(value),
        Value::Float(value) => query.bind(value),
        Value::Bool(value) => query.bind(value),
        Value::Json(Some(value)) => query.bind(Json(value)),
        Value::Json(None) => query.bind(Option::<Json<JsonValue>>::None),
    }
}

/// Bind the sorted scopes and retained keys to the resource's static delete.
async fn execute_prune(
    transaction: &mut Transaction<'_, Postgres>,
    resource: RankingResource,
    plan: &ProjectionPrune,
) -> Result<(), ProjectionError> {
    let statement = prune_statement(resource)?;
    match resource {
        RankingResource::Tasks => {
            sqlx::query(statement)
                .bind(text_owners(plan)?)
                .bind(plan.keys.clone())
                .execute(&mut **transaction)
                .await?;
        }
        RankingResource::Hidden => {
            sqlx::query(statement)
                .bind(id_owners(plan)?)
                .bind(plan.keys.clone())
                .execute(&mut **transaction)
                .await?;
        }
        _ => {
            return Err(ProjectionError::Mapping(format!(
                "no snapshot scope for resource: {}",
                resource.as_str()
            )))
        }
    }
    Ok(())
}

/// Text scopes as the array the task delete binds.
fn text_owners(plan: &ProjectionPrune) -> Result<Vec<String>, ProjectionError> {
    plan.scopes
        .iter()
        .map(|scope| scope.as_text().map(str::to_string))
        .collect()
}

/// Id scopes as the array the hidden delete binds.
fn id_owners(plan: &ProjectionPrune) -> Result<Vec<i32>, ProjectionError> {
    plan.scopes.iter().map(Scope::as_id).collect()
}
