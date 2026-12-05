# Selected files and native resource ownership

This increment adds internal Linux amd64 components. Product admission remains
unchanged: `SEPIA_SANDBOX=required` refuses startup. A complete pinned pi runtime
is now built and mounted read-only by native init, with real CLI/resume and GUI RPC
tests through a synthetic broker. Production activation and provider integration
remain pending. R1 is separate.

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

The earlier static-launcher experiment is now a persistent offline build recipe
and a native mount path, described below. This does not activate the product
sandbox or establish quotas on persistent writable files.


## Sealed archive component

`carrier/capsule` provides an internal Linux amd64 archive boundary, not the
complete runtime or a product launcher. Snapshot copies a regular input into a
non-executable memfd, seals its content, length and executable mode, then compares
SHA-256 against a digest supplied by the trusted controller. ReadSealed duplicates
an inherited FD atomically before inspecting it; an unexpected FIFO cannot block
admission. Borrowed FDs remain owned by their caller. Archive.Close and separately
owned read-only Descriptor references have distinct lifetimes.

Limits bound physical archive bytes to 2 GiB, logical file bytes to 1 GiB, entries
to 65536 and path depth to 64; callers supply smaller positive budgets as needed.
These are API ceilings, not product defaults. Preparation and memfd pages consume
controller resources; a worker cgroup does not retroactively bound them.

The archive grammar is USTAR regular files and explicit directories only. Parents
must precede children, names must be canonical, and duplicate names, links, special
files, privileged or writable modes, auxiliary PAX/GNU headers, nonzero padding,
and incomplete terminators are rejected. The writer must fail on names that USTAR
cannot represent; there is no extended-format fallback. File modes are 0444 or
0555, directory modes 0555. Ownership and timestamps in source headers are not
restored. Every physical header is checked before the general tar reader sees it.

The required `libexec/bwrap` member is at most 16 MiB. Its ELF64 little-endian
amd64 ET_EXEC header and at most 1024 program headers are read directly within the
member. PT_INTERP and PT_DYNAMIC are refused; file/memory extents and segment
alignment are checked, and the entry must lie in file-backed executable PT_LOAD
bytes. Section tables are neither read nor decompressed. This structural check is
not a bwrap identity or behavior attestation: the controller must authorize the
digest of a separately qualified build, and the kernel remains the execution
validator. The fixed ELF fixtures in tests are never executed.

Expand writes each held member into an empty private 0700 root owned by the caller,
with normalized modes and synchronized regular files. The controller must keep
that root and mount topology private and stable. A failure can leave partial
private output; there is no publication or implicit rollback. **The caller must
mount the finished private filesystem read-only before starting any worker.**
Files with 0444/0555 modes alone are not immutable against their owner.

This component is not imported by the native init or CLI/GUI. The persistent
static-launcher build recipe, loader/library/tool closure, read-only mount,
filesystem quotas and product broker/session binding are still outstanding.
The two static Astra draft reviews and executed regression/mutation evidence are
kept under `.scratch/hardening/runtime-closure/`; the deferred GLM review remains
separate. No R1 review result or product activation follows from this component.


## Offline runtime build

`scripts/static-launcher.py ARCHIVES NEW_OUTPUT` accepts only the pinned release
SHA-256 identities for bubblewrap 0.13.1 and libcap 2.78. It checks a bounded regular
input through one no-follow descriptor, then extracts those same verified bytes.
Only files, directories and the two known license aliases are materialized. It
builds with explicit compiler arguments and a private, minimal environment, checks
static amd64 program headers, and saves licenses and a build manifest. No fetching
occurs. Run the recipe in the build confinement; it is not an installer.

`go build -C carrier -o ../.scratch/runtime-pack ./cmd/runtime-pack` builds the
archive assembler. Its arguments are `PAYLOAD STATIC_BWRAP NEW_ARCHIVE [TOOL...]`.
The payload goes under `/opt/sepia`; the static launcher is `/libexec/bwrap`.
The packer resolves ELF interpreters and DT_NEEDED libraries from bounded program
headers without executing inspected inputs or invoking ldd. Source inputs and
symlink topology must remain trusted and stable throughout this build. Relocated
payload libraries and individual absolute system/Nix library files are copied;
no host `/usr` or `/nix` tree is exposed to the worker. Unsupported relative search
roots fail. An entirely empty RPATH/RUNPATH is ignored, matching glibc's
[decompose_rpath](https://codebrowser.dev/glibc/glibc/elf/dl-load.c.html); empty
components in nonempty paths are rejected. Foreign npm prebuilds stay opaque data.

Sorted USTAR entries have modes 0444/0555, normalized metadata and explicit parents.
Existing output files are never overwritten, even if a later manifest write fails.
A private partial new output may remain on failure; only a successfully admitted
archive may be published. The sidecar records archive and member digests, byte and
entry counts, modes and source paths. It is build evidence, not an authority that
an untrusted worker may choose. Product packaging must bind the accepted digest
and ship the launcher and runtime licenses.

This closure is for the pinned payload and explicitly selected ELF tools. It is
not a general Linux distribution: arbitrary script interpreters, dlopen assets,
Git external helpers, compiler toolchains and CA data need explicit inclusion and
qualification before their use. The exercised tools are Node/pi, ripgrep, fd,
Bash, Git's built-in hash-object and env. Passing `git hash-object` does not qualify
all Git subcommands or networking.

## Native read-only mount

`WorkerSpec.Runtime` requires a sealed init image, a resource group and the fixed
launcher path `/libexec/bwrap`. The owner sends a separately owned sealed archive
FD and copied identity/limits to init; closed or invalid archive metadata fails
before reservation. `RuntimeBytes` bounds tmpfs allocation (1 MiB–2 GiB, page
aligned) and must cover logical archive bytes. Filesystem overhead can still make
expansion fail closed; this is not an allocation guarantee.

Inside its already private mount/PID namespace, trusted init mounts a new tmpfs
on `/mnt` with size and inode ceilings, revalidates the sealed archive, expands it,
remounts it RDONLY/NOSUID/NODEV and verifies the held mount's flag. The native test
tries create, chmod and unlink before bubblewrap exists; all fail with EROFS.
Init closes the archive FD before the static launcher runs and shifts only the
explicitly assigned worker descriptors. Archive preparation in the controller is
not charged retroactively to the worker cgroup.

The caller still supplies bubblewrap arguments. A strict product controller must
construct a fixed mount/environment policy from authorized held inputs; arbitrary
worker-supplied arguments are not acceptable. The qualified test layout uses the
capsule as root, private proc/dev/tmp/agent, no IP networking, the existing syscall
filter and dropped capabilities. No host directory descriptor is left in Node.

## CLI, GUI RPC and broker qualification

`test/fixtures/capsule-session/main.go` binds this native owner to real pi print and
RPC sessions. `test/e2e/runtime-session.e2e.ts` exercises CLI restart with preserved
transcript prefix and the real GUI `ThreadChild` RPC/trust/stop path. Both use a
scoped `modelLease`; GUI stop revokes it and observes provider cancellation before
native cleanup releases the transcript reservation. `runtime-launch.ts` emits only the synthetic test argv, executable and direct
persistent-write refusal to the captured test diagnostics, proving the actual CLI
and RPC entry used. This dedicated census cannot replace the sealed entry with
the mutable outer launcher used by the general suite.

Earlier cases use a synthetic adapter; the added generated-config case runs the
real pinned SDK through the trusted subprocess against local synthetic HTTP.
The session view is read-only and writes use the supervised content-quota backend
in [persistent transcripts](persistent-transcripts.md). The host/guest mapping is
qualified through CLI and real GUI fork/resume. The project now uses a bounded private tmpfs and persistent generation publication
through the shared native controller. Global content/entry reservations include
its staging overhead; see [product provisioning](product-provisioning.md).

The helper reports resource/lease cleanup failures and is not a product entrypoint.
No browser rendering, interactive terminal, live account, OAuth refresh or dynamic
classifier/child-profile qualification is inferred. Strict admission still refuses
instead of falling back to an unconfined worker.

Next product work: package the authorized capsule and licenses, connect the
provisioned durable catalog to the actual CLI/GUI catalog and install the native product
dispatcher using the generated catalog, session mapping and provider adapter.
Provider work needs native OS budgets and the trusted auth/profile/grant lifecycle.
The SDK's stream/result completion alone never releases a broker slot: the adapter
waits for native close. See [provider broker](provider-broker.md) for its explicit
scope and evidence. GLM 5.4 review and the retrospective remain deferred to this
evening under the operator's decision.
