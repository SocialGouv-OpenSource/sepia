# Task workspace ownership

Signed main `1714266` introduced the GIT2-A native foundation,
[GIT2-B strict CLI/GUI launch](git2b-qualification.md) and
[GIT2-C review, selective file application and undo](git2c-qualification.md).
[GIT2-D](git2d-qualification.md) reached signed main `7743910` and the
local strict launcher. It extends those controls to two ready tasks per launch.
R1, automatic replay, Git merges and automatic copy-back remain disabled.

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


## Strict CLI and GUI controls

A configured strict session can explicitly launch one or two ready shared tasks. In the GUI,
use **Session → Task workspaces**, enter the task IDs separated by a comma and confirm. The strict CLI supports the same workflow.

```sh
sepia-strict self tasks --session <session>.jsonl list
sepia-strict self tasks --session <session>.jsonl launch t1
sepia-strict self tasks --session <session>.jsonl launch t1,t2
sepia-strict self tasks --session <session>.jsonl inspect <task-slot>
sepia-strict self tasks --session <session>.jsonl release <task-slot> <revision> --confirm
sepia-strict self tasks --session <session>.jsonl delete-archive <task-slot> <revision> --confirm
```

The existing workflow must be idle and resumable. Dependencies must already be
completed. Reconcile any interrupted claim explicitly through the
shared task board. The command resumes the workflow once. Each task charges one
agent and publishes a distinct actor and claim before any worker starts.
A host-owned one-use order binds the current session, branch, generation, task
and brief. It expires after 30 seconds before admission and is rechecked after
preparation. Up to two workers share one session owner and its OS limits.
Each attempt lasts at most one hour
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
Shell, search, LSP and nested delegation await separate qualification. Each
private task still verifies the entire sealed archive and enforces the full
size and entry limits. Its private read-only mount omits the TypeScript,
Pyright and gopls trees under `/opt/sepia/libexec/` to avoid duplicating
them for each simultaneous task. Ordinary sessions retain the complete runtime. Budget questions and permission dialogs use the active,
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

Files remain in the task’s private projection or archive until explicit cleanup.
Larger batches, nested isolated delegates and direct communication between
isolated workers remain open. The
existing Ultracode tools count team work. The task pool’s OS quota still excludes
the lead. No R1 or automatic replay is enabled.

## GIT2-C · Review, apply and undo

A task starts with a private copy of the configured selection. At the final
checkpoint the task keeps **both** its seed and its result in the two generations
already reserved. A task created before this change cannot reconstruct its seed.
It remains inspectable and can be archived, but has no file review.

In **Session → Task workspaces**, choose a completed attempt and **Review changes**.
Read the diff, check files, choose Apply or Undo, then verify the displayed
original project and file names on the separate confirmation screen. The CLI
offers the same operations from the configured project directory.

```sh
sepia-strict self tasks --session <session>.jsonl review <task-slot>
sepia-strict self tasks --session <session>.jsonl apply <task-slot> <review-revision> --confirm=<file-id>[,<file-id>...]
sepia-strict self tasks --session <session>.jsonl undo <task-slot> <new-review-revision> --confirm=<file-id>[,<file-id>...]
```

Use the original task slot even after archiving. Read the JSON `changes` and use
the exact `id` of each file (comma-separated, without spaces) and the top-level `revision` of that review. The
storage revision from `inspect` cannot authorize a file change. Get a fresh
review after each operation. Only a completed attempt with confirmed session
publication is eligible. The CLI resolves the stored session without starting a
model. No worker tool, agent RPC or prompt can confirm these actions.

- **Destination.** Only the trusted host controller changes original files.
  The lead's private generation stays as it was. Git's index, history, hooks and
  merge tools are outside this operation. Shell effects, ordinary agents and
  unrelated files have no undo coverage. There is no automatic replay.
- **Scope.** The controller derives file IDs from the task paths, modes and
  content hashes. The preview shows the forward change even for an applied
  file. Undo restores its seed or removes a task addition. A deletion requires
  a selected original. Additions need an existing parent and an absent target.
  New files are private (0600). There is no directory creation or rename action.
- **Restrictions.** Before requesting contents, the host applies the immutable
  rules and the current user, original project, published lead, task seed and
  task result permission files. Read prompts, file denials and a user default
  plan mode block review. Writing always requires file-specific confirmation.
  Both host and `/project` spellings count. The native operation binds and
  rechecks the rule file digests. Session-only tool approvals never grant host
  access. Private in-memory worker state is outside the operator's authority.
- **Conflicts.** A changed base, occupied destination, missing parent or
  unverifiable location blocks the file. Undo also checks the exact installed
  version. The host checks the entire selection first, takes Linux read leases
  on existing targets and refuses open writers or unsupported leases. Close
  writers and keep the directory tree stationary until the action returns.
  Only the owner can write the target directory or private staging area.
  Directory locks serialize cooperating operators. Sepia trusts programs running
  as the same host user to leave its private staging directory alone. Descriptor and path checks
  cannot prevent a non-cooperating host process from moving an entire directory
  between system calls. A detected race stops the operation.
- **Whole-file limits.** Up to 128 changes, 64 KiB of UTF-8 text per side, 256 KiB of
  rendered diffs in total (8,192 rendered lines per file) and 24 distinct file receipts per task, including
  undone files. Controls and backslashes are escaped. Hidden, sensitive,
  binary, linked and metadata-changing files, unsupported ownership, extended
  attributes and mount crossings are refused. No truncated diff is actionable.
- **Recovery.** Each file commits separately. A durable per-file intent precedes
  staging. Moves never replace an occupied destination. A partial response
  (CLI status 3) lists only confirmed file IDs in `completed`. After a lost
  response, review again and check `lastAction`, state and the original files.
  A pending outcome shows a private recovery directory beside the target. Preserve its
  `old` and `new` files if present. An interrupted journal replacement
  can itself block review. Keep the reservation and compare the files manually.
  No automatic cleanup or retry is safe for those cases. Unresolved journal
  entries block archive deletion. Confirmed archive deletion removes the
  remaining history for undo and leaves the original project unchanged.

## GIT2-D · Two independent tasks

One explicit launch can name two distinct pending tasks with completed dependencies.
No scheduler starts the next task. The supervisor prepares the two model endpoints
in order and waits for both native admissions before sending prompts. Each worker
has its own task directory, model socket, OS resource group, poll sequence and
publication receipt. The parent charges tools against the same team budget.
A partial start can leave an interrupted claim or an unconfirmed attempt.
Check the task board and registry before any further action. No task is replayed.

The strict CLI returns both attempts in `records` in request order. Its `record`
field contains the first attempt for compatibility. GUI stop targets the selected
attempt. A loss of the shared owner interrupts the pair. An unconfirmed
terminal attempt offers no applicable files. It does not prevent reviewing
the other task once its result has been confirmed.

If recording a terminal result fails, the supervisor withholds that result
and checks shutdown against the native controller independently. It can
reconcile a temporary registry failure to an unconfirmed attempt without
rerunning the task. The CLI reports both records and exits with status 3
for a partial pair. If storage remains unavailable, inspect the affected
reservation once access returns. Until that inspection, a stale running state
blocks file review. A missing transcript entry cannot confirm an outcome
even when the other task has published. A lost publication acknowledgement may
require refreshing the list to see what the registry actually committed.

When the pair has two reviewable results, each file also touched by the other
task has a `competingTask` field. The comparison includes ancestor paths and
ignores redacted entries. Review each task separately and choose one version
per common path. Before dispatch, the supervisor compares the confirmation
against both review revisions while holding the registry write transaction.
A paired preview uses a domain-separated SHA-384 digest (96 lowercase hex
characters) over the selected review revision, the other slot and its revision.
Only a fresh match can translate it to the selected native revision. Native
v1 single reviews and file IDs retain SHA-256 (64 hex characters) for
compatibility with the controller and existing journals. Migrate these
when a new journal and controller version can read both formats.

The native controller revalidates the selected proposal and its permissions
at application time. A later change exclusive to the other proposal is outside
this final check. After applying one version, refresh both previews. The other proposal cannot
overwrite a changed base. Undo still requires a separate confirmation.
This comparison is scoped to the same launch and operates on whole files.

## GIT2-E1 · Reading individual changes

Start with `review <task-slot>` as above. Pick a visible file `id` from
`changes`. A row in state `preview` requires a separate block plan to write. Use the same command for
a small file when you need exact block positions.

```sh
sepia-strict self tasks --session <session>.jsonl review <task-slot> --file=<file-id>
sepia-strict self tasks --session <session>.jsonl review <task-slot> --file=<file-id> --cursor=<next>
```

The GUI's existing task action route accepts `action: "review"`, `thread`,
`id`, `view: "file"`, `file` and an optional `cursor`. The inline review
selects whole files. [Review blocks](#git2-e4--choosing-blocks-in-the-gui)
opens the interactive review for a single file. These controls run without
a provider call or a worker. Neither accepts a file path or a patch.

- Each page has status `preview`, a `preview-v1-` revision and empty
  `changes` and `completed` lists. Start with `preview.header` once. Append
  the `text` of each item in `preview.blocks` in order. Continue with
  `preview.next` until absent. Keep the revision fixed. Discard the partial
  result and start over after a refusal or a revision change.
- `total` counts change blocks, including those on other pages. `index`,
  `baseStart` and `resultStart` are zero-based. `baseLines` and `resultLines`
  count changed lines only. A zero count marks an insertion or deletion.
  The rendered hunk includes up to three lines of nearby context. `offset`
  and `bytes` are respectively the start and total size in **UTF-8 bytes**
  of that rendered hunk, including its context. One hunk can span pages.
  An empty file creation or deletion has a header and zero blocks.
- Each side admits up to 1 MiB and 65,536 lines of UTF-8 without NUL.
  One response carries up to 128 fragments and 64 KiB of hunk text.
  The bounded shortest-edit search falls back to unique ordered line
  anchors and then complete replacements for unresolved spans. `coarse`
  signals the latter case. All text is retained. The listing escapes
  controls and backslashes and marks a missing final newline.
- The inline review reserves its existing whole-file budget first. When
  extra headers would displace a complete diff, `singleHunk` identifies
  the original single-hunk display. Individual blocks remain available
  through `--file`. No page revision can authorize `apply` or `undo`.
- Every continuation repeats the original permission, binding and receipt
  checks. The versioned cursor binds the task snapshot, file, project,
  permissions and position. It confers no authority. A change to the live
  project alone does not rewrite a task's two captured versions.

## GIT2-E2 · Comparing versions before integration

Use the file ID from a fresh task review. The strict launcher supports two
additional read-only views. Both accept the same optional `--cursor=<next>`.

```sh
sepia-strict self tasks --session <session>.jsonl review <task-slot> --project=<file-id>
sepia-strict self tasks --session <session>.jsonl review <task-slot> --merge=<file-id>
```

With `--project`, Sepia compares the seed, the task result and the selected
original on disk. The page shows the task's forward changes. With `--merge`,
Sepia first combines two task proposals against their common seed and then
checks the combined result against the original on disk. The GUI action
accepts the corresponding `view` value, `project` or `merge`, and the same
`file` and optional `cursor` fields as an individual page.

The supervisor derives the other attempt from the same owner and launch.
Both attempts must have confirmed successful publications, be settled or
archived and have an authorized change at exactly the same path. The path
overlap warning in a whole-file review can also refer to an ancestor. That
warning alone does not establish a common file. The controller checks both
bindings, selections, receipt tables and permission sets under the vault lock.

### Reading a paired result

- A clean `preview.merge.status` is `clean`. Each rendered block has a
  `source` of `primary`, `peer` or `both`. Read the ranges against the
  common seed. Identical changes appear once. Equal-length replacements
  and deletions can share a subrange without duplicating it. Adjacent
  replacements can both survive. Unchanged text is copied verbatim, including line endings.
- A `conflict` produces no merged text. Check `merge.reason` and inspect
  both individual pages with `--file`. The top-level `peer` supplies the
  other task, slot ID and file ID. For `overlap`, `conflictCount` counts
  conflicting block pairs. `conflicts` lists the first 128 pairs by their
  zero-based `primary` and `peer` indices, with the union of their seed
  ranges of the conflicting portions. An insertion touches both neighbours. Different insertions at
  the same boundary require a choice.
- Whole-file reasons include `different-base`, `add-add`, `delete-modify`,
  `ambiguous`, `coarse` and `capacity`. Sepia declines to guess when retained
  lines have multiple optimal alignments, a bounded uniqueness check cannot
  establish one alignment, an unresolved replacement would
  have to be combined, or the merged text would exceed either file limit.
  Identical outputs from the same seed need no alignment decision.

### The original project

`preview.projectState` is independent of task-to-task compatibility.
`unchanged` means the file still matches the seed, `already-present` means
the proposal is already reflected at a selected path, and `compatible`
means a local edit can coexist with the proposed changes. `conflict`
requires manual resolution. An occupied new path is always a conflict.
`unavailable` means the controller could not verify the live input.
`not-checked` follows a conflict between the two tasks.

Only authorized task text enters a page. The controller keeps local edits
private. A continuation revalidates the captured proposals, their rules
and the observed project state. The compatibility check is advisory.
Another writer can change the project afterwards. Neither view produces
an application or undo revision, modifies the original, stages a Git
change, writes an intent or starts an agent. The existing whole-file
commands keep their separate confirmation and exact-version requirements.
The [block workflow](#git2-e3--applying-and-undoing-selected-blocks) adds
its own planning and confirmation steps. R1 and automatic replay stay disabled.

## GIT2-E3 · Applying and undoing selected blocks

Use the strict launcher from the configured project directory. Keep the
original session filename, task slot and file ID from a fresh review. The
operator changes the **original project**. The private worker and lead
workspaces and the Git index stay untouched. Each confirmation covers a
single file. No model or worker can submit a path, patch or confirmation.

### Choose, inspect and confirm

Read the individual `--file` view or the combined `--merge` view first.
Block indices start at zero and belong to that view. In particular, a
shared replacement can be split into several blocks in the merged view.
Use the same primary task for every combined operation on the file.

In this example, `$session` includes the `.jsonl` extension. Set `$slot`
to the original task ID and `$file` to the opaque file ID. Begin by
inspecting a plan that selects only blocks 0 and 4.

```sh
sepia-strict self tasks --session "$session" review "$slot" --blocks="$file:0,4"
```

Check the returned project, file, direction and every change. The plan
has status `plan`. Read `preview.header` once and append the block fragments
in order. Only changed lines appear. The line numbers describe the actual
file before and after the operation. Unrelated local text stays private.

Whenever `preview.next` is present, repeat the same review with that
value as `$cursor`. The intermediate `block-page-v1-` revision cannot
confirm a write. Discard all pages and start over on any refusal.

```sh
sepia-strict self tasks --session "$session" review "$slot" --blocks="$file:0,4" --cursor="$cursor"
```

After reviewing the **last page**, set `$revision` to its top-level
`blocks-v1-` revision. Confirm the exact selection. Omitting the
confirmation, changing its direction or changing the selected blocks fails.

```sh
sepia-strict self tasks --session "$session" apply "$slot" "$revision" --confirm-blocks="$file:0,4"
```

To remove only block 4, obtain a new inverse plan. Finish its pages and
use **its** revision as `$undo_revision`. Block 0 remains installed.

```sh
sepia-strict self tasks --session "$session" review "$slot" --undo-blocks="$file:4"
sepia-strict self tasks --session "$session" undo "$slot" "$undo_revision" --confirm-blocks="$file:4"
```

### Combine two tasks

The same steps work with a clean merged proposal. Replace the flags using
the table. The authenticated GUI endpoint `/api/tasks/action` accepts the
corresponding `view` with `thread`, `id`, `file` and a numeric `blocks`
array. A `review` can include `cursor`. An `apply` or `undo` requires
`revision` and `confirm: true`. The supervisor resolves the partner from
the same confirmed launch. No request names the partner.

| Operation | Plan flag and review view | Confirmation flag | Write view |
| --- | --- | --- | --- |
| Apply one task | `--blocks` / `blocks` | `--confirm-blocks` | `blocks` |
| Undo one task | `--undo-blocks` / `undo-blocks` | `--confirm-blocks` | `blocks` |
| Apply a merge | `--merged-blocks` / `merged-blocks` | `--confirm-merged-blocks` | `merged-blocks` |
| Undo a merge | `--undo-merged-blocks` / `undo-merged-blocks` | `--confirm-merged-blocks` | `merged-blocks` |

The fragment `index` always identifies the original proposal block.
`preview.total` counts the selected blocks. The opaque cursor follows
the order of that selection. Merged fragments retain their `primary`,
`peer` or `both` source. The GUI shows installed indices and pending
selections in the file list. Its separate block review uses the same
indices, receipt and confirmation protocol as the CLI.

### Local edits and limits

- Select 1–128 distinct indices in increasing order, with no spaces or
  leading zeros in the CLI. At most 128 blocks can be active per file.
  A nonempty creation or deletion has one indivisible block. Use whole-file
  review for an empty creation or deletion.
- Only a uniquely aligned local change can coexist with a selection. Sepia
  preserves disjoint local edits byte for byte. It refuses overlaps with
  the chosen blocks, including text already present, and insertions at a
  touched boundary. An unselected local conflict can stay in place.
  Ambiguous or coarse alignments cannot be combined with local drift.
- Input and output must each fit 1 MiB and 65,536 lines. If an individual
  expansion would exceed a limit, include the compensating deletion in the
  same selection. Each response fits 64 KiB of escaped block text.
- The controller recomputes the plan under the vault lock. Confirmation
  binds the session attempt, task(s), permissions, exact original version,
  selected blocks and proposed bytes. It acquires the same read leases and
  uses the same durable publication steps as a whole-file operation.
  Replacing a file with identical bytes invalidates confirmation.
- The same vault prevents competing task installations across launches and
  archives. A task with an active block receipt owns that directory entry.
  Undo all of its blocks before switching views, changing the primary task
  or applying a whole-file change. A later edit to an installed file, even
  on a different line, invalidates undo and further block writes. Preserve
  that file and reconcile it manually.

### Receipts and recovery

Refresh the original task review after every write. `state: "blocks"`
lists `appliedBlocks`, `blockMode` (`file` or `merge`) and `lastAction`.
A receipt stores coordinates and fingerprints. The original task seed
supplies the inverse, so the journal never contains a backup of private
project text. All receipts share the existing 3,584-byte, 24-file budget.
The controller reserves space for the pending operation and future undo
before writing. A large selection can reduce the remaining file count.

A `partial` result or a lost response needs a new inspection. A pending
record has state `uncertain`. Its `appliedBlocks` describe the prior set
and `pendingBlocks` the unconfirmed selection. Preserve the journal and
any surviving `old` or `new` file in the indicated recovery directory.
Neither the pending indices nor the presence of a staged file proves
publication. There is no automatic replay. If an archive operation is in
progress on the partner or the final journal write left a temporary file,
a plain review can still show the authorized recovery details with an empty
revision. Preserve both journal files. Sepia trusts only the committed
intent and never promotes a temporary receipt during review.

An interrupted merge prevents
deletion of its partner archive. Older whole-file intentions lack a target
identifier, so the controller conservatively protects possible matching
filenames on that filesystem while the incident remains unresolved.

**Keep both task histories for combined undo.** Archiving preserves
them. A fresh plan is required after archiving. Deleting either archive
permanently forfeits combined undo without changing the original files.
If the partner alone is deleted, the applying task still holds the file
until its own archive is explicitly deleted. Undo the merge first if you
want to retain that option.

## GIT2-E4 · Choosing blocks in the GUI

In the strict GUI, open **Session → Task workspaces**, choose a completed
task and select **Review changes**. The first screen lists files. Its
checkboxes still apply or restore whole files. For part of a file, use
the buttons on that file. Opening a block review clears whole-file choices.

1. Choose **Review blocks** for this task or **Compare with t2** to combine
   the two proposals (the button names the other task). A path warning can
   refer to a parent directory. Only a shared file qualifies for comparison.
   A failed merge shows why and, for an overlap, up to 128 conflicting
   pairs with their ranges in the common starting file.
2. Select blocks by their zero-based numbers. A merged block identifies its
   task or says **Both tasks**. The compatibility note concerns the whole
   proposal. If a local edit overlaps only part of it, select independent
   blocks and let the plan check them. Local text outside the change stays
   private. Empty creations and deletions require whole-file review.
3. Turn pages with **Previous page** and **Next page**. Your choices follow
   you. A block can span pages. Checking either fragment selects that entire
   block once. **Select page** adds all eligible blocks on the visible page
   when they fit. The counter shows the selection and its limit. A file can
   have at most 128 installed blocks across all confirmations.
4. Choose **Review application plan**. Verify the original project, path,
   task or pair, and every page of the change to be written. Plan pages show
   actual line positions and only changed lines. **Edit selection** discards
   this plan. Only the last page offers **Continue to confirmation**.
5. Check the operation and block numbers. **Confirm application** writes to
   the original project. **Back to plan** and **Close** do not write.
   Once submitted, closing the panel does not cancel the operation.
6. Use **Back to review** to reload receipts. For an installed change,
   open the same view from the same primary task. Check the installed blocks
   to remove, choose **Review undo plan**, review its inverse, then choose
   **Continue to confirmation** and **Confirm undo**. To add other blocks
   instead, switch to **Apply more blocks** when available. Switching
   direction clears the current selection.

After a refused page, refresh and check the new proposal. After a lost or
partial write, check the original file and reload receipts before taking
another action. An uncertain file has no block controls. Preserve the
[recovery files and both histories](#receipts-and-recovery). No change is
retried automatically.
