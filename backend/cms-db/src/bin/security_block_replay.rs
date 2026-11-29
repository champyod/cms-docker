//! Replay the login-ledger scenario through the cms-db public API.
//!
//! The URL is explicit and scratch-only; `DATABASE_URL` is never a fallback.
//! Output is one canonical JSON document for the Python comparator.

#[path = "replay/mod.rs"]
mod replay;

use std::env;
use std::fs;

use sqlx::postgres::PgConnection;
use sqlx::Connection;

use std::error::Error;

use replay::ReplayError;

fn main() {
    if let Err(error) = run() {
        eprintln!("security_block_replay: {error}");
        let mut source: Option<&(dyn std::error::Error + 'static)> = error.source();
        while let Some(cause) = source {
            eprintln!("  caused by: {cause}");
            source = cause.source();
        }
        std::process::exit(2);
    }
}

fn run() -> Result<(), ReplayError> {
    let url = env::var(replay::URL_ENV).map_err(|_| {
        ReplayError::Env(format!(
            "{} is required; DATABASE_URL is never a fallback",
            replay::URL_ENV
        ))
    })?;
    replay::validate_url(&url)?;
    let path = env::args()
        .nth(1)
        .ok_or_else(|| ReplayError::Env("a scenario path is required".to_owned()))?;
    let raw = fs::read_to_string(&path)?;
    let scenario = replay::Scenario::parse(&raw)?;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let document = runtime.block_on(async {
        let mut connection = PgConnection::connect(&url)
            .await
            .map_err(ReplayError::Connect)?;
        scenario.run(&mut connection).await
    })?;
    println!("{document}");
    Ok(())
}
