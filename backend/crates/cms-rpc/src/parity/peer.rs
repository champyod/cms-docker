//! The LogService side of the method-parity corpus: the measured method list with the rules the
//! Python service applies in `src/cms/io/service.py` and `src/cms/service/LogService.py`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde_json::{Map, Value};

use crate::server::Server;

pub const BACKDOOR_DISABLED: &str = "Backdoor RPC is disabled.";
pub const LAST_MESSAGES_COUNT: usize = 100;
const WARNING_LEVEL: i64 = 30;
const OWN_COORD: (&str, i64) = ("LogService", 0);
const LOCK_FAILED: &str = "the last messages lock is poisoned";

/// A LogService shard 0 with only the state its RPCs touch: the deque `last_messages` returns.
pub struct Peer {
    shutting_down: AtomicBool,
    fatal: AtomicBool,
    last_messages: Mutex<Vec<Value>>,
}

impl Default for Peer {
    fn default() -> Self {
        Self::new()
    }
}

impl Peer {
    pub fn new() -> Self {
        Self {
            shutting_down: AtomicBool::new(false),
            fatal: AtomicBool::new(false),
            last_messages: Mutex::new(Vec::new()),
        }
    }

    pub fn register(peer: &Arc<Self>, server: Server) -> Server {
        let echo = Arc::clone(peer);
        let quit = Arc::clone(peer);
        let start = Arc::clone(peer);
        let stop = Arc::clone(peer);
        let log = Arc::clone(peer);
        let last = Arc::clone(peer);
        server
            .with_method("echo", move |data| echo.echo(data))
            .with_method("quit", move |data| quit.quit(data))
            .with_method("start_backdoor", move |data| start.start_backdoor(data))
            .with_method("stop_backdoor", move |data| stop.stop_backdoor(data))
            .with_method("Log", move |data| log.log(data))
            .with_method("last_messages", move |data| last.last_messages(data))
    }

    pub fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::SeqCst)
    }

    pub fn is_fatal(&self) -> bool {
        self.fatal.load(Ordering::SeqCst)
    }

    pub fn set_shutting_down(&self) {
        self.shutting_down.store(true, Ordering::SeqCst);
    }

    pub fn echo(&self, data: Value) -> Result<Value, String> {
        match data.get("string") {
            Some(text) => Ok(text.clone()),
            None => Err("echo requires a string".to_owned()),
        }
    }

    pub fn quit(&self, data: Value) -> Result<Value, String> {
        let fatal = data.get("fatal").and_then(Value::as_bool).unwrap_or(false);
        self.fatal.store(fatal, Ordering::SeqCst);
        self.set_shutting_down();
        Ok(Value::Null)
    }

    pub fn start_backdoor(&self, _data: Value) -> Result<Value, String> {
        Err(BACKDOOR_DISABLED.to_owned())
    }

    pub fn stop_backdoor(&self, _data: Value) -> Result<Value, String> {
        Err(BACKDOOR_DISABLED.to_owned())
    }

    /// Rebuilds the summary `LogService.Log` keeps for WARNING and above: the handlers run the
    /// service filter first, which fills in coords when the caller sent none, and only then is
    /// the record appended to the deque.
    pub fn log(&self, data: Value) -> Result<Value, String> {
        let levelno = data.get("levelno").and_then(Value::as_i64).unwrap_or(0);
        if levelno < WARNING_LEVEL {
            return Ok(Value::Null);
        }
        let summary = summary(&data);
        let mut entries = self
            .last_messages
            .lock()
            .map_err(|_| LOCK_FAILED.to_owned())?;
        if entries.len() >= LAST_MESSAGES_COUNT {
            entries.remove(0);
        }
        entries.push(summary);
        Ok(Value::Null)
    }

    pub fn last_messages(&self, _data: Value) -> Result<Value, String> {
        let entries = self
            .last_messages
            .lock()
            .map_err(|_| LOCK_FAILED.to_owned())?;
        Ok(Value::Array(entries.clone()))
    }
}

fn summary(record: &Value) -> Value {
    let mut map = Map::new();
    map.insert("message".to_owned(), string_or(record, "msg"));
    map.insert("coord".to_owned(), Value::String(coord(record)));
    map.insert("operation".to_owned(), string_or(record, "operation"));
    map.insert(
        "severity".to_owned(),
        record.get("levelname").cloned().unwrap_or(Value::Null),
    );
    map.insert(
        "timestamp".to_owned(),
        record.get("created").cloned().unwrap_or(Value::Null),
    );
    map.insert(
        "exc_text".to_owned(),
        record.get("exc_text").cloned().unwrap_or(Value::Null),
    );
    Value::Object(map)
}

fn string_or(record: &Value, field: &str) -> Value {
    record
        .get(field)
        .cloned()
        .unwrap_or(Value::String(String::new()))
}

fn coord(record: &Value) -> String {
    match (record.get("service_name"), record.get("service_shard")) {
        (Some(name), Some(shard)) => format!("{},{}", text(name), text(shard)),
        _ => format!("{},{}", OWN_COORD.0, OWN_COORD.1),
    }
}

fn text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}
