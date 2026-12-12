//! A probe server for the RPC layer: one `echo` method, the captured refusal texts, logs to stderr.
//! The secret comes from `CMS_RPC_SECRET`; an unset or empty value makes every call fail closed.

use std::env;
use std::net::TcpListener;

use cms_rpc::{Method, Server};
use serde_json::Value;

fn echo(data: Value) -> Result<Value, String> {
    match data.get("string") {
        Some(text) => Ok(text.clone()),
        None => Err("echo requires a string".to_owned()),
    }
}

fn main() -> std::io::Result<()> {
    let address = env::args()
        .nth(1)
        .unwrap_or_else(|| "127.0.0.1:0".to_owned());
    let secret = match env::var("CMS_RPC_SECRET") {
        Ok(value) if !value.is_empty() => Some(value),
        _ => None,
    };
    let listener = TcpListener::bind(&address)?;
    let local = listener.local_addr()?;
    eprintln!("listening on {local}");
    let server = Server::new(secret).with_method("echo", echo as Method);
    server.serve(listener, &|line: &str| eprintln!("{line}"))
}
