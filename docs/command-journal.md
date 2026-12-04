# Transactional command journal contract

Status: internal transaction core implemented and tested; corrective independent
review blocked by the review service. No product integration or durable GUI
acknowledgement yet. This component develops against ADR 0003's trusted supervisor
protocol while the Linux worker boundary is being built.

## Ownership and storage prerequisites

The journal core takes exclusive ownership of an already opened `DatabaseSync`
connection from the trusted control process. It accepts no worker-chosen filename
and never opens or rewrites pi's transcript. The future Go owner must acquire its
process/lifecycle lock before opening the private journal, qualify the local
filesystem, protect database/WAL/SHM paths from workers and terminate or quarantine
an old owner before advancing its generation. These prerequisites are not supplied
by SQLite transactions or by this core, and are not implemented by this lot.

This scope is deliberate: transaction correctness can be tested now, but it does
not justify wiring a new persistence claim into the existing GUI process. The
private path opener, filesystem matrix, Go lease/launch mapping, retention UX,
transcript reconciliation and durable UI acknowledgement remain R1 integration
work. No automatic migration or fallback to another format is allowed.

The core requires UTF-8 database encoding, an inactive connection with no unexpected attached databases or TEMP objects, qualifies accesses with `main`, and verifies the exact table schema with no unexpected triggers/views/objects. It refuses memory/rollback journals and unknown schema versions. It requires
WAL and FULL synchronous commits, bounded lock waiting, foreign keys and untrusted
SQL schema behavior disabled, verifies these settings rather than trusting PRAGMA
success alone, and disables extension loading. It refuses SQLite versions before
the upstream WAL-reset fix (3.51.3); older backports are outside this first target.
The packaged Node 24.21.0 observed SQLite 3.53.4; devbox Node of the same version
observed SQLite 3.53.3. Both actual builds must be tested, rather than equating their
version strings. These runtime probes check capabilities only; they inject no crash. Subsequent process-crash tests and power-loss qualification are separate evidence.

## Identity and state

A command's identity is `(session_id, command_id)`. A bounded canonical JSON
payload and SHA-256 digest are stored with it. Duplicate object members are refused, including escaped spellings. Number lexemes must be mathematically equal to the canonical ECMAScript decimal rendering: equivalent decimal/exponent spellings are accepted, precision loss and underflow are refused before hashing. Values needing a wider numeric domain must be represented as strings. Reusing an ID with a different
payload refuses. Completed, cancelled and unknown records are never automatically
evicted or silently reused. Acceptance reserves the maximum bounded terminal-response capacity. Finalization, fencing and existing-record reads do not need new logical quota. Logical quotas refuse new work when full; they are
not a physical disk/WAL quota. Compaction/expiry/tombstones need a separate design.

Owner and dispatch handles are opaque in-process capabilities, never accepted
from JSON, a worker PID or an environment variable. A session generation is checked
inside every write transaction. Advancing the generation marks old dispatch intents
unknown and transfers only accepted, never-dispatched commands. This fences later
journal mutations by stale handles; it cannot revoke an already issued external
action. Termination/quarantine of the old run remains the Go owner's obligation.

```text
accepted_durable -> dispatch_intent -> completed_durable
        |                 |
        v                 v
cancelled_before_dispatch interrupted_unknown
```

Acceptance returns only after its transaction commits. Dispatch returns a new
opaque permit only after dispatch intent commits, carries the immutable canonical payload and hash that the transport must use (never the mutable original input), and is issued only for an accepted command
in the current generation. Repeated dispatch requests return existing state without
a permit. The controller must treat a permit as one attempt; it cannot imply
exactly-once execution of a filesystem or remote effect. Completion requires the trusted controller to have observed the command’s terminal event; a prompt RPC acknowledgement alone is not completion. Completed responses commit
before being returned and can be retrieved after response loss. A conflicting
second completion refuses.

Recovery requires an explicitly advanced generation after ownership has been
secured. It never automatically repeats a dispatch intent, including a crash
between intent commit and the actual write to pi. Work that was accepted but never
had dispatch intent can remain eligible for a new owner's explicit dispatch.
Any uncertain transaction/storage failure poisons the current journal object;
no later operation can dispatch through it. Reopening and reconciliation happen
under the lifecycle owner's control, not an automatic retry in the API method.

## Qualification scope for this lot

- Stable canonical payload matching, payload mismatch, bounded JSON/IDs/quotas.
- Persistent dedup beyond 64 sends, completion replay after close/reopen, no expiry.
- Stale owner and forged/foreign handles rejected; accepted-only cancellation.
- Disk-full and denied-commit probes prevent permits/acknowledgements; poisoned
  objects refuse further operations; lock waiting stays bounded.
- Separate subprocess crashes after acceptance, intent, synthetic effect and
  completion; committed state survives and unknown effects are not replayed.
- Unknown schema/unsafe modes refused; exact sources restored after mutations;
  independent Sol review and signed local commit before integration work.

References: [SQLite WAL](https://www.sqlite.org/wal.html) and
[PRAGMA semantics](https://www.sqlite.org/pragma.html). The implementation must be
checked against the bundled Node 24 runtime and installed type definitions; the
current online Node API documentation describes a newer major version.


## Observed checks and open review gate

Types and 36 tests passed on devbox Node 24.21.0 / SQLite 3.53.3 and on the pinned
official Node 24.21.0 / SQLite 3.53.4. Four subprocesses were actually killed after
acceptance, dispatch intent, a synthetic effect and completion. Three additional
faults were injected immediately after a real successful COMMIT. These are bounded
process/transaction observations, not power-loss or GUI/worker integration claims.
All 43 targeted mutations were detected; the filesystem-reader census also passed.

The initial Sol code review found three high issues, all reproduced before fixes:
a LIKE wildcard could hide a schema trigger, UTF-16 broke byte reconciliation on
reopen, and numeric rounding conflated command identities. The corrected witnesses
pass. The requested corrective independent review then failed at the service
filter before producing a verdict or executing checks. It is not marked passed.
The core can be kept in a signed development commit, but remains outside main,
installation and product entry points pending that review and the integration
prerequisites above. Full receipts are in [hardening evidence](hardening-evidence.md).
