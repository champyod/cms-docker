use std::io::Write;
use std::net::{TcpListener, TcpStream};

use serde_json::Value;

use crate::frame::{FrameError, Request, Response, decode_request, encode_response, read_frame};

pub const AUTH_FAILURE: &str = "RPC authentication failed.";
pub const AUTH_REFUSAL_LOG: &str = "refused a call: wrong or missing secret";
pub const MISSING_FIELDS_LOG: &str = "Request is missing some fields, ignoring.";
pub const OVERSIZE_LOG: &str = "The client sent a message larger than the maximum message size.";

pub type Method = Box<dyn Fn(Value) -> Result<Value, String> + Send + Sync>;

/// A blocking RPC server: the secret is checked before dispatch, and an unset secret refuses every call.
pub struct Server {
    methods: Vec<(&'static str, Method)>,
    secret: Option<String>,
}

impl Server {
    pub fn new(secret: Option<String>) -> Self {
        Self {
            methods: Vec::new(),
            secret,
        }
    }

    pub fn with_method(
        mut self,
        name: &'static str,
        method: impl Fn(Value) -> Result<Value, String> + Send + Sync + 'static,
    ) -> Self {
        self.methods.push((name, Box::new(method)));
        self
    }

    pub fn serve(&self, listener: TcpListener, log: &dyn Fn(&str)) -> std::io::Result<()> {
        for stream in listener.incoming() {
            self.handle_connection(stream?, log)?;
        }
        Ok(())
    }

    pub fn handle_connection(
        &self,
        mut stream: TcpStream,
        log: &dyn Fn(&str),
    ) -> std::io::Result<()> {
        match read_frame(&mut stream) {
            Ok(frame) => self.answer(&frame, &mut stream, log),
            Err(FrameError::TooLarge { .. }) => {
                log(OVERSIZE_LOG);
                Ok(())
            }
            Err(_) => Ok(()),
        }
    }

    pub fn respond(&self, request: &Request) -> Response {
        if !self.authenticated(request.secret.as_deref()) {
            return Response {
                id: request.id.clone(),
                data: Value::Null,
                error: Some(AUTH_FAILURE.to_owned()),
            };
        }
        let (data, error) = match self.call(&request.method, &request.data) {
            Ok(data) => (data, None),
            Err(text) => (Value::Null, Some(text)),
        };
        Response {
            id: request.id.clone(),
            data,
            error,
        }
    }

    fn answer(
        &self,
        frame: &[u8],
        stream: &mut TcpStream,
        log: &dyn Fn(&str),
    ) -> std::io::Result<()> {
        let request = match decode_request(frame) {
            Ok(request) => request,
            Err(FrameError::NotTerminated) => return Ok(()),
            Err(FrameError::TooLarge { .. }) => {
                log(OVERSIZE_LOG);
                return Ok(());
            }
            Err(_) => {
                log(MISSING_FIELDS_LOG);
                return Ok(());
            }
        };
        let response = self.respond(&request);
        if response.error.as_deref() == Some(AUTH_FAILURE) {
            log(AUTH_REFUSAL_LOG);
        }
        let bytes = encode_response(&response).map_err(|error| {
            std::io::Error::other(format!("response does not encode: {error:?}"))
        })?;
        stream.write_all(&bytes)
    }

    fn authenticated(&self, presented: Option<&str>) -> bool {
        match (&self.secret, presented) {
            (None, _) => false,
            (Some(expected), Some(actual)) => secret_matches(expected, actual),
            (Some(_), None) => false,
        }
    }

    fn call(&self, method: &str, data: &Value) -> Result<Value, String> {
        match self.methods.iter().find(|(name, _)| *name == method) {
            Some((_, call)) => call(data.clone()),
            None => Err(format!("Method {method} doesn't exist.")),
        }
    }
}

/// Compares without short-circuiting on the first differing byte, so a wrong secret costs the same
/// work as a right one of equal length.
fn secret_matches(expected: &str, presented: &str) -> bool {
    if expected.len() != presented.len() {
        return false;
    }
    let mut difference = 0u8;
    for (a, b) in expected.as_bytes().iter().zip(presented.as_bytes()) {
        difference |= a ^ b;
    }
    difference == 0
}
