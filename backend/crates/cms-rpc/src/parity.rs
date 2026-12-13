//! The method-parity corpus: a Rust LogService peer plus a replay driver.
//!
//! The peer answers the measured method list of the spec (four RPCs inherited from
//! `src/cms/io/service.py`, two from `src/cms/service/LogService.py`), so every captured request
//! can be sent over a socket and its reply compared byte for byte with what Python answered.

mod peer;

use std::fs;
use std::io::Write;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::Path;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use serde_json::Value;

use crate::frame::read_frame;
use crate::server::Server;

pub use peer::{BACKDOOR_DISABLED, LAST_MESSAGES_COUNT, Peer};

const ACCEPT_POLL: Duration = Duration::from_millis(50);

/// One captured request and the reply the Python service sent for it.
pub struct CapturedFrame {
    pub name: String,
    pub request: Vec<u8>,
    pub response: Vec<u8>,
}

pub struct Corpus {
    pub secret: String,
    pub frames: Vec<CapturedFrame>,
}

impl Corpus {
    pub fn read(dir: &Path) -> Result<Self, String> {
        let manifest = fs::read_to_string(dir.join("captures.json"))
            .map_err(|error| format!("cannot read {}: {error}", dir.display()))?;
        let manifest: Value = serde_json::from_str(&manifest)
            .map_err(|error| format!("captures.json is not JSON: {error}"))?;
        let secret = manifest
            .get("secret_value")
            .and_then(Value::as_str)
            .ok_or("captures.json carries no secret_value")?
            .to_owned();
        let entries = manifest
            .get("frames")
            .and_then(Value::as_array)
            .ok_or("captures.json carries no frames")?;
        let mut frames = Vec::with_capacity(entries.len());
        for entry in entries {
            let name = entry
                .get("name")
                .and_then(Value::as_str)
                .ok_or("a frame carries no name")?;
            let request = read_member(dir, entry, "request", name)?;
            let response = read_member(dir, entry, "response", name)?;
            frames.push(CapturedFrame {
                name: name.to_owned(),
                request,
                response,
            });
        }
        if frames.is_empty() {
            return Err("captures.json lists no frames".to_owned());
        }
        Ok(Self { secret, frames })
    }
}

fn read_member(dir: &Path, entry: &Value, field: &str, name: &str) -> Result<Vec<u8>, String> {
    let file = entry
        .get(field)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("frame {name} carries no {field}"))?;
    fs::read(dir.join(file)).map_err(|error| format!("cannot read {file}: {error}"))
}

pub struct Outcome {
    pub name: String,
    pub equal: bool,
    pub expected: Vec<u8>,
    pub actual: Vec<u8>,
}

/// Serves the peer on an ephemeral loopback port and replays every captured frame in manifest
/// order over a socket, so the bytes compared are the ones the wire carries.
pub fn replay(corpus: &Corpus) -> Result<Vec<Outcome>, String> {
    let peer = Arc::new(Peer::new());
    let server = Peer::register(&peer, Server::new(Some(corpus.secret.clone())));
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|error| format!("cannot bind the peer: {error}"))?;
    let address = listener
        .local_addr()
        .map_err(|error| format!("cannot read the peer address: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("cannot poll the listener: {error}"))?;
    let serving = Arc::clone(&peer);
    let handle = thread::spawn(move || serve(&server, &listener, &serving));
    let mut outcomes = Vec::with_capacity(corpus.frames.len());
    for frame in &corpus.frames {
        outcomes.push(exchange(address, frame)?);
    }
    peer.set_shutting_down();
    handle
        .join()
        .map_err(|_| "the peer thread panicked".to_owned())?
        .map_err(|error| format!("the peer failed: {error}"))?;
    Ok(outcomes)
}

fn serve(server: &Server, listener: &TcpListener, peer: &Peer) -> std::io::Result<()> {
    while !peer.is_shutting_down() {
        match listener.accept() {
            Ok((stream, _)) => {
                stream.set_nonblocking(false)?;
                server.handle_connection(stream, &|_line: &str| {})?;
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(ACCEPT_POLL);
            }
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

fn exchange(address: SocketAddr, frame: &CapturedFrame) -> Result<Outcome, String> {
    let mut stream = TcpStream::connect(address)
        .map_err(|error| format!("frame {} cannot connect: {error}", frame.name))?;
    stream
        .write_all(&frame.request)
        .map_err(|error| format!("frame {} cannot be sent: {error}", frame.name))?;
    let actual = read_frame(&mut stream).unwrap_or_default();
    let equal = actual == frame.response;
    Ok(Outcome {
        name: frame.name.clone(),
        equal,
        expected: frame.response.clone(),
        actual,
    })
}
