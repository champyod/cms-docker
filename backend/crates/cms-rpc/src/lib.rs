//! The CMS RPC frame layer: one JSON object per frame, CRLF terminated, 1 MiB ceiling.
//! The contract is `src/cms/io/rpc.py`; the byte-level evidence is `verify/rpc/captures`.

pub mod encode;
pub mod frame;
pub mod server;

pub use encode::encode_value;
pub use frame::{FrameError, decode_request, decode_response, encode_request, encode_response};
pub use frame::{MAX_MESSAGE_SIZE, Request, Response};
pub use server::{AUTH_FAILURE, Method, Server};
