//! The CMS RPC frame layer: one JSON object per frame, CRLF terminated, 1 MiB ceiling.
//! The contract is `src/cms/io/rpc.py`; the byte-level evidence is `verify/rpc/captures`.

pub mod client;
pub mod encode;
pub mod frame;
pub mod parity;
pub mod server;

pub use client::{Client, ClientError};
pub use encode::encode_value;
pub use frame::{FrameError, MAX_MESSAGE_SIZE, Request, Response};
pub use frame::{decode_request, decode_response, encode_request, encode_response, read_frame};
pub use server::{AUTH_FAILURE, Method, Server};
