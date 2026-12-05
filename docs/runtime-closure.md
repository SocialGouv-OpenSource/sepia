# Selected files and native resource ownership

This increment adds internal Linux amd64 components. Product admission remains
unchanged: `SEPIA_SANDBOX=required` refuses startup. There is no qualified complete
immutable runtime or production CLI/GUI/broker integration yet. R1 is separate.

## Selected-file projection

`carrier/sandbox.Project` accepts a held source directory, an explicit finite list
of canonical relative regular-file names, limits, and an empty private destination.
The trusted controller supplies this list; this is not a permission-rule compiler.
Excluded names are not enumerated, opened or copied. Selected inodes are pinned
with openat2 BENEATH, NO_XDEV, NO_SYMLINKS and NO_MAGICLINKS before output writes.
Hardlinks, special files, privileged modes and changed metadata are refused. There
is no pathname fallback on an unsupported kernel.

The controller must provision the destination outside the source, without lateral
bind aliases, and keep both its identity and mount topology private and stable.
An ancestry check rejects ordinary descendants, not all possible mount aliases.
Every selected source is independently copied. Metadata before and after the copy
is evidence for that file, not an atomic filesystem snapshot or a transaction over
concurrent writers. A one-byte EOF witness is read but never written past the byte
budget; a zero-size pseudo-file with contents cannot become a valid empty copy.
The held view directory survives renames. Failure may leave private partial output
which the controller owns; publishing or applying edits is a separate operation.

## Resource delegation and admission

`carrier/resource.New` accepts a held, private delegated cgroup v2 parent. The parent
must be a domain with memory, pids and cpu enabled. It never discovers host groups,
enables host controllers or migrates an existing process. The delegation is stable,
exclusive to trusted control code and inaccessible to workers; its ancestors must
remain unfrozen. Provisioning that delegation for the product is still pending.

A newly created leaf receives memory.max, memory.swap.max=0, memory.oom.group=1,
pids.max and cpu.max with a fixed 100000-microsecond period. CPU is bandwidth, not a
maximum total amount of computation; pids includes threads. The accepted memory
range is 16 MiB–1 TiB in 4096-byte multiples, pids 16–65536, CPU quota 1000–6400000
microseconds per period. These are API bounds, not chosen product defaults. Invalid requests are rejected
before creating a leaf; a later kernel rejection and rollback is not equivalent.

Before launch the controls, domain type, empty child-controller set, unpopulated
state and effective unfrozen state are rechecked. Start uses Go's atomic
CLONE_INTO_CGROUP, preserves the caller's SysProcAttr and restores it afterwards.
Only cmd.Start or immutable.Executable.Start may be used as the starter; an error
must mean no successfully started child. No post-launch migration or fallback is
provided. The budget descriptor is never delegated to the worker.

Allocation rollback owns the leaf as soon as mkdir succeeds. Failure to complete
cleanup returns a non-nil Group plus an error; retain it and retry Close. Close
never signals processes, and refuses populated, replaced or unremovable leaves.
Only newly created entries have their modes normalized against restrictive umasks.
Storage limits and bounds on preparation work require additional mechanisms.

## Native session ownership

WorkerSpec.Resources is optional for existing component callers. A future strict
product builder must require a qualified budget rather than silently choose nil.
StartWorker transfers the budget and transcript lease together after creating the
dirty marker, and places namespace init in the group before running its code.
After a verified reap it closes the budget before removing the marker or releasing
the transcript lock. Failed cleanup keeps a Worker for RetryCleanup.

On nil Worker plus an error, callers must idempotently Close both input objects
and recreate them before retrying: rollback may already have consumed them. On a
non-nil Worker plus an error, cleanup belongs to that Worker. A deadline expiring,
a signal, UI child exit or closed pipe does not establish completed cleanup.

## Evidence and limits

The confined tests exercise real disposable cgroup v2 leaves: atomic placement,
process denial with EAGAIN and pids.events, OOM counters, CPU throttling, changed or
frozen admission, descriptor exhaustion after creation, restrictive umasks, and
idempotent cleanup. Quota helpers have an outer process deadline covering Start.
Tests never discover or signal unrelated PIDs; timeout signals the helper's private
PID-namespace init through its atomically acquired pidfd. Its death removes all
descendants. The external test owner supplies a new disposable delegation per run
and removes leftover empty fixture leaves if the helper is killed. Membership
oracles require a canonical SEPIA_TEST_CGROUP path below /sys/fs/cgroup whose v2
mount root matches the visible cgroup namespace. Without explicit delegation, live
quota tests skip: that is not qualification.

Native tests observe exact descendant membership, refusal before a program starts,
cleanup after reap, retention on an unremovable empty cgroup child, retry, and
cancellation before/after reservation. The init's placement before its first code
follows from clone3 use; there is no separate init-entry measurement in this lot.
The source-duplication test proves the helper's ownership after caller close; it
is not a deterministic concurrent-close test inside Project itself.

Projection tests include a real same-device bind mount, excluded-file inotify
with a positive control, independent copies, preflight-before-write refusal,
canonical names and budgets, empty files, and the zero-size pseudo-file regression.
Mutation and type-check results are recorded with immutable source hashes under
`.scratch/hardening/runtime-closure/`; do not credit a skipped or interrupted run.
Astra's reviews are static and separate from the author's executed controls.

An isolated build experiment produced a static bubblewrap 0.13.1 with libcap 2.78.
It is not a packaged runtime capsule or an activation gate. The persistent offline
build recipe, complete immutable loader/library/tool closure, bounded private
filesystem, real broker and CLI/GUI host/guest session mapping remain outstanding.
