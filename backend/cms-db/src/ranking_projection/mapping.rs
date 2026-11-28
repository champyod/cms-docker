//! Pure payload-to-bind mapping for the ranking projection.

use super::{ProjectionError, RankingResource};
use sqlx::types::JsonValue;

/// One typed bind, preserving SQL NULL as a typed `None`.
#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    /// A varchar bind.
    Text(Option<String>),
    /// An integer bind.
    Int(Option<i32>),
    /// A float bind.
    Float(Option<f64>),
    /// A boolean bind.
    Bool(Option<bool>),
    /// A jsonb bind, serialised from the payload value.
    Json(Option<JsonValue>),
}

/// The binds for one row, in column order, including the key.
#[derive(Debug, PartialEq)]
pub struct ProjectionRow {
    values: Vec<Value>,
}

impl ProjectionRow {
    /// The bind values in column order.
    pub fn values(&self) -> &[Value] {
        &self.values
    }
}

/// Map one entity, refusing a payload that omits a required field.
pub fn project_row(
    resource: RankingResource,
    key: &str,
    payload: &JsonValue,
) -> Result<ProjectionRow, ProjectionError> {
    let missing: Vec<&str> = resource
        .required()
        .iter()
        .copied()
        .filter(|name| payload.get(name).is_none())
        .collect();
    if !missing.is_empty() {
        return Err(ProjectionError::Mapping(format!(
            "{} {} is missing {}",
            resource.as_str(),
            key,
            missing.join(", ")
        )));
    }
    let mut values = Vec::with_capacity(resource.columns().len());
    values.push(Value::Text(Some(key.to_string())));
    for column in resource.columns().iter().skip(1) {
        let value = payload
            .get(payload_name(column))
            .unwrap_or(&JsonValue::Null);
        values.push(map_value(resource, column, value)?);
    }
    Ok(ProjectionRow { values })
}

/// The wire name differs from the column name only for the task ordering field.
fn payload_name(column: &str) -> &str {
    if column == "display_order" {
        "order"
    } else {
        column
    }
}

/// Convert one JSON field to the bind its column needs.
fn map_value(
    resource: RankingResource,
    column: &str,
    value: &JsonValue,
) -> Result<Value, ProjectionError> {
    if value.is_null() {
        if column == "contest_id" && resource == RankingResource::Hidden {
            return Err(ProjectionError::Mapping(format!(
                "{column} cannot be null for hidden"
            )));
        }
        return Ok(null_value(column));
    }
    let wrong_type = || ProjectionError::Mapping(format!("{column} has the wrong JSON type"));
    match kind(column) {
        Kind::Text => value
            .as_str()
            .map(|text| Value::Text(Some(text.to_string())))
            .ok_or_else(wrong_type),
        Kind::Int => value
            .as_i64()
            .and_then(|number| i32::try_from(number).ok())
            .map(|number| Value::Int(Some(number)))
            .ok_or_else(wrong_type),
        Kind::Float => value
            .as_f64()
            .map(|number| Value::Float(Some(number)))
            .ok_or_else(wrong_type),
        Kind::Bool => value
            .as_bool()
            .map(|flag| Value::Bool(Some(flag)))
            .ok_or_else(wrong_type),
        Kind::Json => Ok(Value::Json(Some(value.clone()))),
    }
}

/// A typed SQL NULL for a nullable column.
fn null_value(column: &str) -> Value {
    match kind(column) {
        Kind::Text => Value::Text(None),
        Kind::Int => Value::Int(None),
        Kind::Float => Value::Float(None),
        Kind::Bool => Value::Bool(None),
        Kind::Json => Value::Json(None),
    }
}

enum Kind {
    Text,
    Int,
    Float,
    Bool,
    Json,
}

/// The bind type a production column takes, decided once for the whole module.
fn kind(column: &str) -> Kind {
    match column {
        "begin" | "end" | "score_precision" | "contest_id" | "time" | "display_order" => Kind::Int,
        "max_score" | "score" => Kind::Float,
        "token" => Kind::Bool,
        "extra" | "extra_headers" => Kind::Json,
        _ => Kind::Text,
    }
}
