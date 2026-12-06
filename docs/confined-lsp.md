# Confined code navigation

The strict Linux amd64 runtime exposes `lsp` to the root session, codemode and
read-only explore/plan/review agents. Actions are `definition`, `references`,
`hover`, `symbols` (one document) and `diagnostics`. Positions are zero-based
UTF-16 offsets. This is a partial TypeScript/JavaScript source index, not a
project build or a language-independent repository graph.

## Authority and execution

The worker reads only ordinary source files allowed by the real permission engine
in read-only mode. Deny and ask rules apply even when the conversation uses bypass.
Project rules live in `.pi/sepia/permissions.json`. A pinned descriptor is checked
before content is read; there is no pathname-only fallback for these reads.
Links, hidden paths, node_modules, project configurations and dependencies are
excluded. Permission rules are refreshed before indexing and before publishing the
result. Bounds are 256 files, 256 KiB per file, 1 MiB aggregate, 4096 visited entries
and depth 24. Exceeding a bound refuses the operation instead of returning an
unlabelled incomplete index. Returned scope names the included files and omissions.
Path permissions do not classify byte provenance: authorized copies or hard links
of a denied file are still authorized paths, as with ordinary file reads.

The host accepts source bytes, never a requested host path, executable or server
configuration. It starts the pinned native TypeScript 7.0.2 server from the
immutable authenticated runtime. A synthetic tsconfig disables package type
acquisition; no project plugin, script, tsconfig or dependency is executed.
Only the server standard library and the source snapshot are mounted read-only.
The server has a separate PID/user/network/mount boundary, the fixed syscall
filter, no broker socket, no credentials and no writable project mount.
Its cgroup allows 512 MiB RAM, zero swap, 64 processes and one CPU; its deadline
is 30 seconds. One language operation per session is admitted at a time.

The LSP parser bounds headers, frames, total output and pending requests.
Server requests for edits, commands or dynamic registrations are refused.
A real result of the expected shape and a shutdown acknowledgement are required;
a dispatch acknowledgement cannot masquerade as success. The native owner then
verifies reap and cleanup. The pinned server's exit 1 after successful shutdown
is distinct from a native cleanup failure. Unknown result locations are refused;
standard declarations use `typescript:` labels and source locations are relative.
Profile changes wait for language work to finish; cancellation or lease revocation
cancels the owned server. Uncertain native cleanup retains its private snapshot
rather than removing a possibly live mount source. Host-crash orphan reclamation
is not qualified by this increment.

## Scope and next increments

The public strict GUI scenario exercises all five operations, codemode, a delegated
explorer, a denied source and native cgroup collection. Native tests exercise host
file invisibility, write/network/user-namespace denial, timeout, normal shutdown
and twenty nonzero exits with snapshot cleanup. These are synthetic local proofs,
not a claim about every distribution or project size.

The Claw backend in Iterion informed the operation vocabulary and transport review
(`pkg/claw/internal/tools/lsp_tool.go`, `internal/lsp/client.go`, `transport.go`).
Its inspected dispatch path can return a placeholder after transport failure;
Sepia deliberately requires the actual protocol answer. No Iterion files changed.

Still open: additional pinned language servers, explicit project/dependency
projection with equivalent read permissions, workspace-wide symbol search, call
hierarchies, and rename/format/code actions with reviewed transactional writes.
Large repositories require a scalable authorized index; raising the present bounds
alone is not that design. Existing read/grep/find and edit tools remain useful.
Subagents, messages, codemode and ultracode already use the strict broker route;
LSP is another read-only capability available to those workflows.
