# Provider subprocess and generated worker configuration

The broker now has an adapter to the pinned provider SDK, a public worker catalog
and a worker extension using the scoped model socket. These components are
packaged explicitly. The production dispatcher is still closed; the native CLI/
GUI capsule fixture is the qualified integration surface. R1 is unchanged.

## Authority and process ownership

`providerAdapter` snapshots one trusted model/endpoint, a resolved API key and an
optional host reasoning preset. Requests contain only an admitted model reference,
messages and a bounded token count. They cannot choose credentials, headers,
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
also have limits. Stdio backpressure reaches the subprocess. The product owner
must still place provider work under native memory/CPU/pid budgets and a watchdog
that can preempt stuck JavaScript. A heap flag and JavaScript timers are not those
OS guarantees. Tests run inside their own budgeted, network-confined unit.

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

The v1 model protocol carries no dynamic thinking/profile/grant updates. Reasoning
is the trusted adapter's static preset. Product profile changes must regenerate
and revoke scopes through the controller; they are not supported sandbox UI
behavior yet. OAuth refresh/persistence, imports, dedicated classifiers and child
profile grants still require their explicit production binding. Existing legacy
profile and login behavior is unchanged.

## Qualification and remaining activation work

Tests use synthetic keys and local endpoints exclusively. They cover real SDK text
and tool events, authority snapshots, absence of inherited NODE_OPTIONS, bounded
frames/streams/requests, diagnostics projection, cancellation and ownership death.
The rebuilt standalone and immutable capsule execute real CLI and GUI RPC calls
through this adapter, with direct persistent writes still refused by the kernel.
The mutation/source receipts are in `.scratch/hardening/runtime-closure/` and the
aggregate result is recorded in `hardening-evidence.md`.

Before enabling strict product admission: provision the durable session catalog
and aggregate budgets, finish bounded workspace persistence, bind actual CLI/GUI
startup and all profile/subagent paths to the native owner, enforce provider OS
budgets, integrate credential refresh, qualify supported interactive terminals and
platforms, then run the release gate. The GLM 5.4 review/retrospective and live
account qualification remain pending under the operator's quota decision. No live
credential was read or paid provider call attempted by these tests.
