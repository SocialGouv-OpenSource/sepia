# Private session transcript binding

Status: internal Linux component and synthetic real-pi integration, not an enabled
CLI/GUI system sandbox. R1 final review remains blocked and is not part of this lot.

`carrier/sessiond.OpenTranscript` receives an absolute canonical private vault and
an opaque controller-chosen identity (16–64 ASCII letters, digits, `_` or `-`). The
identity is independent of pi's editable JSONL header. The layout is:

```
vault/<identity>/control/owner.lock   # trusted controller, never mounted
vault/<identity>/control/active       # durable owned-run marker, never mounted
vault/<identity>/data/current.jsonl # pi's only selected transcript
```

A successful lease holds a nonblocking exclusive cooperative flock. Existing
managed directories must be uid-owned 0700, the lock a uid-owned regular 0600 file
with one link. Links, special files and exposed entries are refused without repair
or deletion. Only entries created by the current call have their modes set explicitly
through held references, independently of umask; there is no process-global umask
change. Held directory references and inode comparisons preserve the selected
object. Existing lock files are inspected with O_PATH before a normal open, avoiding
activation of a device/FIFO. File and directory sync failures refuse acquisition.
This does not qualify network filesystems or establish power-loss durability.

`Data()` exports a separately opened reference to **only the held data directory**;
closing a data reference does not release the controller lock. A launcher mounts
that descriptor at `/session`, gives pi `--session /session/current.jsonl` and
`--session-dir /session`, and keeps all control resources outside the worker.
`Close()` is idempotent and subsequent `Data()` calls fail. Data descriptors and
existing mounts are not revoked by Close.

## Required trusted-owner preconditions

The vault and all ancestors, including mount topology, must be stable, private,
controller-provisioned resources outside every worker mount. Other controllers
cooperate with this same lock protocol. This helper does not attest filesystem or
mount identities, exclude a hostile same-uid host process, or recover from a host
actor replacing/aliasing vault paths. Descriptor retention protects an already
selected directory from path redirection; it does not authorize reacquisition from
a replaced vault. A filesystem/mount qualification contract is still required.

The lifecycle owner must stop and reap the old worker and all descendants before
closing or reacquiring the lease. Flock success alone is never that evidence.
The internal [owned lifecycle](session-lifecycle.md) now reserves a durable active
marker, supervises namespace init and refuses dirty reopen after a controller crash.
Close refuses a running lease, and verified cleanup consumes it atomically. The
lease alone is not a generation fence or command journal and cannot activate R1.
Worker JSONL cannot mint identity, grants, workspace selection or command authority.

The data tree is mutable worker content. R0 remains the sole transcript writer;
this Go package never reads, rewrites, repairs or forks JSONL. It is not a general
safe reader for files the worker created. Fork identity allocation, recovery
selection, workspace mapping, quota and user-facing resume controls remain open.

## Integration evidence and remaining gates

`test/fixtures/session-lease/main.go` is a test-only adapter which retains the lease
through the native owned lifecycle and waits for its namespace init before normal
cleanup. It is not packaged and has no automatic dirty-session recovery.
`test/e2e/isolated-transcript.ts` runs `piStart` with synthetic settings and a fake
provider inside namespaces, with fresh HOME and environment, capabilities dropped,
no-new-privileges, no external network, private temporary state and read-only
runtime sources. Its explicit writable data mount is made through `--bind-fd`.
The fixture does not install a worker seccomp policy or prove general descriptor
sanitization/resource limits; the H0 diagnostic filter is not reused as a policy.

The regression resumes a transcript in a second real process, verifies its retained
prefix/identity and both prompts in pi's context, starts a distinct third session,
and refuses a corrupted transcript without changing its evidence. Boundary probes
check absence of the vault, another history and the control lock. The launcher
census covers this start, including an alternate launcher. Relevant mutations must
turn the named tests red; results and failed attempts belong in
[the evidence receipt](hardening-evidence.md).

Strict activation still needs the actual controller launch/cancellation/restart
integration, worker syscall policy, final descriptor qualification, qualified runtime and
filesystem provisioning, workspace policy projection, provider-broker wiring,
CLI/GUI/classifier/child regression gates and R1's independent corrective review.
No host workspace mount, permission bypass or fallback is enabled by this helper.
