# Execution boundary inventory

Source inspection: 2026-12-04. Reference pi checkout:
`b4afdddf44e059c67ccf5097e5317d913521b470`, version 1.5.2. Installed runtime
artifacts are independently pinned by the payload manifest and R0 source hashes.
Paths beginning `packages/` below are relative to that reference checkout.

This inventory expands ADR 0003. It assigns integration work; it is **not** a
completed executable coverage gate. Literal imports of `child_process` and
`worker_threads` were inspected, including utilities outside the named tools.
Dynamic project code cannot be exhaustively enumerated: it must inherit the
worker's kernel boundary regardless of which language or API starts it.

| Producer | Required placement / remaining integration test |
| --- | --- |
| `carrier/run.go`, `gui/child.ts` | Trusted supervisor creates the worker namespace; qualified embedded pi only in strict mode. Test the actual CLI and GUI entry paths. |
| `extensions/subagents/runner.ts` | Supervisor-created child scope, separate broker authority and transcript owner. Parent environment is not authorization. Test grant, cancellation, sibling separation and revocation. |
| `packages/coding-agent/src/core/tools/{bash,find,grep}.ts` | Confined process tree, including shell substitutions, spawned search tools and descendants. |
| `packages/coding-agent/src/core/tools/{read,write,edit,ls}.ts` | Same confined worker; no reliance on a Bash-only wrapper. Test direct filesystem calls and aliases. |
| `packages/coding-agent/src/core/exec.ts`, `utils/child-process.ts`, `core/package-manager.ts` | Extension execution, package installation and subprocess wrappers stay inside the worker. Hooks and package scripts inherit that boundary. |
| `packages/codemode/src/runtime/{host,worker}.ts` | Worker threads share their parent's confinement; neither thread isolation nor JavaScript VM evaluation is an OS boundary. Test codemode filesystem and subprocess access. |
| `packages/mcp/src/transports/stdio.ts` | Local server and all descendants confined. Remote transport is separately granted; remote server-side execution is outside the local guarantee. |
| `packages/coding-agent/src/core/resolve-config-value.ts` | Configured credential shell helpers must not become arbitrary trusted-host execution through the provider broker. Strict mode needs an explicitly reviewed helper policy or an actionable refusal. |
| `extensions/permissions/classifier.ts`, provider streaming, subagent credential preparation | Fixed provider operations through the scoped broker; no reusable key or configurable authenticated HTTP proxy in the worker. Test all three consumers and cancellation. |
| `packages/coding-agent/src/core/footer-data-provider.ts`, `tui/src/autocomplete.ts` | Git status/branch discovery and completion also spawn processes. Keep them inside; test project Git configuration and hooks. |
| `packages/coding-agent/src/utils/{shell,tools-manager}.ts` | Shell discovery, tool probing and installation stay confined. A version probe must not run a project executable on the host. |
| `packages/coding-agent/src/utils/image-resize*.ts`, `packages/tui/src/terminal-image.ts` | Image worker threads and terminal helper commands stay confined. No inherited host display/service descriptors. |
| `packages/coding-agent/src/modes/interactive/external-editor.ts` | Default editor launch inside the worker. A future host-editor action needs a narrow explicit user bridge; arbitrary editor strings cannot become host commands. |
| `packages/coding-agent/src/utils/{clipboard-command,open-browser}.ts` | No host clipboard/browser IPC in the worker. Preserve user actions through bounded control-plane operations, not a generic opener endpoint. |
| `packages/coding-agent/src/modes/interactive/{interactive-mode,session-share}.ts`, `components/session-selector.ts` | Interactive shell/editor/share/session helper paths are not exempt. Publishing through `gh` remains an explicit user action with separate network/data authority. |
| `packages/coding-agent/src/modes/rpc/rpc-client.ts` | Any runtime-owned RPC child must use the same launch contract or remain within its existing worker scope. |
| `desktop/internal/children`, `supervisor`, `carrier/launch.go`, `carrier/instance/reopen.go` | Trusted lifecycle and explicit native UI actions only; no project-controlled programs or broad inherited descriptors. |

`packages/env`, `durable`, `chord` and `evals` also contain process or worker
launches in the reference repository. They are not listed direct dependencies of
the pinned coding-agent manifest. Before claiming closure completeness, check the
actual transitive payload and optional loaders, and assign every reachable path.
Remote SSH/environment execution cannot inherit a local-machine confinement claim.

## Frozen payload inspection

The frozen H0/R0 candidate payload
`a575f7c72f162e5d4cd40f951ca523658819cc4f6419bba3014c8e6565bbc69f`
contains eight `@earendil-works` packages at 1.5.2: pi-agent-core, pi-ai,
pi-codemode, pi-coding-agent, pi-mcp, pi-schema, pi-telemetry and pi-tui.
There is no separately installed pi-env, pi-durable, pi-chord or pi-evals package
in that manifest. This is a package census, not proof that no equivalent code was
bundled or can be loaded dynamically.

The shipped JavaScript also contains process execution inside provider SDKs:
`dist/bundle/chunks/bedrock-converse-stream.js` includes the AWS
credential-provider-process implementation and its `credential_process` path;
`dist/bundle/chunks/node-KCMANYC2.js` contains Anthropic SDK tool helpers that spawn
Bash and ripgrep and extract downloaded skill archives. Their presence does not
establish that ordinary Sepia model streaming invokes them. It does establish
that importing a provider SDK is not by itself a safe trusted-host execution
boundary.

The broker adapter must expose only the selected streaming/auth operations. It
must neither expose SDK tool helpers nor inherit ambient AWS/configured command
credential chains. An explicitly supported credential helper needs a separate
reviewed launch and file/network policy; unsupported helpers must be refused.
Provider transport configuration belongs to the supervisor, never to the worker's
message payload or project configuration. Add synthetic tripwire tests for those
helper paths before activating an adapter. Do not exercise real host credential
files to establish this boundary.

## Mandatory seams before strict activation

1. **Workspace projection.** `carrier/sandbox.Capture` copies source bytes; it is
   not an authorization or redaction filter. The trusted supervisor must compile
   protected-file and granted-path policy before exposing a view. In particular,
   a secret-bearing regular file inside the project must not become readable just
   because it lies under the workspace root. Never wire raw `Capture(userCwd, …)`
   directly to a worker mount as a complete policy.
2. **Private metadata.** Keep credentials, journal, grants, broker handles and
   other sessions outside every worker-writable mount. The worker's transcript
   content cannot select a host workspace or mint authority. Preserve the selected
   per-owner transcript mapping through resume and fork.
3. **Apply.** Private edits remain staged until a trusted operation checks original,
   current host and private content, revalidates write policy, and reports conflicts
   or uncertain partial application. Capturing files alone does not provide restore.
4. **Process launch.** Bind the view by a held directory, clear inherited environment
   and descriptors, deny host IPC/network, and refuse missing required facilities.
   Qualify seccomp, process lifetime and resource limits before advertising them.
5. **Compatibility.** Qualify Git linked worktrees and dependency symlinks. The first
   capture component deliberately refuses links; this is not yet a usable default
   for arbitrary real repositories. Keep the existing product mode explicit until
   the complete strict path passes its gates.

The next H0 milestone is an actual scripted CLI/GUI/classifier/child exchange
through the broker with cancellation, followed by the same forbidden-access
corpus through all registered local entry paths. A static source census alone
cannot close that milestone.


## H0 diagnostic execution path

`carrier/isolation.Preflight` starts only the trusted static
`carrier/cmd/isolation-probe` executable through a caller-supplied trusted immutable
bubblewrap path. The probe's only nested start is itself with `CLONE_NEWUSER` to
observe refusal before a new Go runtime starts. It runs no project command and
receives no session or model authority. Neither component is wired into the live
carrier, GUI or subagent path. [Its contract](linux-preflight.md) explicitly excludes
worker-policy, inherited-descriptor and lifecycle qualification. Before production
activation, the supervisor must pin/package both runtime artifacts and enforce
isolation afresh for every worker; a prior successful diagnostic is not authority.


## R1 journal core (not integrated)

`supervisor/command-journal.ts` executes fixed, main-qualified SQLite statements
on an exclusive connection supplied by trusted control. It starts no process,
opens no filename and receives no worker-owned authority. Opaque handles bind
commands/generations to canonical persisted payloads. A future adapter must pass
only that payload to transport and report terminal completion, not a prompt RPC
acknowledgement. Private database/WAL/SHM opening, supported storage, Go lifecycle
ownership, old-owner termination and UI response routing remain separate gates.
The component is absent from live CLI/GUI/subagent paths; its corrective independent
review is blocked and must complete before merge/integration qualification.

## S1 transcript binding (not integrated)

`carrier/sessiond` holds a private cooperative lock separately from a worker's
transcript directory. `Data()` exports only a held reference to that directory;
`test/fixtures/session-lease/main.go` exercises its namespace mount with actual pi.
The [contract](session-transcript-binding.md) requires stable controller-provisioned
paths/mounts and prior worker termination. It does not own process lifetime or
attest filesystem/storage safety. Resume is exercised through an explicit guest
JSONL path; fork identity and control-plane workspace selection remain open.
The test adapter is not a new trusted product execution surface. Activation still
requires the seams above, including the outstanding R1 corrective review.

## Owned lifecycle integration, 2026-12-04

`carrier/sessiond` now owns a native namespace-init process and private transcript
reservation. The test-only adapter starts actual pi CLI print and GUI ThreadChild
RPC through that owner, with a synthetic scoped model broker. ThreadChild accepts
a host-supplied model lease and revokes before stop. The launcher census covers the
new GUI path, including an alternate executable. This does not mark the producer
table complete: carrier/run.go default launch, GUI-server scope allocation,
classifier, granted children, interactive TUI, runtime/FD/policy qualification and
real provider adapters remain open. See [the lifecycle contract](session-lifecycle.md).

## Product admission increment — 2026-12-05

Carrier main (including self launch), desktop startup and both direct/programmatic
GUI entry points refuse `SEPIA_SANDBOX=required` before state and interface reuse.
No actual product worker is yet admitted. `libexec/session-init` is the packaged
static native bootstrap; `InitImage` snapshots verified bytes into a sealed memfd.
The test adapter couples it and the fixed syscall filter to real print/RPC calls.
This closes component and refusal-path gaps in the inventory, not the remaining
product runtime/projection/resource/broker gates. See `product-sandbox.md`.
