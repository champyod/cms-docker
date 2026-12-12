# The twin rule (R.2.6)

One definition, used unchanged by R.4 and R.5. `verify/twin.sh <service>` enforces it.

A twin is accepted only when **all three** clauses hold for the named service:

1. **Same bytes.** The same captured corpus produces byte-equal responses. Every request file under
   `verify/rpc/captures/<service>/` is sent to both the Python service and its Rust twin, and the reply
   bytes must be identical — not merely equal as JSON.
2. **Same state.** The same call sequence leaves the database in the same state, proven by a fixture
   run that diffs the rows the call touched.
3. **Indistinguishable, failures included.** An unrelated service cannot tell which twin answered: the
   refusal texts, the unknown-method text, the silent disconnect on a malformed request and the
   over-size refusal must all match byte-for-byte as well.

The rule is not satisfied by "it works on the happy path", and not by a twin that is merely reachable.
A clause with no evidence is reported as unproven, never as passed.

Today no twin exists for any service, so `verify/twin.sh scoring-service` must fail. A red rule is the
proof the harness works; a green rule with nothing behind it would be the defect.
