# cms-rpc conformance list (R.2.1)

Proved by `cargo test -p cms-rpc --test frames` and `verify/rpc/byte-equal.sh`:

| Item | Evidence |
|---|---|
| One JSON object per frame, CRLF terminated | every captured frame round-trips |
| Responses re-encode byte-identically | 5 of 5 captured `log-service` responses |
| Request fields `__id`, `__method`, `__data`, optional `__secret` | `echo_ok.req` decodes to its fields |
| A request without `__data` is refused | `missing_data.req` returns `MissingField { name: "__data" }` |
| A frame without the terminator is refused | `NotTerminated` |
| The 1048576-byte ceiling counts the terminator | a frame at exactly the limit is accepted; one byte over returns `TooLarge` |
| Non-ASCII escapes as `\uXXXX`, astral as a surrogate pair | `Zo\u00eb` and the emoji's surrogate pair |
| Object key order survives a round trip | `{"b": 1, "a": 2}` re-encodes in the order Python sent |

Open, not proved:

- **Floats.** Measured 2026-12-12: Python's `json.dumps` writes `1e-07` where this codec writes `1e-7`
  (serde_json's rendering); `1e+20`, `0.5` and `1.0` match. No captured frame carries a float yet, so
  this is recorded rather than fixed.
- **The 27-method sweep.** Only LogService base frames are captured; the rest of R.2.2 is still open.
- **Server and client behaviour.** Fail-closed dispatch is R.2.3; reconnecting client is R.2.4.
