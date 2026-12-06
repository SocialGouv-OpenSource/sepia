# Provider subprocess and generated worker configuration

The broker now has an adapter to the pinned provider SDK, a public worker catalog
and a worker extension using the scoped model socket. These components are
packaged explicitly. The public strict CLI/GUI dispatcher selects host authority and routes root and
delegated requests through the same bounded model socket. R1 is unchanged.

## Authority and process ownership

`providerAdapter` snapshots one trusted model/endpoint, a resolved API key and an
optional host reasoning preset. Requests contain only an admitted model reference,
messages, a bounded system prompt/tool-schema context and a bounded token count. They cannot choose credentials, headers,
endpoints, executable code, transport environment or SDK options. The owner must
obtain this authority from its approved configuration; this factory reads no
credential store and performs no OAuth refresh or shell expansion.

Each request starts the fixed `provider-host.mjs` with an absolute Node executable,
an empty environment and fixed stdio. Its private input pipe carries the bounded
request and authority. Neither argv nor environment carries the credential.
A separate descriptor remains open in the owner throughout the operation; kernel
EOF when that owner dies stops the provider process. An owner deadline and a
provider-side fallback (one second later) are independent. Abort kills only the
owned child. SDK retries are disabled: a new attempt belongs to controller policy.

The adapter's `settled` promise observes native process close. Finishing an iterator
or receiving the SDK's `done` event is insufficient. The worker holds its final
SDK event until the model channel confirms settlement. HTTP closure is observed
in tests for normal completion, cancellation, deadlines, owner SIGKILL and an owner
suspended by SIGSTOP. These signals target only processes created by the tests.
Local settlement does not certify cancellation or refund of remote billed work.

Requests and responses have byte ceilings; frames, wall-clock time and Node heap
also have limits. Stdio backpressure reaches the subprocess. Strict public startup
always supplies the authenticated native session-controller authority. It starts
one fresh `provider-<random>` cgroup per request: 512 MiB memory, zero swap, 64 tasks,
CPU 100000/100000, plus Node's 256 MiB heap ceiling. A Go timer enforces the request
deadline independently of JavaScript (10 ms–300 s; public default 120 s).

The native owner enters the child atomically into its group. A native PID1 init
in fresh user/PID/mount namespaces links its lifetime to the owner's locked OS
thread, checks the independent lifetime pipe for pre-link owner loss, mounts private
procfs and marks the cgroup tree recursively read-only. A top-level remount alone
is insufficient when a delegated leaf is itself a submount. `mount_setattr` is
required; unsupported setup refuses. Bounding/current capabilities are dropped and
`no_new_privs` set before exec of the fixed immutable Node/SDK path, with empty env.
An inherited amd64 seccomp filter, synchronized across native init threads, refuses
unshare/setns and namespace flags in clone, refuses other syscall ABIs and returns
ENOSYS for clone3. Positive TSYNC failure IDs are refused too. This fence matters:
unprivileged user namespaces can otherwise acquire fresh capabilities and mount a
writable alias despite the earlier read-only view. Ordinary fork/exec and threads
remain usable. It is not a general syscall or io_uring restriction policy.

Completion, cancellation and timeout kill remaining owned descendants and verify
group cleanup before settlement. Owner SIGKILL kills PID1 and therefore its PID
namespace descendants; an empty cgroup directory may remain until the aggregate
public scope is collected. Native owners are themselves within that finite public
scope (4 GiB, zero swap, 1024 tasks, two CPUs, one hour). This is provider resource
and lifetime isolation, not a filesystem/network sandbox for the trusted SDK; the
SDK retains the host controller's filesystem/network authority. The ordinary-mode
adapter without native authority retains its earlier behavior. Tests distinguish
these two paths; strict startup never selects the legacy adapter.

## Public protocol and configuration

The helper supports the pinned OpenAI Completions, OpenAI Responses, Anthropic
Messages and Google Generative AI implementations. Only OpenAI Completions has
been exercised over HTTP in this increment, against a local synthetic server.
Errors and diagnostics from the SDK never cross to the worker. Events project
known public fields; tool arguments and replay signatures survive, diagnostic
metadata does not. Frame/stream bounds apply before forwarding. Worker-facing
failures use the English/French catalogs.

`workerConfiguration` constructs a bounded catalog of admitted public model
metadata and settings with fixed package/extension paths. Host URLs, headers and
credentials are omitted. The catalog is mounted read-only and the worker extension
connects only to `/run/model.sock`. The native fixture also uses `/session` read-only
with the supervised transcript writer. `SessionPaths` and `SessionFolder` preserve
host ownership across real CLI resume and GUI fork/resume.

The public strict controller now binds saved profiles, dedicated classifiers,
stored API/OAuth authentication and existing grants at admission. Reasoning remains
the host adapter's preset. Account/definition/grant revocation is checked during
active work; the worker cannot add authority through the model protocol. Live
profile changes and the legacy subagent grant-approval transport remain separate
work. See [strict session authority](strict-session-models.md) for precise support
and qualification limits. Ordinary profile/login behavior is unchanged.

## Qualification and remaining activation work

Tests use synthetic keys and local endpoints exclusively. They cover real SDK text
and tool events, authority snapshots, absence of inherited NODE_OPTIONS, bounded
frames/streams/requests, diagnostics projection, cancellation and ownership death.
The rebuilt standalone and immutable capsule execute real CLI and GUI RPC calls
through this adapter, with direct persistent writes still refused by the kernel.
The mutation/source receipts are in `.scratch/hardening/runtime-closure/` and the
aggregate result is recorded in `hardening-evidence.md`.

Remaining activation work includes profile/subagent authority projection, credential
refresh, interactive terminals/platforms and the full release gate. The source
reviews and actual qualification are recorded in the hardening evidence/review
logs. No live credential was read or paid provider call attempted by these tests.
