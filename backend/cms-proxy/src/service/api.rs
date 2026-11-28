//! The synchronous RPC table over the serialized proxy service.
//!
//! `echo` and `quit` come from `cms_svc::service` first, as they do for every
//! Rust service. The four following entries are the direct `ProxyService`
//! methods; `search_operations_not_done` asks the sweeper for an early pass.

use cms_db::SubmissionId;
use cms_proto::Method;
use serde_json::Value;

use super::core::ProxyService;

const REINITIALIZE_METHOD: &str = "reinitialize";
const SUBMISSION_SCORED_METHOD: &str = "submission_scored";
const SUBMISSION_TOKENED_METHOD: &str = "submission_tokened";
const DATASET_UPDATED_METHOD: &str = "dataset_updated";
const SEARCH_METHOD: &str = "search_operations_not_done";
const SUBMISSION_ID_ARGUMENT: &str = "submission_id";
const TASK_ID_ARGUMENT: &str = "task_id";

impl ProxyService {
    /// The methods this service answers, with the base methods first.
    #[must_use]
    pub fn methods() -> Vec<Method<Self>> {
        let mut methods = cms_svc::service::methods::<Self>();
        methods.push(Method {
            name: REINITIALIZE_METHOD,
            is_callable: true,
            handler: reinitialize,
        });
        methods.push(Method {
            name: SUBMISSION_SCORED_METHOD,
            is_callable: true,
            handler: submission_scored,
        });
        methods.push(Method {
            name: SUBMISSION_TOKENED_METHOD,
            is_callable: true,
            handler: submission_tokened,
        });
        methods.push(Method {
            name: DATASET_UPDATED_METHOD,
            is_callable: true,
            handler: dataset_updated,
        });
        methods.push(Method {
            name: SEARCH_METHOD,
            is_callable: true,
            handler: search_operations_not_done,
        });
        methods
    }
}

fn reinitialize(_data: &Value, service: &ProxyService) -> Result<Value, String> {
    service.reinitialize().map_err(|error| error.to_string())?;
    Ok(Value::Null)
}

fn submission_scored(data: &Value, service: &ProxyService) -> Result<Value, String> {
    let submission_id = parse_id(data, SUBMISSION_ID_ARGUMENT, SUBMISSION_SCORED_METHOD)?;
    service
        .submission_scored(SubmissionId(submission_id))
        .map_err(|error| error.to_string())?;
    Ok(Value::Null)
}

fn submission_tokened(data: &Value, service: &ProxyService) -> Result<Value, String> {
    let submission_id = parse_id(data, SUBMISSION_ID_ARGUMENT, SUBMISSION_TOKENED_METHOD)?;
    service
        .submission_tokened(SubmissionId(submission_id))
        .map_err(|error| error.to_string())?;
    Ok(Value::Null)
}

fn dataset_updated(data: &Value, service: &ProxyService) -> Result<Value, String> {
    let task_id = parse_id(data, TASK_ID_ARGUMENT, DATASET_UPDATED_METHOD)?;
    service
        .dataset_updated(task_id)
        .map_err(|error| error.to_string())?;
    Ok(Value::Null)
}

fn search_operations_not_done(_data: &Value, service: &ProxyService) -> Result<Value, String> {
    service.request_sweep();
    Ok(Value::Null)
}

fn parse_id(data: &Value, argument: &str, method: &str) -> Result<i32, String> {
    data.get(argument)
        .and_then(Value::as_i64)
        .and_then(|value| i32::try_from(value).ok())
        .ok_or_else(|| format!("{method}() requires an integer `{argument}`"))
}
