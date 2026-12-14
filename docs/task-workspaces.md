# Task workspace ownership

GIT2-A is the native foundation qualified locally on 2026-12-13, with Sol source
and evidence review. The [GIT2-B qualification](git2b-qualification.md) covers
the strict CLI/GUI integration on the feature branch. It is not installed yet.
R1, automatic replay, Git merges and host copy-back remain disabled.

`product.NewTaskOwner` holds a shared session vault, a held project descriptor,
a finite selection of regular files, an admission capacity (1–16 attempts) and a
new aggregate native cgroup. `Run` receives a host-generated run/task/claim key.
The key derives a separate slot; fresh-only admission refuses any existing slot.
An owner never runs an attempt twice. Existing slots and archives refuse fresh
admission across owner restarts. After explicit archive deletion, preventing reuse
of an old key requires the durable scheduler in GIT2-B; this API performs no replay.
No path or slot ID is accepted from a worker.

Each admitted task uses the existing immutable runtime, native lifecycle owner,
separate namespaces and private bounded `/project` tmpfs. The selection is copied
from authorized host files; unpublished changes in another worker are not imported.
No `.git` path component, gitfile, shared Git directory, hook, filter or transport
is included. This is an editable projection, not a Git worktree. No Git command is
executed against the host repository. A reserved `task-` namespace prevents ordinary session admission even for an
incomplete reservation. The fresh lease also holds the exact task ID, so another
key or ordinary workspace mode cannot initialize it. The persisted binding retains
that identity, the source inode, selection and workspace limits.

The aggregate cgroup limits memory, swap (zero), processes/threads and CPU for all
its task leaves. Each leaf also retains the standard 2 GiB, 256-task, 2-CPU ceiling.
The pool contains task workers only; a future lead must be placed under a common
budget before this becomes an entire-team OS guarantee. Admission precedes file
projection and runtime materialization. At most the configured capacity of attempts
can retain admission; the shared sealed archive is not copied per review. The host
supervisor itself must already have its own finite OS budget. Vault reservations
bound logical persistent bytes/entries, including replacement and archives; these
are not physical filesystem block quotas. Live workspaces use the existing bounded
tmpfs. CPU bandwidth is not a total-work or provider-spend budget.

Every task needs its own broker directory and endpoint-scoped model authority.
Sibling directory reuse is refused. The owner retains an independent close-on-exec
descriptor for each admitted broker identity, including partial admissions and
deleted archives, until the native pool closes. An unlinked directory inode therefore
cannot be recycled while that identity is still compared. The trusted caller must
also exclude the lead's endpoint. At the GIT2-A boundary, the shared `LiveModels` logical parent selector is not such an
authority; the endpoint bridge is qualified separately in GIT2-B. Nested delegates remain a later gate.

A successful `Run` requires native reap, resource cleanup and workspace publication.
A failed `Run` can return with exact cleanup capabilities retained.
Cancellation and expiry remain failures even if cleanup succeeds. Failed attempts
retain their reservation for explicit inspection. A failure after slot creation
returns its ID and keeps its admission charge. Non-null owners returned alongside
a construction error retain their cleanup capability and must be closed. `Inspect` returns a revision;
`Release` requires that revision and a settled, clean slot, then archives results.
Archives keep their global storage charge until explicit `DeleteArchive` with a
fresh revision. Busy or uncertain slots are not deleted or automatically retried. Inspection
reports uncertainty even when the filesystem alone appears idle. Failed leaf and
lease capabilities remain held; explicit `RetryCleanup` retries only those exact
closes, without signals or execution. Native/storage recovery causes remain marked
for the vault's explicit reconciliation; a successful close cannot erase them.
`Close` removes only an empty native pool; persisted results remain in the vault.

GIT2-B reserves the Ultracode actor and claim before launch and revalidates the
order after asynchronous preparation. The host records the workspace binding
durably and owns the control channel and per-task endpoint. The CLI and GUI
expose explicit inspection and cleanup. Success requires native completion proof.
UNDO and explicit publication/conflict handling are separate follow-on work.

## GIT2-A qualification and delivery boundaries

The confined qualification used one disposable source/build/test copy, an empty
environment and synthetic home/data, read-only host inputs, private PID and network
namespaces, and a 2-CPU / 4-GiB / no-swap / 512-task budget per control. An independent
watchdog sampled allocated disk bytes under a 12-GiB ceiling and a 20-GiB free-space
floor. The observed disk peak was 2,207,858,688 bytes; minimum free space was
285,278,359,552 bytes. The sampled memory peak was 1,554,321,408 bytes, with no OOM
reported in the samples. These measurements do not turn sampled storage supervision
into a filesystem quota.

- 102 top-level Go tests passed: 20 product, 70 sessiond and 12 resource. The direct
  namespace helper is skipped in the normal test process and exercised by its
  passing parent test. Type checking passed.
- Native synthetic writers exercised independent writes under the same aggregate
  budget, host/sibling/Git invisibility, cancellation without stopping a sibling,
  persisted results, partial inode-exhaustion admission and an actual leaf-removal
  failure followed by explicit cleanup of that exact capability.
- Ten immutable-runtime CLI/GUI regression tests passed without skips, using
  scripted providers and the standalone decoy. These test existing session paths;
  they do not activate task delegation through the new API.
- All 113 selected mutation cases were detected, including 37 new cases. The first
  receipt remains failed with 98 detections out of 107; six noncompiling injections
  and three insufficient witnesses were corrected. The second pass detected those
  nine cases and six previously unrun E2E cases. No implementation changed during
  those witness corrections. All 6,695 catalogue entries match one source occurrence.
- Sol independently read the sources, recipes, logs and receipts and found no high
  or critical issue. The 842 source identities/modes, six runtime identities and
  three empty standalone decoy journals bind the retained results. The earlier
  wrong persisted-binding error expectation and failed mutation receipt are kept.

The sole qualification owner completed an explicit finish, stopped successfully
and removed its scratch, runtime/cache copies and admission lock by descriptors.
Compact evidence remains under `~/.codex/sepia-recovery/git2a1-evidence/`; the
qualification proof SHA-256 is
`d2512865328e90ba635e0fb502b9aeb76cbb2a6ce554d8e4da83f8cad721a0a9`.
Claude was notified of the released slot after cleanup was observed. The feature
worktree is retained for later integration. Main and the installation did not move.
No global gate, package/install test or live-provider call was run for this native
lot. GIT2-B activation, host copy-back, automatic replay and R1 remain outside it.


## GIT2-B operator integration

A configured strict session can explicitly launch one ready shared task. In the GUI,
use **Session → Task workspaces**, enter its task ID and confirm. The strict CLI supports the same workflow.

```sh
sepia-strict self tasks --session <session>.jsonl list
sepia-strict self tasks --session <session>.jsonl launch t1
sepia-strict self tasks --session <session>.jsonl inspect <task-slot>
sepia-strict self tasks --session <session>.jsonl release <task-slot> <revision> --confirm
sepia-strict self tasks --session <session>.jsonl delete-archive <task-slot> <revision> --confirm
```

The existing workflow must be idle and resumable. Dependencies must already be
completed. Reconcile any interrupted claim explicitly through the
shared task board. The command creates a new run/actor/claim, atomically reserves
its team budget and publishes that binding before admission. A host-owned one-use
order binds the current session, branch, generation, task and brief. It expires
after 30 seconds before admission and is rechecked after preparation. One task
worker can run at a time per session owner. Each attempt lasts at most one hour
and is also bounded by the workflow’s remaining elapsed-time budget.

The supervisor owns the native command/event pipes and all worker RPC input. It
verifies the package’s permissions and team gate before sending its fixed prompt.
The ordinary model broker exposes no task start, input, poll or completion route.
A separate endpoint contains only the task’s current model and classifier authority.
It refuses root or sibling selectors and nested delegation. The existing permission
engine still applies. The initial isolated worker exposes only `read`, `edit` and
`write`, with paths resolved physically inside `/project`. Before each call it
fetches the live parent's bounded deny/ask policy through that operator, combines
it with local restrictions, and caps the mode at `default` or stricter `plan`.
No inherited allow grant is imported. A missing, locked or oversized policy blocks
even reads. A changed policy or path after pending approval blocks that call.
Shell, search, LSP and nested delegation await separate qualification. Ordinary
agents retain their existing tools. Budget questions and permission dialogs use the active,
proven operator command, with correlated request IDs, sequences and question
handles. Stopping cancels that attempt’s pending dialogs. Headless CLI questions
are cancelled. Interrupt the foreground CLI `launch` with Ctrl-C. A separate CLI
process cannot stop a task owned by another active session. GUI stop waits for
a native idle-slot inspection after the task receipt and cleanup. Without proof
the outcome remains uncertain.

A terminal assistant response is only data. The host requires the accepted prompt,
one complete terminal result and a successful native drain, reap and workspace
publication. The ledger first records `reaped`. The workflow then persists the
claim status, delegate checkpoint and correlated publication proof in one journal
entry. The supervisor reads that mapped transcript, checks the exact checkpoint
and ancestor branch, and only then records `settled`. CLI success requires both
`settled` and `completed`. Missing publication keeps `reaped`. A missing or failed
native cleanup proof stays `uncertain`. Neither restoration nor inspection launches
anything. Oversized or partial output cannot supply a positive result.

Inspection after restart resolves only stored bindings. Release and deletion first
persist an intent tied to the inspected native revision. A lost acknowledgement
can be reconciled against the exact native archive. A different archive revision
remains a conflict. An empty-slot removal needs prior evidence of that empty case.
The publication confirmation remains a separate persisted field through archive
and deletion. A completed native execution can still have unconfirmed publication.
Generic `self sessions` commands can inspect task slots but cannot release, restore
or delete them. Use the task commands so the registry keeps its intent.
After a GUI fork, close that thread and reopen the saved fork before task actions.
The former session’s service is never reassigned to the fork.
Cleanup does not manufacture execution success. Non-replay tombstones survive
archive deletion. The host registry admits at most 1,024 attempts and 1 MiB of
logical records, with a 2-MiB SQLite page ceiling. There is no automatic history
pruning. The GUI shows up to 32 non-deleted attempts, with active attempts first and then
newest first by a persistent creation sequence, without pagination. Use
CLI `list` and `inspect` for older attempts. Publication verification reads at most the last 8 MiB / 10,000 transcript
entries. A missing ancestor prevents confirmation.

Files remain in the task’s private projection or archive. No result is copied back
to the host or lead workspace. GIT2-C integration/review, concurrent task dispatch,
nested isolated delegates and task-to-task messaging remain separate work. The
existing Ultracode tools count team work. The task pool’s OS quota still excludes
the lead. No R1 or automatic replay is enabled.
