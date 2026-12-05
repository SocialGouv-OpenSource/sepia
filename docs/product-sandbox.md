# Product sandbox admission and native bootstrap

The dedicated `standalone:strict` build now carries an authenticated public
bootstrap. With `SEPIA_SANDBOX=required`, that binary dispatches directly to the
native bootstrap before legacy parsing, extraction, defaults or GUI reuse. It
supports bounded print/JSON CLI sessions and `self gui` on explicitly provisioned
projects. It never falls back to historical startup after a strict failure.

Ordinary builds, the desktop shortcut and direct GUI-server startup still refuse
`required`; an absent variable retains their historical behavior. Empty or other
values remain invalid. This increment does not silently change existing users'
mode, install a release, enable interactive terminals or reuse an existing GUI.
See [Public strict deployment](public-sandbox.md) for the build and deployment
contract and the remaining product gates.

## Authenticated host bootstrap

The carrier embeds the complete capsule, its build-produced identity and the
static bootstrap image. It snapshots and seals their bytes before starting a
private user/mount/PID namespace. There is no runtime-path, receipt-path or helper
selection in environment variables, CLI arguments or HTTP fields. The private
host packet and separate owner lifetime pipe are bounded and closed on exec.

The bootstrap creates its own procfs, expands the verified archive into a bounded
private tmpfs, copies the sealed archive backing there, and remounts it read-only.
It builds a union of authenticated library files (different bytes at a colliding
relative name are refused), covers every host library search root with that union,
including absent capsule roots and aliased host directories, and masks
existing loader cache/preload files. Node is executed directly so `process.execPath`
continues to identify Node in provider subprocesses. Invoking ld-linux as the main
executable would break that identity even though the first Node process runs.

The fixed host entry constructs the prepared controller, model broker and public
worker configuration from private administrator deployment settings. It launches
only through that controller. The host intentionally retains provider and storage
authority; the independently confined worker receives only its projected workspace,
read-only runtime/transcripts, public settings and scoped broker sockets.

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
tmpfs. The original fixture supplies the artifact receipt and test cgroup; the public
fixture uses the binary’s embedded receipt and private deployment configuration. The strict build now also exercises public startup dispatch. See
`product-provisioning.md` for the reservation and publication contracts.

The opt-in public deployment now includes the immutable closure, read-only host
and worker runtime, persistent quota slots, explicit workspace projection, native
worker budgets, the SDK broker and shared CLI/GUI transcript catalog. Qualification
and deployment limits are detailed in [public-sandbox.md](public-sandbox.md).
Remaining release-wide work is automatic service/cgroup provisioning, interactive
CLI and desktop admission, dynamic classifier/profile/granted-child lifecycles,
provider OS budgets, recovery/apply UX, supported distributions and the full release
gate. R1 replay/admission remains separately blocked and is not retried here.

Sources: [Linux executable memfd policy](https://docs.kernel.org/userspace-api/mfd_noexec.html),
[Linux seccomp filter contract](https://docs.kernel.org/userspace-api/seccomp_filter.html).
