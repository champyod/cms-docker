//! Snapshot-prune plans: which owners and which retained keys a full push names.

use super::{ProjectionError, RankingResource};
use sqlx::types::JsonValue;
use std::collections::BTreeMap;

/// An owner scope: a contest name for tasks, a contest id for hidden rows.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub enum Scope {
    /// A contest's encoded name.
    Text(String),
    /// A contest's numeric id.
    Id(i32),
}

impl Scope {
    /// The text a task scope must carry.
    pub fn as_text(&self) -> Result<&str, ProjectionError> {
        match self {
            Self::Text(value) => Ok(value.as_str()),
            Self::Id(_) => Err(ProjectionError::Mapping("task scope must be text".into())),
        }
    }

    /// The id a hidden scope must carry.
    pub fn as_id(&self) -> Result<i32, ProjectionError> {
        match self {
            Self::Id(value) => Ok(*value),
            Self::Text(_) => Err(ProjectionError::Mapping(
                "hidden scope must be an id".into(),
            )),
        }
    }
}

/// The sorted scopes to delete within and the sorted keys to keep.
#[derive(Debug, PartialEq, Eq)]
pub struct ProjectionPrune {
    /// Owners named by the payloads or by the caller.
    pub scopes: Vec<Scope>,
    /// Keys the push still carries.
    pub keys: Vec<String>,
}

/// Build a prune plan, or answer `None` for an upsert-only resource.
pub fn snapshot_prune(
    resource: RankingResource,
    payloads: &BTreeMap<String, JsonValue>,
    explicit: &[Scope],
) -> Result<Option<ProjectionPrune>, ProjectionError> {
    let Some(field) = resource.scope_field() else {
        return Ok(None);
    };
    let mut scopes = Vec::new();
    for payload in payloads.values() {
        if let Some(scope) = scope_of(field, payload)? {
            scopes.push(scope);
        }
    }
    scopes.extend_from_slice(explicit);
    scopes.sort_unstable();
    scopes.dedup();
    if scopes.is_empty() {
        return Ok(None);
    }
    Ok(Some(ProjectionPrune {
        scopes,
        keys: payloads.keys().cloned().collect(),
    }))
}

/// The owner one payload names, if it names one at all.
fn scope_of(field: &str, payload: &JsonValue) -> Result<Option<Scope>, ProjectionError> {
    match payload.get(field) {
        None | Some(JsonValue::Null) => Ok(None),
        Some(JsonValue::String(name)) if field == "contest" => Ok(Some(Scope::Text(name.clone()))),
        Some(JsonValue::Number(number)) if field == "contest_id" => number
            .as_i64()
            .and_then(|id| i32::try_from(id).ok())
            .map(Scope::Id)
            .map(Some)
            .ok_or_else(|| ProjectionError::Mapping("contest_id is out of range".into())),
        Some(_) => Err(ProjectionError::Mapping(format!(
            "{field} has the wrong JSON type"
        ))),
    }
}
