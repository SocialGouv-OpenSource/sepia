# UNDO-A — One private checkpoint for a strict workspace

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

## Remaining work

Before enabling this in the product, provide an explicit slot migration
and exit policy, a permission-filtered file preview, selective restoration
with a fresh conflict check, and crash recovery for that transaction.
Qualify real edits from the shell and subagents in both interfaces. A
checkpoint must never authorize command replay or writes to the original
project.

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
