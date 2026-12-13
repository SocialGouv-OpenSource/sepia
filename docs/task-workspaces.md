# GIT2-A: native task workspace ownership

Status: native foundation qualified locally on 2026-12-13, with Sol source and evidence review.
This lot is a host-only Go capability. It does not activate isolated delegation in
Ultracode, the CLI or GUI. That durable mapping and transport belongs to GIT2-B.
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
Sibling directory reuse is refused. The trusted caller must also exclude the lead's
endpoint. The current shared `LiveModels` logical parent selector is not such an
authority and is not connected by this lot. Nested delegates remain a later gate.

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

GIT2-B must reserve the Ultracode actor/claim before host launch, revalidate it after
asynchronous preparation, provide a bounded authenticated host transport and an
endpoint per task, record the workspace binding durably, and expose explicit
inspection/recovery in CLI/GUI. Success must follow the native completion proof.
UNDO and explicit publication/conflict handling are separate follow-on work.

## Qualification and delivery boundaries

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
