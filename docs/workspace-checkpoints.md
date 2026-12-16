# UNDO-A and UNDO-B — Private workspace checkpoints

This is an internal Linux/amd64 controller API. The installed CLI and GUI
still use ordinary workspace admission. A launch, a conversation fork or
a session resume never requests a file restore. GIT2-C task application and
undo keep their separate operator confirmation and host file checks.

## Ownership and lifetime

An owner that opts into `PrepareCheckpointWorkspace` must use it on every
subsequent opening of that slot. It can start with an existing ordinary
projection or a fresh selection. The project identity, selection and limits
must still match the original binding. Once a pair is stored, the ordinary
opener and older binaries will refuse the extra entries. Do not opt in an
identity still used by a controller that only supports ordinary admission.

The checkpoint belongs to a private workspace slot. It spans one worker
lifetime, potentially many prompts. A successful capture sees the final file
effects of edits, shell operations and child processes in that workspace.
It cannot distinguish who wrote a file, reconstruct intermediate writes or
recover external effects. Isolated task attempts keep their own baseline.
Only the current generation is ever used to seed a worker.

The owner holds the existing cooperative slot lock. The vault and its
ancestors must stay private and stable. A process with direct access to
the owner's storage could rewrite both files and evidence. The receipt is
a freshness check within that trust boundary.

## Two generations and failure handling

1. At admission the owner fingerprints the current tree, including the first
   projection. On subsequent openings it checks both trees against the private
   receipt. The scan pins each entry without following links or crossing mounts,
   checks its kind, ownership and link count, and enforces the original depth,
   entry and byte limits separately for each tree.
2. Before launch, `PreviewCheckpoint` rechecks the pair. It reports a revision
   and counts of added, removed, modified and mode-changed regular files.
   A content and a mode change can both count. Renaming a file counts as a
   removal and an addition. Directory metadata participates in the revision.
   An empty revision means no checkpoint is available. Preview does not read
   the project's live files or return file names, contents or tool arguments.
3. Only a started worker with a verified mount handoff reaches rotation.
   After reap and cleanup, the owner revalidates the old pair, moves the older
   tree into `pending`, verifies it there and frees that space before writing
   the next image. Opening or abandoning a launch preserves the previous pair.
   **A later capture failure can cost the older checkpoint.** The two reserved
   generations suffice even when both trees are full.
4. The owner synchronizes the staged image, checks its pinned directory and
   the seed again, exchanges the two directories atomically and rechecks both
   images in their new locations. The receipt binds their order and the
   workspace binding with SHA-384. The lifecycle marker stays until durable
   completion. Uncertain publication requires explicit recovery. A cleanup
   retry cannot rotate the pair twice.
5. Existing maintenance archives the entire reservation, including retained
   evidence. Its explicit restore copies the committed workspace and binding
   into a clean slot. The original archive keeps the previous generation.

## UNDO-B — Review and restore selected files

Call `ReviewCheckpoint(ctx, policy)` on an idle, opted-in slot before
exporting its seed or requesting the catalog. An empty revision means
there is no checkpoint. A pair with no remaining changes still has a
revision. The owner shows the operator the following information.

- Each visible regular file has a path, an opaque ID, current and previous
  modes and a text diff in the direction of the proposed restoration.
  **Add** recreates a missing file. **Delete** removes a file that appeared
  after the checkpoint. **Modify** restores content, permissions or both.
  Review both sides of a rename separately. Removing a file leaves its
  parent directories in place.
- A missing parent appears in `createParents` in creation order and
  requires its own grant. It will be private (0700). Existing directories,
  including empty ones, keep their current modes. A file replacing a
  directory or a directory replacing a file blocks the affected paths.
- The owner sees only a count for blocked files. Built-in path exclusions
  from task review apply before policy callbacks. The owner must also
  authorize reading both versions and the proposed write. It must keep
  the paths and diff away from workers and logs. A policy error discards
  the entire result.
- Review refuses more than 128 changed files. Each version must be UTF-8
  text without NUL and at most 64 KiB. Only complete diffs fit, within
  8,192 rendered lines per file and 256 KiB across the review. Paths are
  sorted. The owner must display the modes even for an empty text diff.

### Consent and conflicts

Supply the review revision and a nonempty selection of distinct IDs in
`CheckpointSelection`. Set `Confirm` only after the operator has confirmed
the specific changes. `RestoreCheckpoint` takes no replacement content or
destination paths. It refuses to run on a lease that exported a seed or
requested a catalog. Close and reopen the opted-in slot before reviewing
again in that case.

The SHA-384 review revision binds the pair, policy version, visible IDs
and proposed parent creation. Any change in **either generation**,
even to an unselected file, invalidates the review. The binding, receipt,
workspace state and permissions are checked again before the exchange.
On a stale review, show a fresh preview and ask again. Never resubmit the
selection automatically. The returned revision identifies the resulting
pair for `PreviewCheckpoint`. Further changes require another review.

The owner supplies a coherent version of all rules. Pin that snapshot
or advance its revision on every change, including a revoke and regrant.
Callbacks must be local, side-effect free and independent of the slot
locks. The final successful policy version check authorizes publication.
An owner that must serialize revocation with the filesystem exchange
takes its policy read lock **before** calling the API and holds it through
return. All writers to this slot must honor the same slot lock.

### Publication, space and interruption

1. Build a full private image in `pending`. Copy the selected files from
   `previous` and everything else from `current`, omitting selected
   deletions. The live project is never a source or destination. Each
   image must fit its own limits. Together the three trees must fit the
   existing two-generation reservation in both entries and bytes, roots
   included. A large pair can therefore return a capacity error even for
   one small edit. No older checkpoint is evicted to make room.
2. Sync the image, recheck it against the plan, revalidate the two inputs
   and publish with one directory exchange. Cancellation before publication
   discards the private copy if it can be identified safely. Cancellation
   after exchange cannot interrupt completion. The previous checkpoint is
   retained for further selections.
3. Recheck all three trees. Publish the new receipt through `undo-v1.next`,
   synchronize the directory, remove the displaced generation by verified
   identity and update the worker seed. A failure during publication
   leaves the handle unusable. **A recovery error can mean the selected
   files already changed.** Inspect the slot before taking further action.
4. An interrupted transaction with staging still present requires explicit
   maintenance. Release archives the slot with the evidence still on disk.
   Maintenance restore copies only the generation named `current` and its
   binding into a clean workspace. Depending on the interruption point
   this can be the pre-exchange or post-exchange image. The archive keeps
   the other evidence. Recovery never replays a selection or command.

## Remaining work

Before enabling this in the product, define slot migration and exit,
connect the CLI and GUI to the trusted policy and confirmation flow,
and qualify shell and subagent edits through both interfaces. The native
API grants no authority to replay a command or change the original project.

## Focused qualification of `816a024`

The first-seed test reproduced a missed in-place edit before the fix.
It now refuses the stale image before publishing anything. Other tests
change each side of the exchange, exercise the tmpfs handoff, check the
two-generation limit and verify the archive and restore boundaries.

Type checking passed. The carrier suite reported 389 passes and 11 skips
before the capsule build. With the new capsule all 90 sessiond tests and
all ten session end-to-end cases passed. The latter exercise normal
startup and resumption. The opt-in calls have native test coverage only.
All 42 affected mutations were detected, including 29 new cases. All
7,034 mutation anchors matched once before and after the run. Sol
reviewed the changes in three rounds. This branch has no standalone
release qualification yet.

## Focused UNDO-B qualification of `d0ccbdc`

Sol reviewed the implementation in three rounds. Native tests exercise
the preview, concurrent edits to either generation, revocation during
preparation, exact quota boundaries and failures before and after the
exchange. An injected receipt collision also checks that a failed handle
cannot supply the next worker with a seed.

TypeScript passed. The carrier suite reported 406 passes and 11 skips
before the capsule build. With the rebuilt capsule, 107 sessiond tests
passed without skips, including all 29 checkpoint tests. The ten
end-to-end cases used a scripted provider and covered ordinary CLI and GUI
sessions. Checkpoint selection itself has native coverage only. All 91
affected mutations were detected, including 49 new ones. The full catalog
had 7,083 unique matches before and after the run. The first pass caught
89 of 91. The second pass fixed an unused import in a mutation and tested
that a refused file never triggers a grant request for a missing parent.
Only the test and its mutation catalog changed between passes. The full
standalone gate and live provider tests remain outside this qualification.
