# Linux capability preflight

Status: internal H0 diagnostic, Linux amd64 only. It is not connected to CLI, GUI,
child agents or production launch. A successful result does not authorize running
project code. The system sandbox and the remaining H0 integration gates stay open.

`carrier/isolation.Preflight` invokes the trusted static
`carrier/cmd/isolation-probe` executable through bubblewrap. The caller must supply
absolute paths from a trusted immutable local runtime installation. This API does
not authenticate arbitrary launchers or accept worker-selected paths. Dependency
packaging/pinning, supported distribution qualification and user-facing routing
remain subsequent gates; the helper is not added to the released payload here.

The diagnostic mounts only its executable, proc, private devices, temporary space
and an empty private home. It asks for distinct mount, user, PID, network, IPC, UTS
and cgroup namespaces, drops capabilities, sets no-new-privileges through bubblewrap,
requires nested user namespaces to be disabled and clears the environment. The
observed environment must contain exactly the private HOME, TMPDIR, LANG and the
PWD that bubblewrap supplies. It verifies private writes and the executable's
read-only mount. No project, transcript, credentials or provider is involved.

A fixed amd64 BPF filter rejects `getppid` with EACCES as a capability marker. The
parent must observe that syscall succeeding; the child must observe the marker
and seccomp mode 2. **This filter allows other syscalls and is not a worker security
policy.** The helper refuses its own filesystem/fork probes until the marker,
privileges, environment and executable identity/mount checks have passed. Nested
user-namespace creation is attempted by fork/exec before the child Go runtime
starts, because `unshare` from a multithreaded Go runtime is not a valid test.

There is no ordinary-exec fallback. Missing executables/options/kernel facilities,
failed probes, malformed/oversized evidence and process deadlines return a refusal.
The process deadline is five seconds (or an earlier caller cancellation), with a
one-second pipe-drain limit. It does not claim to interrupt blocked kernel I/O in
path inspection. Diagnostics are fixed codes; subprocess stderr is not returned.
Evidence is bounded to 8192 bytes and parsed as one JSON object with known fields,
seven canonical nsfs identities distinct from the caller, and all required facts.
The result is an observation of this probe, not a certificate for later launches.

## Explicit remaining boundaries

- Runtime integrity, every-worker enforcement and policy projection are not
  provided by this diagnostic. A malicious trusted launcher could forge evidence.
- Seven separate namespaces do not prove full network/IPC attack coverage or
  resource budgets. A cgroup namespace is not a delegated/accounted cgroup.
- Passing only the filter in `exec.Cmd.ExtraFiles` is not proof of general inherited
  descriptor closure. Existing deliberately inheritable carrier descriptors must
  be audited and closed by the future worker launch path.
- A bounded trusted probe is not a daemonized-descendant, parent-death, cancellation
  or wedged-worker cleanup qualification. Those require the actual lifecycle owner.
- No seccomp worker policy, provider adapter, filesystem apply, session ownership,
  live provider, supported-distribution matrix or power-loss claim is made here.

## Evidence and sources

The confined local runs used bubblewrap 0.9.0, Go 1.26.11 linux/amd64 and Node
24.21.0. They prove facilities in the tested nested test environment only. Receipts
and source hashes are in `.scratch/hardening/linux-preflight/`; failures and review
limits are summarized in [hardening evidence](hardening-evidence.md).

The design follows bubblewrap's responsibility split: callers define the actual
security policy ([upstream README](https://github.com/containers/bubblewrap/blob/main/README.md)).
The diagnostic filter exercises the kernel filtering mechanism, which by itself
is not a sandbox ([kernel seccomp documentation](https://www.kernel.org/doc/html/latest/userspace-api/seccomp_filter.html)).
The extra PWD and nested-user-namespace behavior were checked against
[bubblewrap's implementation](https://github.com/containers/bubblewrap/blob/main/bubblewrap.c),
in addition to executing the installed tool. These moving upstream references
explain the design; they are not production dependency pins.

## Not the deployment check

This H0 diagnostic is unrelated to `sepia self strict check` of the public strict
binary, which runs the strict carrier's own host preflight (data root, project,
deployment file, embedded receipt, the delegation step's reading of the file) and
starts no namespace, probe or bootstrap. See
[Checking a deployment before a launch](public-sandbox.md#checking-a-deployment-before-a-launch).
