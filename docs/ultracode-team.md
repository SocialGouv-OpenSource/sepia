# Ultracode team budgets and durable observations

An Ultracode workflow owns one tool-admission, delegation-attempt and wall-time
budget. The existing operator command configures totals: `tools=256 agents=16
minutes=30` by default, with the same 4096/64/240 upper bounds. Delegation reserves
before provider consent. Every supported descendant and nested codemode tool call
uses that root budget; failure or cancellation never refunds an admission. Waiting
counts toward duration. [COST-A](provider-accounting.md) records token usage and reported or estimated spend at the strict broker. [COST-B](provider-budgets.md) adds optional token and spending ceilings shared by every workflow and delegate in the same strict session. Use [COST-C](provider-budgets.md) to watch or tighten them from the host CLI or GUI.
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
refused or lost response starts no tool. A reservation whose reply was lost stays
charged. A result requires a pending tool call and is consumed once. The root
withholds confirmation if the result, checkpoint or final status cannot be
recorded on the current branch. During branch restoration, the old process
can report its exit once to reconcile descendants. This confirms cleanup only.
No automatic retry is used.

A slow session write can hold the root's event loop for several seconds. The
delegate waits without a separate RPC deadline, within the workflow budget.
An active run's cancellation, input EOF or closure, and Pi's SIGTERM or SIGHUP
shutdown end the wait. Before a run supplies a cancellation signal, stopping a
delegate must close its input or initiate shutdown. A bare RPC abort at that
point cannot cancel the startup probe. Late replies cannot authorize work.
Managed startup aborts explicitly on refusal because Pi logs hook exceptions
and continues processing.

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

These delegation records are observations, not a complete result archive. The shared
task board below provides separate assignment state. No stdout/stderr, credential, lease or command argument is added by this
registry. A completed label is not proof of exactly-once effects. Restored reserved,
running or idle agents become interrupted. Explicit workflow continuation carries
these observations and cumulative budgets, but never restarts old delegates or
replays calls. Bounded settled-turn results and explicit delegate-context recovery are described
in [the recovery contract](ultracode-recovery.md). The strict broker carries provider reservations across resume under the same host session identity.

## Shared tasks and exclusive assignment

`team_tasks` is activated for an Ultracode workflow and handed to managed children,
including restricted agent definitions. Ordinary sessions do not activate it. The
same tool is callable through Codemode and pays the ordinary team tool budget.
`create` records a title (160 UTF-16 units), detail (512) and up to eight immutable
dependencies on existing task IDs. IDs `t1` to `t128` are creation ordered within a
workflow; dependencies cannot form cycles. `list` returns up to four records within
a 12 KiB encoded page. Pass `next` as `offset` with the returned `revision` and `runId`; if either
changes, restart the listing rather than mixing revisions.

`claim` succeeds only for a pending task with all dependencies completed, and binds
it to the pipe-owned actor. There is one synchronous root decision and one durable
summary/delta entry before success. `complete` requires that same actor, the current
live scope and the returned claim reference, plus a bounded result (512). The claim
reference is public generation metadata, **not a credential**: possession does not
let another actor complete the task. Reassignment creates a different reference.
This coordinates planning; it neither locks workspace files nor proves exactly-once
effects. Agents must still follow their file scopes and ordinary permissions.

No new listening socket, shared authority file, retry queue or automatic dispatcher is added.
The model explicitly creates/claims work and delegates it through the existing agent
tool. Replies travel on existing owned pipes with the cancellation rules above.
Only an already admitted `team_tasks` call may make one task request. A lost reply
has an unknown outcome: inspect the recorded board, never repeat effects blindly.
Storage failure refuses the acknowledgement and latches the workflow closed.
UI failure after persistence cannot turn that write into an unrecorded success.

Task changes are persisted atomically with the run summary and agent delta. Restore
validates bounds, graph ordering, actors, immutable fields, completed records and
revisions before converting outstanding claims to interrupted. It launches nothing.
Agent exit or subtree closure interrupts its open claims; an idle live background
agent retains them. A quiescent workflow with unfinished tasks ends as interrupted,
not completed. Existing budget/stop/storage/shutdown failure reasons take priority.

`/ultracode tasks` and `/ultracode status` show the board in CLI/GUI. For an interrupted
task, stop the workflow and inspect effects, then use `/ultracode tasks retry t1`
(make it pending) or `/ultracode tasks accept t1` (operator-attested completion).
The confirmation names the task and action. The command waits for owned shutdown and
rechecks the exact branch, incarnation and snapshot after all waits. Uncertain
shutdown or recording failure prevents reconciliation. These commands start no
model turn or effect; `/ultracode resume` remains a separate explicit decision.
Restored claims cannot be completed by old agents. R1 remains inactive.

Task definitions are immutable in this first lot; there is no delete, arbitrary
reordering, automatic agent restart, durable result archive or durable mailbox.
Further work on task isolation and complete result histories is tracked in
[the parity backlog](claude-code-gap-audit.md). Normal transcript durability applies;
`--no-session` remains ephemeral. This lot is qualified independently of installation.

## Task directory observations

GIT1 adds an operator-confirmed historical directory selection to a pending task.
The shared tool view carries only its relative path; the coordinator journal retains
bounded device/inode observations. Neither changes agent authority or cwd. Restore
starts no effect and current inspection rechecks read permissions. See
[the GIT1 contract and remaining GIT/UNDO work](ultracode-workspaces.md).
