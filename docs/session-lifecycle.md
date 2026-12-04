# Owned Linux session lifecycle

Status: internal Linux amd64 owner, with real pi print and GUI/RPC integration
through a test adapter and synthetic broker. The default CLI carrier and GUI server
have not activated strict isolation. This component is independent of the blocked
R1 command-journal review and cannot enable its durable acceptance contract.

## Ownership and launch

`StartWorker` accepts a held `TranscriptLease` and a trusted `WorkerSpec`. The
controller supplies immutable qualified absolute init and prepared-launcher paths,
argument and descriptor tables, file-only stdio, and a 1 ms–24 h limit. No environment
is inherited. This API is not a public arbitrary-program launcher or policy compiler.
The vault, ancestors and mount topology retain the private stable provisioning
preconditions of [the transcript lease](session-transcript-binding.md).

Before creating `control/active`, the owner allocates both liveness-pipe ends and a
held directory descriptor for synchronization. Exclusive marker creation, private
mode, content sync and directory sync precede spawn. An existing marker is refused
without repair. Allocation failures before marker creation leave an idle lease.
A known-no-child failure rolls back only this call's marker, checked by inode, while
holding the flock. If rollback cannot be confirmed, StartWorker returns a non-null
Worker **and** an error: Done is closed and RetryCleanup retains ownership until the
post-unlink directory sync succeeds. The caller must handle this error/handle pair.
Cancellation observed during reservation takes this same no-spawn rollback path.

A successful start creates the trusted init as PID 1 in fresh user, PID and mount
namespaces. UID/GID 0 there map only to the caller's host IDs; the init needs its
owned namespace capabilities to install private propagation and its own proc mount.
The prepared inner launcher is responsible for dropping worker capabilities and
applying all filesystem, network and syscall policy. Raw arbitrary worker code must
not be used as WorkerSpec.Program. The fixture uses bubblewrap with separate worker
namespaces, all capabilities dropped, disabled nested user namespaces and private
mounts. Neither init nor the fixture constitutes a qualified production policy.

## Stop, crash and cleanup

The parent acquires a pidfd atomically with clone. Stop closes its dedicated
liveness writer and signals that pidfd; it never looks up a child-reported PID.
Only the owner holds the writer. Init watches EOF independently of program I/O and
has its own deadline; EOF exits 125 and the deadline exits 124. Go's Pdeathsig parent
check crosses PID namespaces and is intentionally not used. Init first marks
undeclared descriptors close-on-exec with close_range; the liveness read end is
never delegated, and only the explicit file table is remapped for the launcher.

When the principal exits or init is killed, namespace-init teardown terminates its
remaining descendants. The parent's single direct init waiter is the cleanup
oracle. A stop request, output EOF, broker revocation or elapsed caller wait is not
proof of reap. A missing process state retains marker and lock. Verified nonzero
exit is still reap evidence. Marker removal, directory sync and final lease
consumption occur under the held ownership; consumption and close are atomic with
respect to another StartWorker. A failed post-unlink sync keeps the flock and a
retry resynchronizes even if the marker is already absent.

Controller death closes liveness and leaves the durable marker. A new controller
refuses that session until an explicit, separately designed reconciliation flow;
there is no automatic dirty repair or command replay. A crash after verified reap
and before cleanup can also leave a conservative refusal. Filesystem failures and
uninterruptible kernel operations preclude an unconditional wall-clock termination
promise. CPU, memory, process and storage quotas need separate resource controls.

The supported contract relies on the kernel's namespace-init teardown ordering,
Go's atomic pidfd start/wait behavior and the exact trusted binaries. The design
review references [Go's fork code](https://go.dev/src/syscall/exec_linux.go) and
[Linux namespace teardown](https://github.com/torvalds/linux/blob/v6.8/kernel/pid_namespace.c#L174-L257).
The local bubblewrap feature set must be qualified directly: a version string alone
does not establish support for descriptor mounts such as `--bind-fd`.

## Model capability and integration

`modelsUntilExit` binds a host-issued ModelLease to the ChildProcess actually
spawned by the host. Exit, error, close and explicit cancellation revoke it
idempotently, including a child already exited when bound. ThreadChild accepts
this capability only in the trusted Launch result, never from an HTTP field. GUI
stop revokes synchronously before waiting; a rejected launch revokes too. This
ends broker authority, not physical provider settlement or kernel ownership.

The unshipped `test/fixtures/session-lease` adapter uses the same native owner for
real pi CLI print and GUI ThreadChild/RPC. The real worker accesses the synthetic
broker only through its mounted Unix endpoint, writes its private transcript, and
cancels an active broker request on GUI stop. A late connection cannot reuse the
revoked capability. The launcher census includes this native GUI path. These tests
exercise source host code and the selected pi runtime; a cached standalone check
is not a rebuild of the GUI or the native owner into the shipped package.

## Remaining activation gates

- Immutable packaged init/launcher and capability checks on the supported kernels
  and distributions; production carrier and GUI-server launch selection.
- Worker seccomp policy, cgroup/resource limits, final descriptor and mount policy
  qualification, stable local filesystem provisioning and policy-filtered workspace
  projection. Do not mount raw Capture output as a complete authorization policy.
- Real provider adapters and credential-helper refusal; classifier and granted
  child scopes; interactive terminal signals and resize; fork identity/recovery.
- R1 corrective review and journal-owner/storage/UI integration; full release gates.

Evidence and failed attempts are recorded in [the receipt](hardening-evidence.md).
No fallback outside strict isolation, main advance, installation or push is part
of this internal lot.
