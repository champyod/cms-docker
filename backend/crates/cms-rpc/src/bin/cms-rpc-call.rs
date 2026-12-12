//! Calls one RPC method on a schedule and reports every attempt with its timestamp, so a restart
//! can be measured from the outside. The secret comes from `CMS_RPC_SECRET`.

use std::env;
use std::time::{Duration, Instant};

use cms_rpc::{Client, ClientError};
use serde_json::json;

fn main() {
    let address = env::args().nth(1).unwrap_or_else(|| {
        eprintln!("cms-rpc-call <address> [interval-ms] [duration-ms]");
        std::process::exit(2);
    });
    let interval = Duration::from_millis(
        env::args()
            .nth(2)
            .and_then(|value| value.parse().ok())
            .unwrap_or(200),
    );
    let duration = Duration::from_millis(
        env::args()
            .nth(3)
            .and_then(|value| value.parse().ok())
            .unwrap_or(6000),
    );
    let secret = match env::var("CMS_RPC_SECRET") {
        Ok(value) if !value.is_empty() => Some(value),
        _ => None,
    };
    let mut client = Client::new(address, secret);
    let start = Instant::now();
    while start.elapsed() < duration {
        let now = start.elapsed().as_millis();
        match client.call("echo", json!({"string": "hello"})) {
            Ok(data) => println!("t={now} call ok {data}"),
            Err(ClientError::Refused(text)) => println!("t={now} call refused {text}"),
            Err(ClientError::Disconnected) => {
                let delay = client.retry_delay();
                println!(
                    "t={now} call failed disconnected failures={} next_in_ms={}",
                    client.failures(),
                    delay.as_millis()
                );
                std::thread::sleep(delay);
            }
            Err(error) => println!("t={now} call failed {error:?}"),
        }
        std::thread::sleep(interval);
    }
}
