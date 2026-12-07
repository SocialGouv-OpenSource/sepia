# Confined code navigation

Strict Linux amd64 sessions expose `lsp` to CLI/GUI agents, delegated explorers
and codemode. The closed registry routes TS/TSX/JS/JSX/MTS/CTS/MJS/CJS to
TypeScript 7.0.2, PY/PYI to Pyright 1.1.407, and GO to gopls 0.21.1.
Operations are definition, references, hover, document symbols, diagnostics and
`workspace_symbols`. Positions are zero-based UTF-16. No edits, commands,
formatting, rename or code actions are accepted.

## Large repositories and honest scope

`files` streams source-file discovery, filtered by an optional literal `query`
and project-relative directory `path`. Each page returns at most 200 matches and
visits at most 8192 entries. Continue with `cursor` alone until `complete` is true;
a page can be empty without being complete. At most two cursors survive per
session, for two minutes each. Shutdown, cancellation, changed held directories
and permission revocation invalidate them. A cursor is not a globally atomic
filesystem snapshot. No source contents are read for file discovery.

Navigation rereads its target through a pinned, authorized file descriptor, then
follows local literal imports and an optional `include` list (up to 64 extra
project-relative files). TypeScript resolves relative source files; Python follows
module/package source paths; Go includes package siblings and imports within the
nearest permitted module. Only the module identifier is taken from `go.mod`;
the server receives a synthetic module file, never its directives. Without a local
`go.mod`, its synthetic module is `sepia.local/workspace`. An unreadable or invalid
existing module file refuses the operation. Import discovery allows at most 256
distinct literal specifiers of at most 512 characters per source file. A bounded LRU
stores parsed import names by content hash, never source contents. Editing imports
invalidates that cache entry. Unrelated repository volume does not enter the
navigation budget; a 20,000-file fixture needs only its two relevant files.

Each projection remains limited to 256 files, 256 KiB per file, 1 MiB total and
source path depth 24. Exceeding these bounds refuses the operation. Explicit
includes can bring reverse callers into scope; otherwise references and workspace
symbols cover only the included files, not every caller in a monorepo. The result
lists projected files, unresolved import specifiers and coverage. Computed imports,
compiler aliases, third-party packages and executable project configuration are
not a full build graph. Use read/grep/find or refine the explicit scope when needed.

Every source is authorized before reading, even in bypass mode, and authorization
is checked again before publishing. Links are not followed. Hidden/dependency
directories are excluded from discovery. Path permissions do not classify byte
provenance: authorized copies/hard links are still authorized paths, as with read.

## Native boundary and packaging

The host accepts only bounded source bytes and a validated Go module identifier,
never a server executable, host source path, mount or project configuration.
Servers and their standard libraries live in the authenticated immutable runtime;
Pyright uses its bundled typeshed and the carried Node, gopls the pinned Go 1.26
SDK. Releases verify the Pyright archive SHA-512 before extracting only regular
files. TypeScript server/declaration bytes are verified against a manifest derived
from the locked npm archive integrity. Go module versions/checksums are locked
under `language-servers/`; cache contents are verified, gopls replacements refused
and static server/tool executables checked.
Build preparation is explicit: `task language:fetch` and
`go mod download -C language-servers`; strict packaging itself is offline.
`SEPIA_LANGUAGE_ASSETS` and `SEPIA_LANGUAGE_GOMODCACHE` select prepared build inputs,
not product runtime paths. No language asset download occurs at session startup.

The product runtime mount is bounded at 768 MiB; release/admission checks reserve
logical bytes plus two pages per entry for allocation and directory overhead.
The host capacity ceiling is 1536 MiB, conservatively accounting for the sealed
archive, extracted bytes and entry overhead. The archive is shared, not copied
into that mount or per controller. The session cgroup remains 2 GiB and persistent
workspace/transcript quotas remain unchanged. These ceilings are not preallocations.
The bootstrap owns one sealed backing on descriptor 3 for its lifetime. Controllers
reopen `/proc/1/fd/3` in that private PID/proc namespace and reverify kernel seals,
size, digest and archive grammar; no mutable fallback is allowed. Worker PID
namespaces do not expose the host bootstrap. The mounted runtime remains read-only.
The launcher releases its temporary input after sealing. Native admission precedes
runtime preparation; failed preparation keeps its bounded reservation for explicit
inspection or release.

Each operation gets its own PID/user/network/mount boundary, fixed syscall filter,
read-only projection and server, no broker socket or credentials, zero swap,
64 processes, one CPU and a 30-second deadline. TS/Python allow 512 MiB RAM and
8 MiB temporary space; Go allows 768 MiB RAM and 128 MiB temporary space for its
compiler cache. Go network module/toolchain acquisition and cgo are disabled.
Pyright receives an unavailable interpreter path and no project virtual environment.
Only one language operation per session is admitted at a time.

The parser bounds headers, frames, total output and pending requests, refuses
server edits/commands and all but one read-only diagnostic registration, and requires a real result of the expected
shape plus shutdown acknowledgement. Diagnostics use explicit pull requests: gopls enables its fixed pull setting,
Pyright registers only `textDocument/diagnostic` with no selector. An interim
push notification cannot finish a query. Absent position encoding means UTF-16. Known source URIs
are rebased to the original project; immutable standard declarations use
`typescript:`, `python:` or `go:` labels. Unknown locations are refused.
Profile changes wait for language work. Cancellation or lease revocation ends the
owned server; native reap and cleanup must settle before success. Uncertain cleanup
retains its bounded snapshot. If the owner fails to settle within three seconds
after cancellation, the host forcibly stops only that owner, returns refusal and
blocks further language operations in that service. Forced exit does not prove
native cleanup. Host-crash orphan reclamation remains unqualified.

## Qualification and remaining work

See the dated hardening evidence for actual test and review results. Tests cover
large unrelated source volume, paginated discovery, cursor invalidation, edited
imports, permissions, native bounds and the real pinned language servers. These
synthetic proofs do not claim every distribution or project build is supported.

Claw's registry and operation vocabulary in Iterion informed this design
(`pkg/claw/internal/tools/lsp_tool.go`, `internal/lsp/client.go`, `transport.go`).
Its inspected dispatch path can return a placeholder after transport failure;
Sepia requires the actual protocol answer. Iterion was read only.

Still open: a full incremental semantic graph across a monorepo, dependency
projections, additional language servers, call hierarchies, and transactional
rename/format/code actions. Existing subagents, messages, codemode and ultracode
can use this read-only capability through the strict broker route.
