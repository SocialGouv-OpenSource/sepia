# Product sandbox admission and native bootstrap

This increment is not an enabled product sandbox. `SEPIA_SANDBOX=required` makes
real carrier, desktop and GUI startup refuse with `SEPIA_SANDBOX_UNAVAILABLE`.
There is no qualified product runtime to admit yet. Only an absent variable selects
the existing runtime; every other value, including an empty value, is refused with
`SEPIA_SANDBOX_SELECTION`. Neither a caller-supplied path nor a worker's claim can
satisfy admission. Unsetting this variable uses the historical runtime and does not
provide system isolation.

## Product entry points

The carrier checks admission before parsing, management commands, store extraction,
agent defaults or interface locks. Thus `self launch` cannot reuse an existing
historical GUI under a required selection. The desktop checks before looking for
its sibling carrier, reading state or contacting an existing interface. This also
refuses management/help commands while the variable is present.

The GUI command checks before validating launcher paths; `startGui` also checks
before generating credentials, making state directories or opening a listener.
A worker environment may require isolation but cannot cancel the host's selection.
No HTTP field enables or downgrades this policy. The choice governs this startup;
it does not retrofit or shut down an already running historical interface.

Future strict admission must dispatch separately to the native owner before legacy
startup effects. Making this refusal return success and falling through to the
existing startup path would not activate confinement.

## Immutable native image

`carrier/immutable.Seal` takes a held regular source, exact bounded size and a
trusted SHA-256 digest. It copies into executable memfd, fixes mode 0500 and installs
WRITE/GROW/SHRINK/EXEC/SEAL seals. It then verifies the immutable backing's size,
mode, digest and ELF64 little-endian amd64 ET_EXEC headers, rejecting PT_INTERP and
PT_DYNAMIC. Unsupported executable memfds or host policy restrictions fail closed.
The kernel remains the final validator of a runnable ELF image.

Start uses an explicit final `exec.Cmd.ExtraFiles` slot, avoiding collision with
Go's descriptor remapping. The trusted bootstrap inherits its image FD and must
close it or set CLOEXEC before delegating. This is not a generic untrusted exec
API. The native session init applies that closure before its program starts; its
life pipe and declared worker descriptors remain separate. The optional InitImage
and legacy absolute Init are mutually exclusive. No pathname fallback is attempted.

The standalone task builds our static Go init and packages it at
`libexec/session-init`, outside the public search PATH. The trusted payload manifest
covers its bytes like every other file. The build tool's optional `--session-init`
parameter and interpreter check are not general runtime qualification of arbitrary
ELF files. The synthetic packaging fixture proves transport and manifest inclusion;
execution qualification must use the actual compiled helper. The payload now explicitly carries the owned model channel, generated public
catalog, worker proxy and trusted provider subprocess modules. These are source
components for the dispatcher; no credential is embedded and the R1 command
journal remains unshipped/inactive.

## Fixed worker syscall policy

`linux-amd64-print-rpc-v1` is an allowlist with a default EPERM result. It rejects
non-amd64/x32 ABI, additional namespace creation, kernel administration and network
socket families other than AF_UNIX. clone3 returns ENOSYS for libc's clone fallback.
Only bounded inspection/nonblocking terminal ioctls and selected prctl operations
are admitted. In particular terminal injection and changing dumpability are denied.
Apply sets no_new_privs and uses seccomp TSYNC; a nonzero offending-thread result
is a refusal even without errno. The tests keep a different OS thread alive before
installation and verify inherited policy after child exec.

This policy cannot inspect path pointers. It does not replace private PID/mount/
network namespaces, capability dropping, descriptor closure, filesystem projection,
resource limits or an authenticated broker endpoint. Its ordinary file and process
operations are safe only within those surrounding constraints. Runtime additions
require review and tests, not automatic broadening. FIONBIO and TCGETS2 were needed
by the actual Node CLI/RPC pipe setup. They do not inject input or change terminal
line discipline/settings; FIONBIO changes the descriptor’s nonblocking mode.

## Qualification still required before activation

The complete-capsule CLI/GUI fixture combines the sealed native init, read-only
runtime, fixed filter, native owner and SDK broker against local synthetic HTTP.
It now calls the shared native product controller with permanent catalog
reservations and a private persistent workspace backed by an actively bounded
tmpfs. The fixture still supplies the trusted artifact receipt, public settings
and explicit test cgroup. Public startup dispatch is not enabled. See
`product-provisioning.md` for the reservation and publication contracts.

Before admitting a real product session, provide and qualify:

1. An immutable runtime closure, including the prepared mount launcher, Node,
   loaders/libraries and approved tools. A checked path and store flock alone do
   not prevent same-uid byte replacement.
2. A stable private filesystem, authorized workspace projection, generated worker
   agent configuration, minimal devices/proc and a fully qualified final FD set.
3. Enforced memory, process and CPU resource budgets before the first worker.
   A cgroup namespace is not a resource budget.
4. Host-owned credentials and a real bounded model broker, including classifier
   and granted child paths, cancellation and settlement.
5. Host/guest transcript mapping and opaque session/fork identities in the actual
   GUI owner, preserving ownership until verified native cleanup. RPC stdout and
   a UI child-exit event do not certify cleanup.
6. Interactive terminal and supported-distribution qualification, then the release
   gate. R1 replay/admission remains separately blocked and is not retried here.

Sources: [Linux executable memfd policy](https://docs.kernel.org/userspace-api/mfd_noexec.html),
[Linux seccomp filter contract](https://docs.kernel.org/userspace-api/seccomp_filter.html).
