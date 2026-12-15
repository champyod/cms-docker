# cms-rpc conformance list (R.2.1, R.2.2, R.2.3, R.2.4)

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

The measured method list (R.2.2): LogService

| Claim | Evidence |
|---|---|
| Every method the spec lists for LogService replays byte-equal: `echo`, `quit`, `start_backdoor`, `stop_backdoor`, `Log`, `last_messages` | `verify/rpc/parity.sh` prints `11/11 equal`; `tests/parity.rs` |
| The corpus calls those six measured methods, not a sample of them | `tests/parity.rs`; the coverage guard in `verify/rpc/capture-methods.sh` |
| The four base methods come from `src/cms/io/service.py`, `Log` and `last_messages` from `src/cms/service/LogService.py`, and LogService inherits no `queue_status`/`search_operations_not_done` because it is not a TriggeredService | `verify/spec/rust-migration.toml` |
| `Log` appends to `last_messages` only at WARNING and above, and a record without its own coords gets the service filter's `LogService,0` | `log_info`, `log_warning`, `log_warning_exc`, then `last_messages` |
| `quit` answers a frame and then stops the peer | `quit` is the last frame of the corpus, and the replay completes only after the peer closes |
| The requests and the replies re-record identically from the live Python service | `verify/rpc/capture-methods.sh --verify` |

Open, not proved:

- **Floats.** Measured 2026-12-12: Python's `json.dumps` writes `1e-07` where this codec writes `1e-7`
  (serde_json's rendering); `1e+20`, `0.5` and `1.0` match. The captured `last_messages` reply carries
  an integer `timestamp` (the record's `created`) so no float reaches a compared frame; a float
  timestamp remains recorded, not fixed.
- **The other services.** Measured 2569-12-13: LogService only, 6 of the 27 methods in the spec.
  LogService starts alone with a config and no database; ResourceService needs a FileCacher,
  ScoringService, EvaluationService, ProxyService and Worker need the database and their peers, and
  the admin `submissions_status` needs the database and the admin stack. Their 21 methods are open.
- **The enabled backdoor.** With `allow_backdoor = true`, Python opens a gevent backdoor UNIX socket
  and returns null; this peer answers the disabled gate (`Backdoor RPC is disabled.`) only. The
  enabled branch is uncovered, and answering null without opening the socket would be a fake byte
  match, not parity.
- **`quit` with `fatal = true`.** The reply frame is the same null; only the process exit status
  differs, and no frame carries it.
- **Records without the optional fields.** A `Log` record without `created` gets Python's live
  `time.time()`, so no replay could compare it; the corpus always sends `created`. A record without
  `msg` or `levelname` is not captured.
- **Concurrency.** The probe server handles one connection at a time, and the client holds one peer;
  concurrent dispatch belongs to the shared service skeleton (R.4.0).
- **Jitter.** Python adds up to `base` seconds of jitter per attempt; this client omits it, so its
  waits sit at the low end of the same window.
- **Exception text.** A method that fails returns its own message; Python's traceback-shaped text is
  not reproduced, and no captured frame covers a raising method.
