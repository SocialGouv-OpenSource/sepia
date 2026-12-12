# Task workspace observations (GIT1)

This first increment attaches an existing project-relative directory to a pending
Ultracode task after an explicit operator confirmation. It records the selection
and lets the operator inspect whether the recorded device/inode still matches after a
restart. It does not create a Git worktree, launch a delegate, grant filesystem
access, lock files, apply edits or restore a checkpoint.

## Contract

- `/ultracode workspace` lists saved selections. `/ultracode workspace attach t1 path`
  attaches a directory; `/ultracode workspace inspect t1` checks its current identity.
  The same bounded commands are available in CLI and GUI.
- Attach requires an idle interactive coordinator, a stopped workflow, a pending
  task without an attachment, and the same branch/run snapshot throughout consent.
  The existing root serializes and persists the task revision before acknowledgement.
- Paths are relative descendants of the current project, at most 1024 UTF-8 bytes
  and 32 components. Directory traversal follows no symlink. No directory listing,
  file content, Git configuration, hook or Git command is read or executed.
  This inspector requires Linux with `/proc`; other platforms refuse explicitly.
- The current read policy must permit every component before inspection. The record
  contains the relative path and device/inode identities of root and selected folder.
  Device/inode comparison does not prove continuous identity across inode reuse.
  `team_tasks` shares only the consented historical relative path, like a task title;
  its presence does not mean inspection succeeded or grant current access. Internal
  device/inode fields are omitted from all tool/pipe replies.
  A changed permission, removed/replaced root or directory refuses confirmation or
  is reported at inspection; no permission is restored from the record.
- At most 16 attachments per workflow; equal/overlapping declared paths or identical
  selected directory identities are refused. This is bookkeeping within one workflow,
  including its retained completed tasks, not a filesystem reservation against other
  workflows, sessions, users, mounts or agents.
- Restore validates bounded metadata only; it performs no filesystem operation.
  Continuation carries the observation, never reattaches or starts an effect. Inspect
  is explicit and read-only. `--no-session` observations remain ephemeral.
- In a strict session only a directory already projected into the current workspace
  can be inspected. Host worktrees and sibling projects remain inaccessible. Directory
  identity may change when the strict workspace is rematerialized; that is reported,
  not silently accepted as the old directory. New attachments also refuse a root
  identity inconsistent with earlier selections in that workflow.

## Following increments

GIT2 requires a trusted owner capable of provisioning one separately confined writer
workspace and binding delegation/recovery to it. Merely changing agent cwd leaves its
project authority unchanged. Creation must avoid project-selected Git hooks, filters,
configuration and transports; unsupported layouts must refuse explicitly.

UNDO requires bounded file preimages, an explicit preview, live permissions and
conflict checks at restoration. It must state shell/subagent coverage and uncertainty,
with no automatic application, merge, deletion or R1 replay. These capabilities are
not delivered by GIT1; each needs its own contract and qualification.

## Qualification and delivery boundary

The checkout passes type checking, 450 distinct unit tests and 29 E2E cases:
four new CLI/GUI/native-terminal scenarios plus 25 existing Ultracode regressions.
One existing devbox-dependent unit case skips. The tests use synthetic homes and
providers, private PID/network namespaces (loopback only), a read-only host and
2 CPU / 4 GiB / no-swap child budgets. Initial tests mount the checkout read-only;
the mutation campaign uses one disposable source copy under the shared heavy lock.
Both have a disk watchdog and descriptor-based cleanup after settled teardown.

Source and proof review by Sol found no high or critical issue after corrections.
The mutation campaign passes all 196 affected catalog entries, including 18 new GIT1 unit entries
and four E2E entries. The 22 new entries represent 20 distinct injections: two
defects are exercised in both unit and E2E tests. The GUI route witness detects a
missing consent dialog; it does not assert a particular HTTP refusal code. An initial census failure from
a duplicated old rollback anchor is retained; the corrected census confirms that each of 6523 entries finds its anchor
exactly once in its source file. No earlier failed control is counted as a pass.

These are checkout tests, not a new installed or immutable strict-runtime delivery.
Native strict acceptance and the full standalone wave gate remain due before the
next integration. Main and the installed product remain at the delivered UDM/NAV
wave (main documentation f8e75ed, product 4782c78). No push or R1 activation.

Compact evidence is retained under
`~/.codex/sepia-recovery/ultracode-workspaces-{light1,check1,qual1}-evidence/`.
The final mutation control took 587.492 seconds, restored all 828 source hashes and
modes, and observed a 171.2 MiB peak scratch allocation (12 GiB monitored ceiling).
Its compressed log SHA-256 is
`459eb6630a626610c25fb0a4b99f21bb6b6f189834018cc8b827d69a6dfbf9c6`.

The owned scratch and admission lock were removed by descriptors after scope
shutdown; the qualification slot is released. The feature worktree remains for
review and the next coordinated integration. Compact receipts are retained.
