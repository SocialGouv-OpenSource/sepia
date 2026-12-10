# Ultracode team budgets and durable observations

An Ultracode workflow owns one tool-admission, delegation-attempt and wall-time
budget. The existing operator command configures totals: `tools=256 agents=16
minutes=30` by default, with the same 4096/64/240 upper bounds. Delegation reserves
before provider consent. Every supported descendant and nested codemode tool call
uses that root budget; failure or cancellation never refunds an admission. Waiting
counts toward duration. Provider tokens and monetary cost are not these counters.
Strict OS quotas remain independent. This is a trusted-harness admission protocol,
not an additional kernel boundary or a guarantee about arbitrary external effects.

## Transport and ownership

Managed children alone install the gate. Requests use bounded internal RPC input
records on the already owned parent/child pipes, never a new listener or writable
shared authority file. Parents intercept the reserved title before human dialog
relay. Root-issued scope IDs and parent-owned maps route nested operations; a
child cannot route into a sibling map. Each scope captures the run and its live
incarnation, so delayed replies/observations cannot attach to a restored branch
with the same persisted run ID. Ordinary delegation stays outside these scopes.

The root serializes admission and publishes its observation before replying. A
refused or lost response starts no tool; a reservation whose reply was lost stays
charged. No automatic retry is used. Managed startup aborts explicitly on refusal
because Pi logs extension hook exceptions rather than treating them as cancellation.
Input requests carry the current cancellation signal and a three-second deadline.

Shutdown calls share one physical stop promise. During EOF cleanup a response-free
status record reports whether owned descendants exited. The ancestor's actual exit
then reconciles its subtree; missing confirmation becomes interrupted/unknown and
prevents continuation, even if a terminal stop had already been recorded. Unconfirmed
processes remain owned and have their grants revoked. A waiting coordinator finishes
only when the runtime is idle, no follow-up message is queued, no admitted tool is
pending and no delegated activity remains.

## Persistent task and agent registry

The existing branch-local Ultracode custom entry now contains the run summary and
changed agent records in one atomic entry. Rebuilding the branch merges these deltas;
it does not launch work. Legacy observations without a registry remain readable.
The existing transcript durability contract applies; `--no-session` stays ephemeral.
There is no second journal and no R1 activation.

Up to 64 attempted delegations retain stable IDs, parent identity, actual display
name, a task excerpt, lifecycle status and tool counts. Each agent keeps up to eight
todo excerpts; the coordinator keeps 24. Excerpts are at most 160 characters and
render control characters visibly. Per-agent todo updates do not replace the lead's
steps. The complete registry is available through `/ultracode status` in both CLI
and GUI; the compact progress widget remains bounded.

These are task observations, not a shared task-claim scheduler or a complete result
archive. No stdout/stderr, credential, lease or command argument is added by this
registry. A completed label is not proof of exactly-once effects. Restored reserved,
running or idle agents become interrupted. Explicit workflow continuation carries
these observations and cumulative budgets, but never restarts old delegates or
replays calls. Durable message acknowledgements, explicit delegate-context recovery,
shared task dependencies and provider-token budgets remain separate work.
