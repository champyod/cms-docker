use std::io::Write;
use std::net::TcpStream;
use std::time::Duration;

use serde_json::Value;

use crate::frame::{FrameError, Request, decode_response, encode_request, read_frame};

/// The Python client reconnects with `min(30s, 0.5s * 2^(n-1))` and, after three capped waits,
/// probes at 120s. The same schedule is kept here so a Rust client cannot out-hammer a peer.
pub const RETRY_BASE: Duration = Duration::from_millis(500);
pub const RETRY_MAX_INTERVAL: Duration = Duration::from_secs(30);
pub const BREAKER_CAPPED_WAITS: u32 = 3;
pub const BREAKER_COOLDOWN: Duration = Duration::from_secs(120);

pub type ConnectHook = Box<dyn Fn()>;
pub type DisconnectHook = Box<dyn Fn(&str)>;

#[derive(Debug, PartialEq, Eq)]
pub enum ClientError {
    Disconnected,
    Refused(String),
    Frame(FrameError),
}

/// A blocking client for one peer: it reconnects on the next call and reports why a call failed.
pub struct Client {
    address: String,
    secret: Option<String>,
    stream: Option<TcpStream>,
    failures: u32,
    capped_waits: u32,
    next_request_id: u64,
    on_connect: Option<ConnectHook>,
    on_disconnect: Option<DisconnectHook>,
}

impl Client {
    pub fn new(address: impl Into<String>, secret: Option<String>) -> Self {
        Self {
            address: address.into(),
            secret,
            stream: None,
            failures: 0,
            capped_waits: 0,
            next_request_id: 1,
            on_connect: None,
            on_disconnect: None,
        }
    }

    /// Runs when a connection is established, as the Python client's on_connect handlers do.
    pub fn on_connect(mut self, hook: impl Fn() + 'static) -> Self {
        self.on_connect = Some(Box::new(hook));
        self
    }

    /// Runs with the reason when a connection is lost or refused, as on_disconnect handlers do.
    pub fn on_disconnect(mut self, hook: impl Fn(&str) + 'static) -> Self {
        self.on_disconnect = Some(Box::new(hook));
        self
    }

    pub fn is_connected(&self) -> bool {
        self.stream.is_some()
    }

    pub fn failures(&self) -> u32 {
        self.failures
    }

    /// How long to wait before the next attempt, given the failures already seen.
    pub fn retry_delay(&self) -> Duration {
        if self.capped_waits > BREAKER_CAPPED_WAITS {
            return BREAKER_COOLDOWN;
        }
        self.exponential_delay()
    }

    /// One connection attempt; a failure is counted and moves the schedule forward.
    pub fn try_connect(&mut self) -> bool {
        if let Ok(stream) = TcpStream::connect(&self.address) {
            self.stream = Some(stream);
            self.failures = 0;
            self.capped_waits = 0;
            if let Some(hook) = &self.on_connect {
                hook();
            }
            return true;
        }
        self.stream = None;
        self.failures = self.failures.saturating_add(1);
        if self.exponential_delay() >= RETRY_MAX_INTERVAL {
            self.capped_waits = self.capped_waits.saturating_add(1);
        } else {
            self.capped_waits = 0;
        }
        self.notify_disconnect("connect failed");
        false
    }

    pub fn call(&mut self, method: &str, data: Value) -> Result<Value, ClientError> {
        if self.stream.is_none() && !self.try_connect() {
            return Err(ClientError::Disconnected);
        }
        let request = Request {
            id: Value::from(self.next_request_id),
            method: method.to_owned(),
            data,
            secret: self.secret.clone(),
        };
        self.next_request_id = self.next_request_id.saturating_add(1);
        let bytes = encode_request(&request).map_err(ClientError::Frame)?;
        let stream = match self.stream.as_mut() {
            Some(stream) => stream,
            None => return Err(ClientError::Disconnected),
        };
        if stream.write_all(&bytes).is_err() {
            self.stream = None;
            self.notify_disconnect("link dropped");
            return Err(ClientError::Disconnected);
        }
        let frame = match read_frame(stream) {
            Ok(frame) => frame,
            Err(error) => {
                self.stream = None;
                self.notify_disconnect("link dropped");
                return Err(ClientError::Frame(error));
            }
        };
        match decode_response(&frame) {
            Ok(response) => match response.error {
                Some(text) => Err(ClientError::Refused(text)),
                None => Ok(response.data),
            },
            Err(error) => {
                self.stream = None;
                self.notify_disconnect("link dropped");
                Err(ClientError::Frame(error))
            }
        }
    }

    fn notify_disconnect(&self, reason: &str) {
        if let Some(hook) = &self.on_disconnect {
            hook(reason);
        }
    }

    fn exponential_delay(&self) -> Duration {
        let exponent = self.failures.saturating_sub(1).min(10) as i32;
        let seconds =
            (RETRY_BASE.as_secs_f64() * 2f64.powi(exponent)).min(RETRY_MAX_INTERVAL.as_secs_f64());
        Duration::from_secs_f64(seconds)
    }
}
