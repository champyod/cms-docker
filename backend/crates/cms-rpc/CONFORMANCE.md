# cms-rpc conformance list (R.2.1, R.2.3, R.2.4)

Proved by `cargo test -p cms-rpc` and the `verify/rpc` scripts:

| Frame law | Evidence |
|---|---|
| One JSON object per frame, CRLF terminated | every captured frame round-trips |
| Responses re-encode byte-identically | 5 of 5 captured `log-service` responses |
| Request fields `__id`, `__method`, `__data`, optional `__secret` | `echo_ok.req` decodes to its fields |
| A request without `__data` is refused | `missing_data.req` returns `MissingField { name: "__data" }` |
| A frame without the terminator is refused | `NotTerminated` |
| The 1048576-byte ceiling counts the terminator | a frame at exactly the limit is accepted; one byte over returns `TooLarge` |
| Non-ASCII escapes as `\uXXXX`, astral as a surrogate pair | `Zo\u00eb` and the emoji's surrogate pair |
| Object key order survives a round trip | `{"b": 1, "a": 2}` re-encodes in the order Python sent |

| Dispatch and refusal | Evidence |
|---|---|
| An unset secret refuses every call | `verify/rpc/auth.sh` case 1, `tests/server.rs` |
| A wrong or missing secret gets the captured text | `verify/rpc/auth.sh` case 2, `tests/server.rs` |
| The secret never reaches a log line | `verify/rpc/auth.sh` log scan, `tests/server.rs` |
| A known method dispatches, an unknown one is named | `tests/server.rs` |

| Client | Evidence |
|---|---|
| Reconnect schedule matches Python (`0.5s·2^(n-1)`, cap 30 s, breaker 120 s) | `tests/client.rs`, constants read from `src/cms/io/rpc.py` |
| A call reaches a live peer, a wrong secret is refused, a dead peer reports down | `tests/client.rs` |
| `on_connect` / `on_disconnect` fire on each transition | `tests/client.rs` |
| A live Python peer survives kill and restart inside Python's 1 s bound | `verify/rpc/restart.sh` |

Open, not proved:

- **Floats.** Measured 2026-12-12: Python's `json.dumps` writes `1e-07` where this codec writes `1e-7`
  (serde_json's rendering); `1e+20`, `0.5` and `1.0` match. No captured frame carries a float yet, so
  this is recorded rather than fixed.
- **The 27-method sweep.** Only LogService base frames are captured; the rest of R.2.2 is still open.
- **Concurrency.** The probe server handles one connection at a time, and the client holds one peer;
  concurrent dispatch belongs to the shared service skeleton (R.4.0).
- **Jitter.** Python adds up to `base` seconds of jitter per attempt; this client omits it, so its
  waits sit at the low end of the same window.
- **Exception text.** A method that fails returns its own message; Python's traceback-shaped text is
  not reproduced, and no captured frame covers a raising method.
