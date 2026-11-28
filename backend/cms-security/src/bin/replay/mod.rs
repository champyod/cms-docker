//! The scenario interpreter shared by the dev-only parity binary.

mod extra;
mod steps;

use cms_security::{build_backend, CounterStorage, LoginFailureCounters};
use redis::aio::MultiplexedConnection;
use redis::cmd;
use serde_json::{json, Value};

use extra::{degraded_step, refusal_step};
use steps::{counter_step, raw_step, store_step};

/// A named failure of the replay tool; never carries a URL or a secret.
#[derive(Debug, thiserror::Error)]
pub enum ReplayError {
    /// The command line did not name exactly one scenario.
    #[error("usage: cms-security-replay <scenario.json>")]
    Usage,
    /// The test URL was missing, malformed, unreachable or not disposable.
    #[error("CMS_REDIS_TEST_URL must name a reachable disposable loopback Redis database")]
    TestUrl,
    /// The scenario could not be read or did not match its schema.
    #[error("the scenario is unreadable or has an unknown schema")]
    Scenario,
    /// A Redis command failed.
    #[error("a redis command failed")]
    Redis,
    /// A step lacked the facts its operation needs.
    #[error("a scenario step is malformed")]
    Step,
    /// The step at this position could not be executed.
    #[error("scenario step {index} could not be executed")]
    StepAt { index: usize },
    /// A store operation failed.
    #[error("a login-security store operation failed")]
    Storage,
}

fn load_scenario() -> Result<Value, ReplayError> {
    let mut args = std::env::args().skip(1);
    let path = args.next().ok_or(ReplayError::Usage)?;
    if args.next().is_some() {
        return Err(ReplayError::Usage);
    }
    let text = std::fs::read_to_string(path).map_err(|_| ReplayError::Scenario)?;
    let scenario: Value = serde_json::from_str(&text).map_err(|_| ReplayError::Scenario)?;
    if scenario["schema"] != json!("login-security-replay-v1") {
        return Err(ReplayError::Scenario);
    }
    Ok(scenario)
}

/// Run the scenario and return one canonical JSON document.
pub async fn run() -> Result<String, ReplayError> {
    let scenario = load_scenario()?;
    let url = std::env::var("CMS_REDIS_TEST_URL").map_err(|_| ReplayError::TestUrl)?;
    let config = cms_security::disposable_redis_config(&url).map_err(|_| ReplayError::TestUrl)?;
    let selection = build_backend(&config).await;
    if selection.degraded {
        return Err(ReplayError::TestUrl);
    }
    let storage = selection.storage;
    let client = redis::Client::open(url).map_err(|_| ReplayError::TestUrl)?;
    let mut connection = client
        .get_multiplexed_async_connection()
        .await
        .map_err(|_| ReplayError::TestUrl)?;
    cmd("FLUSHDB")
        .query_async::<()>(&mut connection)
        .await
        .map_err(|_| ReplayError::Redis)?;
    let counters = LoginFailureCounters::new(storage.clone(), false);
    let mut output = Vec::new();
    for (index, step) in scenario["steps"]
        .as_array()
        .ok_or(ReplayError::Scenario)?
        .iter()
        .enumerate()
    {
        let result = execute(&counters, &storage, &mut connection, step)
            .await
            .map_err(|_| ReplayError::StepAt { index: index + 1 })?;
        output.push(json!({"step": index + 1, "op": step["op"], "result": result}));
    }
    Ok(json!({"schema": "login-security-replay-v1", "steps": output}).to_string())
}

async fn execute(
    counters: &LoginFailureCounters,
    storage: &CounterStorage,
    connection: &mut MultiplexedConnection,
    step: &Value,
) -> Result<Value, ReplayError> {
    match steps::text(step, "op")? {
        "set_ban_threshold" => {
            let value = step["value"].as_u64().ok_or(ReplayError::Step)?;
            counters.set_ban_threshold(value);
            Ok(json!({"threshold": counters.ban_threshold()}))
        }
        "record_failure" | "clear_for" | "record_success" | "clear" | "count" | "is_limited"
        | "retry_after" | "keys" => counter_step(counters, step).await,
        "write" | "read" | "attempts" => store_step(storage, step).await,
        "seed_foreign" | "seed_no_expiry" | "foreign" => raw_step(connection, step).await,
        "degraded" => degraded_step().await,
        "loopback" => extra::loopback_step(step),
        "refusal" => refusal_step(step),
        _ => Err(ReplayError::Step),
    }
}
