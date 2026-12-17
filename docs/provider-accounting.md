# Strict provider accounting (COST-A)

The strict CLI and GUI share a host ledger. Each row represents one authorized
dispatch attempt through the strict provider broker. The broker commits the
admission after local preflight and before spawning the provider helper. A
late deadline or revocation at handoff can leave an uncertain admission with
zero dispatches. A failed spawn still counts. Transport retries, provider invoices and calls made
outside that broker are outside this measure. In particular, the regular
launcher and historical transcripts supply no rows. Control messages, language
requests, denied grants and model validation failures do not spend admissions.

## Reading a session

Use the trusted agent directory and `SessionModelStore` record ID. The session
filename, project path and worker-supplied values cannot select the owner. The
host exports two synchronous functions from `supervisor/provider-accounting.ts`.

- `providerCalls(agentDirectory, session, after = 0)` returns at most 256 rows
  ordered by increasing admission ID, strictly after the cursor. IDs can have
  gaps. Each row includes the session, resolved provider/model, routed role,
  delegate and task IDs, requested maximum output tokens, wall-clock times in
  milliseconds, state and normalized usage. Later admissions do not overwrite
  earlier attempts. Re-read pending IDs to observe settlement.
- `providerTotals(agentDirectory, session)` reads one consistent snapshot across
  all pages. It reports calls, pending and uncertain counts, missing token and
  cost counts, and sums of the available counters. `providerUsd` and
  `estimatedUsd` stay separate. An absent amount is null. A recorded zero
  requires an explicit provider report alongside observed tokens. The combined
  `costUsd` covers known amounts only. Its source is `provider`, `catalog`,
  `mixed` or null. Arithmetic overflow refuses the snapshot.

For EVAL, dedicate a fresh strict session to one arm run. Read the host snapshot
after broker shutdown. Use `inputTokens`, `outputTokens`, `cacheReadTokens`,
`cacheWriteTokens`, `totalTokens`, `costUsd` and `costSource` for the usage
object when a cost source exists. Forward `usageComplete` independently. Only
a nonempty, fully completed and priced sample with all token counts qualifies.
Keep partial counters as evidence. If the arm schema cannot represent a missing
price, omit its usage and mark the sample incomplete. A failed ledger read is
a measurement error. Never add transcript usage or infer spend from the
requested maximum. The [EVAL runner](eval.md) applies these rules through `brokerArm`.

## Attribution and uncertainty

The primary and a distinct classifier share a session. A same-model classifier
is indistinguishable from the primary or delegate route. Each live delegation
has a fresh opaque accounting ID independent of its grant and lease. It covers
that delegate's classifier as well. A dedicated task endpoint also carries the
native task attempt ID chosen by the host. Delegations on the shared socket
describe logical routes within one trust boundary. Only dedicated task sockets
enforce physical separation. Switching profiles and resuming a session preserve
the session ID. A fresh delegation gets a new ID.

| State | Evidence |
| --- | --- |
| pending | Admission committed. Completion has yet to be recorded or the host was interrupted. |
| completed | A single terminal message was observed and the provider process settled successfully. Usage may still be missing. |
| uncertain | Dispatch, streaming, cancellation or native settlement failed. Known terminal counters are retained when already observed. |

Completion describes the provider before socket delivery. An uncertain row can
be published before native teardown. Measure arm latency and outcome separately.

Amounts come from the final SDK message. The broker ignores partial events and
projects only recognized numeric fields. Input, output, cache read and cache
write must add up to the total. Reasoning and one-hour cache writes are subsets.
Zero-filled SDK defaults leave usage unknown. A positive provider charge with
zero counters preserves the price and leaves tokens unknown. Catalog prices
are estimates. A missing or ambiguous receipt never authorizes a refund or
replay. [COST-B](provider-budgets.md) adds team reservations and optional
ceilings. Existing tool, time and agent budgets remain independent.

## Storage and failure behavior

The local SQLite database is `sepia/provider-usage-v1/calls.sqlite` below the
host agent directory. Its folder is private (0700), the file is private (0600)
and the owned agent and sepia directories must deny group and other writes.
Use a trusted local filesystem with SQLite locking and directory sync support.
The main database has a 64 MiB ceiling. SQLite's transient rollback journal
needs additional space. The ledger contains no prompts, response text, keys,
lease handles, HTTP headers, raw provider errors or project paths.

If the ledger cannot admit a call, the broker refuses dispatch. It never evicts
old rows to make room. Each pending row reserves space for the receipt. A write
failure at completion permits one idempotent retry of that receipt only. If
both attempts fail, the operation fails and its durable admission may stay
pending. A pending row after restart is unresolved evidence. [Budget controls](provider-budgets.md) read the same ledger. No background recovery, automatic cleanup or R1 replay is enabled.
