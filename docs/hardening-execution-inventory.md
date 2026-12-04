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
