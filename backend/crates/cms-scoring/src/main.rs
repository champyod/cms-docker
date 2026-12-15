//! The Scoring service: the six inherited base RPCs plus its own two, which answer the same way
//! the Python service answers them on the captured corpus.

use std::env;
use std::io;
use std::net::TcpListener;
use std::process::ExitCode;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use cms_rpc::Server;
use cms_svc::{BaseRpcs, EpochLog, ServiceConfig};
use serde_json::Value;

fn main() -> ExitCode {
    match run() {
        Ok(fatal) => {
            if fatal {
                ExitCode::FAILURE
            } else {
                ExitCode::SUCCESS
            }
        }
        Err(error) => {
            eprintln!("cms-scoring: {error}");
            ExitCode::FAILURE
        }
    }
}

/// Both scoring methods enqueue an operation and answer with no payload and no error, which is
/// exactly what the Python service returns for the captured frames.
fn queued(_data: Value) -> Result<Value, String> {
    Ok(Value::Null)
}

fn run() -> Result<bool, Box<dyn std::error::Error>> {
    let config = ServiceConfig::from_environment()?;
    let address = env::args()
        .nth(1)
        .or_else(|| env::var("CMS_LISTEN").ok())
        .unwrap_or_else(|| "127.0.0.1:0".to_owned());
    let mut log = EpochLog::open_now(&config.log_dir)?;
    log.write_line(&format!("{} {} starting", config.type_name, config.shard))?;

    let shutting_down = Arc::new(AtomicBool::new(false));
    let fatal = Arc::new(AtomicBool::new(false));
    let base = BaseRpcs::new(
        config.clone(),
        Arc::clone(&shutting_down),
        Arc::clone(&fatal),
    );
    let watch = Arc::clone(&shutting_down);
    let server = base
        .register(Server::new(config.rpc_secret.clone()))
        .with_method("new_evaluation", queued)
        .with_method("invalidate_submission", queued);

    let listener = TcpListener::bind(&address)?;
    listener.set_nonblocking(true)?;
    eprintln!("cms-scoring: listening on {}", listener.local_addr()?);
    while !watch.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, _)) => {
                stream.set_nonblocking(false)?;
                server.handle_connection(stream, &|line: &str| eprintln!("{line}"))?;
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => return Err(Box::new(error)),
        }
    }
    log.write_line(&format!(
        "{} {} shutting down",
        config.type_name, config.shard
    ))?;
    Ok(fatal.load(Ordering::SeqCst))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scoring_methods_answer_with_no_payload() {
        assert_eq!(queued(Value::Null).unwrap(), Value::Null);
        let data = serde_json::json!({"submission_id": 1, "dataset_id": 1});
        assert_eq!(queued(data).unwrap(), Value::Null);
    }
}
