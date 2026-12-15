use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use cms_rpc::Server;
use serde_json::{Value, json};

use crate::config::ServiceConfig;

pub const BACKDOOR_DISABLED: &str = "Backdoor RPC is disabled.";

/// The six RPCs every CMS service inherits, whatever its own business: `echo`, `quit` with its
/// `fatal` flag, `start_backdoor`, `stop_backdoor`, `search_operations_not_done`, `queue_status`.
pub struct BaseRpcs {
    config: ServiceConfig,
    shutting_down: Arc<AtomicBool>,
    fatal: Arc<AtomicBool>,
}

impl BaseRpcs {
    pub fn new(
        config: ServiceConfig,
        shutting_down: Arc<AtomicBool>,
        fatal: Arc<AtomicBool>,
    ) -> Self {
        Self {
            config,
            shutting_down,
            fatal,
        }
    }

    pub fn register(self, server: Server) -> Server {
        let base = Arc::new(self);
        let (echo, quit, start, stop, search, queue) = (
            Arc::clone(&base),
            Arc::clone(&base),
            Arc::clone(&base),
            Arc::clone(&base),
            Arc::clone(&base),
            Arc::clone(&base),
        );
        server
            .with_method("echo", move |data| echo.echo(data))
            .with_method("quit", move |data| quit.quit(data))
            .with_method("start_backdoor", move |data| start.start_backdoor(data))
            .with_method("stop_backdoor", move |data| stop.stop_backdoor(data))
            .with_method("search_operations_not_done", move |data| {
                search.search_operations_not_done(data)
            })
            .with_method("queue_status", move |data| queue.queue_status(data))
    }

    pub fn echo(&self, data: Value) -> Result<Value, String> {
        match data.get("string") {
            Some(text) => Ok(text.clone()),
            None => Err("echo requires a string".to_owned()),
        }
    }

    pub fn quit(&self, data: Value) -> Result<Value, String> {
        let reason = data
            .get("reason")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let fatal = data.get("fatal").and_then(Value::as_bool).unwrap_or(false);
        self.fatal.store(fatal, Ordering::SeqCst);
        self.shutting_down.store(true, Ordering::SeqCst);
        Ok(json!({"reason": reason, "fatal": fatal}))
    }

    pub fn start_backdoor(&self, _data: Value) -> Result<Value, String> {
        self.backdoor_gate("start_backdoor")
    }

    pub fn stop_backdoor(&self, _data: Value) -> Result<Value, String> {
        self.backdoor_gate("stop_backdoor")
    }

    pub fn search_operations_not_done(&self, _data: Value) -> Result<Value, String> {
        Ok(Value::Null)
    }

    pub fn queue_status(&self, _data: Value) -> Result<Value, String> {
        Ok(Value::Array(vec![json!([]); self.config.executor_count]))
    }

    pub fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::SeqCst)
    }

    pub fn is_fatal(&self) -> bool {
        self.fatal.load(Ordering::SeqCst)
    }

    fn backdoor_gate(&self, method: &str) -> Result<Value, String> {
        if !self.config.allow_backdoor {
            return Err(BACKDOOR_DISABLED.to_owned());
        }
        Err(format!(
            "{method} is allowed but the skeleton opens no backdoor socket yet"
        ))
    }
}
