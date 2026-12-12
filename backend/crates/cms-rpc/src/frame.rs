use std::io::Read;

use serde_json::{Map, Value};

use crate::encode::{encode_string, encode_value};

pub const MAX_MESSAGE_SIZE: usize = 1024 * 1024;
const TERMINATOR: &[u8] = b"\r\n";

#[derive(Debug, PartialEq, Eq)]
pub enum FrameError {
    NotTerminated,
    TooLarge { bytes: usize },
    NotJson { detail: String },
    MissingField { name: &'static str },
    Closed,
}

#[derive(Debug, PartialEq)]
pub struct Request {
    pub id: Value,
    pub method: String,
    pub data: Value,
    pub secret: Option<String>,
}

#[derive(Debug, PartialEq)]
pub struct Response {
    pub id: Value,
    pub data: Value,
    pub error: Option<String>,
}

/// Encodes a request as the Python client sends it, refusing a frame Python would refuse.
pub fn encode_request(request: &Request) -> Result<Vec<u8>, FrameError> {
    let mut body = String::from("{");
    push_pair(&mut body, "__id", &request.id, true);
    push_pair(
        &mut body,
        "__method",
        &Value::String(request.method.clone()),
        false,
    );
    push_pair(&mut body, "__data", &request.data, false);
    if let Some(secret) = &request.secret {
        push_pair(&mut body, "__secret", &Value::String(secret.clone()), false);
    }
    body.push('}');
    seal(body)
}

/// Encodes a response in the order and spacing the Python service emits.
pub fn encode_response(response: &Response) -> Result<Vec<u8>, FrameError> {
    let error = match &response.error {
        Some(text) => Value::String(text.clone()),
        None => Value::Null,
    };
    let mut body = String::from("{");
    push_pair(&mut body, "__id", &response.id, true);
    push_pair(&mut body, "__data", &response.data, false);
    push_pair(&mut body, "__error", &error, false);
    body.push('}');
    seal(body)
}

pub fn decode_request(frame: &[u8]) -> Result<Request, FrameError> {
    let mut map = parse_object(strip_terminator(frame)?)?;
    let id = take_field(&mut map, "__id")?;
    let data = take_field(&mut map, "__data")?;
    let method = take_string(&mut map, "__method")?;
    let secret = match map.remove("__secret") {
        Some(Value::String(text)) => Some(text),
        Some(other) => {
            return Err(FrameError::NotJson {
                detail: format!("__secret is {}, not a string", other),
            });
        }
        None => None,
    };
    Ok(Request {
        id,
        method,
        data,
        secret,
    })
}

pub fn decode_response(frame: &[u8]) -> Result<Response, FrameError> {
    let mut map = parse_object(strip_terminator(frame)?)?;
    let id = take_field(&mut map, "__id")?;
    let data = take_field(&mut map, "__data")?;
    let error = match take_field(&mut map, "__error")? {
        Value::Null => None,
        Value::String(text) => Some(text),
        other => {
            return Err(FrameError::NotJson {
                detail: format!("__error is {other}, neither null nor a string"),
            });
        }
    };
    Ok(Response { id, data, error })
}

fn push_pair(out: &mut String, key: &str, value: &Value, first: bool) {
    if !first {
        out.push_str(", ");
    }
    encode_string(key, out);
    out.push_str(": ");
    encode_value(value, out);
}

fn seal(body: String) -> Result<Vec<u8>, FrameError> {
    let bytes = body.len() + TERMINATOR.len();
    if bytes > MAX_MESSAGE_SIZE {
        return Err(FrameError::TooLarge { bytes });
    }
    let mut frame = body.into_bytes();
    frame.extend_from_slice(TERMINATOR);
    Ok(frame)
}

fn strip_terminator(frame: &[u8]) -> Result<&[u8], FrameError> {
    frame
        .strip_suffix(TERMINATOR)
        .ok_or(FrameError::NotTerminated)
}

fn parse_object(body: &[u8]) -> Result<Map<String, Value>, FrameError> {
    let value: Value = serde_json::from_slice(body).map_err(|error| FrameError::NotJson {
        detail: error.to_string(),
    })?;
    match value {
        Value::Object(map) => Ok(map),
        other => Err(FrameError::NotJson {
            detail: format!("frame is {other}, not a JSON object"),
        }),
    }
}

fn take_field(map: &mut Map<String, Value>, name: &'static str) -> Result<Value, FrameError> {
    map.remove(name).ok_or(FrameError::MissingField { name })
}

fn take_string(map: &mut Map<String, Value>, name: &'static str) -> Result<String, FrameError> {
    match take_field(map, name)? {
        Value::String(text) => Ok(text),
        other => Err(FrameError::NotJson {
            detail: format!("{name} is {other}, not a string"),
        }),
    }
}

/// Reads one CRLF-terminated frame, refusing before the buffer can pass the ceiling.
pub fn read_frame<R: Read>(reader: &mut R) -> Result<Vec<u8>, FrameError> {
    let mut buffer = Vec::with_capacity(1024);
    let mut chunk = [0u8; 4096];
    loop {
        if buffer.ends_with(TERMINATOR) {
            return Ok(buffer);
        }
        if buffer.len() > MAX_MESSAGE_SIZE {
            return Err(FrameError::TooLarge {
                bytes: buffer.len(),
            });
        }
        let read = reader.read(&mut chunk).map_err(|_| FrameError::Closed)?;
        if read == 0 {
            return Err(FrameError::Closed);
        }
        buffer.extend_from_slice(&chunk[..read]);
    }
}
