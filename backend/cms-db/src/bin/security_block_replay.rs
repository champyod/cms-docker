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

fn main() {
    if let Err(message) = run() {
        eprintln!("security_block_replay: {message}");
        std::process::exit(2);
    }
}

fn run() -> Result<(), String> {
    let url = env::var(replay::URL_ENV).map_err(|_| {
        format!(
            "{} is required; DATABASE_URL is never a fallback",
            replay::URL_ENV
        )
    })?;
    replay::validate_url(&url)?;
    let path = env::args()
        .nth(1)
        .ok_or_else(|| "a scenario path is required".to_owned())?;
    let raw = fs::read_to_string(&path).map_err(|_| "the scenario could not be read".to_owned())?;
    let scenario = replay::Scenario::parse(&raw)?;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| "the replay runtime could not be built".to_owned())?;
    let document = runtime.block_on(async {
        let mut connection = PgConnection::connect(&url)
            .await
            .map_err(|_| "the scratch database refused a connection".to_owned())?;
        scenario.run(&mut connection).await
    })?;
    println!("{document}");
    Ok(())
}
