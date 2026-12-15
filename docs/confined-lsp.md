# Confined code navigation

Strict Linux amd64 sessions expose `lsp` to CLI/GUI agents, delegated explorers
and codemode. The closed registry routes TS/TSX/JS/JSX/MTS/CTS/MJS/CJS to
TypeScript 7.0.2, PY/PYI to Pyright 1.1.407, and GO to gopls 0.21.1.
Operations are definition, references, hover, document symbols, diagnostics and
`workspace_symbols`, a session-wide semantic catalog and edit proposals. Positions
are zero-based UTF-16. Server commands and resource operations are never executed.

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
source path depth 24. Exceeding these bounds refuses the operation; in the semantic
catalogue it leaves that root out, declared (see "Declared omissions" below).

The LSP decides only on representable paths: relative to the workspace, at most
512 bytes and 24 segments, with no empty, hidden, `node_modules`, `vendor` or
`__pycache__` segment, no control character and no backslash. A path holding one
of pi's fifteen Unicode spaces is not representable either: pi's read tool, and so
the read policy, always judges it with an ASCII space in its place, while the LSP
opens it as written. Such a path is never handed to the read policy, probed, opened
or queued: as a target or include it refuses the operation, as a discovered name,
alias target, config candidate or `extends` name it is not followed. A plain ASCII
space, accented letters, Hangul, kana and apostrophes are representable. A target
past the depth bound is refused before any config is looked for. Explicit
includes can bring reverse callers into scope; otherwise references and workspace
symbols cover only the included files, not every caller in a monorepo. The result
lists projected files, unresolved import specifiers and coverage. Computed imports,
third-party packages and executable project configuration are not a full build
graph; TypeScript `paths` aliases are followed as described below. Use
read/grep/find or refine the explicit scope when needed.

### TypeScript path aliases

For a TypeScript/JavaScript target, the nearest `tsconfig.json`, else
`jsconfig.json`, is looked for from the target's folder up to the workspace root,
never above it. Each config is read through the same pinned, policy-checked reader
as sources, as JSON with comments and trailing commas (64 KiB, nesting depth 32,
16,384 values, linear in its text). A config candidate the read policy withholds
stops the search: nothing above it stands in for it, and no alias is followed. This
holds whether or not the candidate exists, in a live projection and in the host
catalog alike: the worker's read view tells the host, for the `tsconfig.json` and
`jsconfig.json` of every manifest folder, whether its live policy withholds it, and
the host stops there; what the manifest holds decides nothing.

`extends` is followed when it is a relative path (`./`, `../`), with `.json` added
as tsc adds it, for at most four levels, inside the workspace root, to a file named
`tsconfig*.json` or `jsconfig*.json` outside hidden, `node_modules`, `vendor` and
`__pycache__` folders: exactly the files the host catalog attests by content, one
predicate shared by both. A package name, an absolute path, the array form and any
other name are not followed; a cycle stops at the repeated file.
`compilerOptions.baseUrl` and `paths` merge as tsc merges them: the child overrides
each option; `baseUrl` is relative to the config that sets it; `paths` targets are
relative to `baseUrl`, or else to the config that sets `paths`. A `baseUrl` is
folded into a `*` pattern (lowest priority), so the server receives `paths` alone.
This differs from tsc 5 in one case: when a more specific pattern matches and none
of its targets resolves, tsc 5 still tries `<baseUrl>/<specifier>`; here the `*`
pattern is not tried, and with an explicit `*` pattern no fold is added. The
projection and the server follow the same rule, so they never disagree on a file.

An import that is not relative is matched as tsc matches it (an exact pattern, else
the wildcard pattern with the longest prefix; one `*` per pattern) and each target
is tried in order, with the extension and index candidates of relative imports.
Only sources of the projection's language, inside the workspace, representable and
permitted, are followed; anything else stays `unresolved`. At most 64 patterns, 8
targets each, and 4,096 alias candidates per projection are examined.

Every config read is a version of the projection and every config name probed is a
resolution: editing any config of the chain, or creating a nearer one, invalidates
the projection, a catalog entry and its persisted restore. A config that stands but
cannot be read (`too-large`, `unreadable`, a held lease) is a version too, and a
version includes the file's mode: shrinking it in place or making it readable
invalidates the same way (the host attests
`tsconfig*.json`/`jsconfig*.json` by content). The server receives the aliases
rebased to the projection, each target `./`-relative to its synthetic tsconfig; the
host and the native owner refuse absolute targets, `..`, hidden or `node_modules`
segments, control characters, more than one `*`, and aliases for other languages.
The synthetic config keeps its fixed options and is written with `encoding/json`.

`projection.aliases` reports `config`, the path of the followed config relative to
the workspace root (always inside the workspace, as every path a result carries),
or `null`; the number of `patterns`; and `notFollowed`, kinds that name no path:
`denied`, `package`, `unsupported`, `too-deep`, `cycle`, `too-large`, `malformed`,
`missing`, `unreadable`, `outside` and `budget`.

Every source is authorized before reading, even in bypass mode, and authorization
is checked again before publishing. Links are not followed: an alias or import
candidate, or a Go package folder, reached through a linked folder stays
`unresolved` and the rest of the projection proceeds. Hidden/dependency
directories are excluded from discovery. Path permissions do not classify byte
provenance: authorized copies/hard links are still authorized paths, as with read.

## Incremental semantic catalog and reverse references

`index` first attempts the native-attested persistent catalog described below.
On the classic path it discovers up to 200 authorized names per step. After complete discovery,
it checks directory revisions, sorts the inventory, then processes 32 roots and at
most two native server batches per step. Continue its opaque `cursor` until `complete`.
`phase` reports `discovering`, `indexing` or `ready`; `discovered` counts inventoried
names on the classic path and `files` counts processed roots. Private manifest
transfer omits `discovered`; it does not expose counts of denied files. The discovery inventory is bounded by
100,000 names and 8 MiB of UTF-8 path bytes plus 32 bytes per entry (accounting,
not an exact heap bound). Reordered discovery and page boundaries therefore produce
the same native batches for fresh catalogs with unchanged inputs. Sources are sorted
before native execution, not just before cache lookup. In-process incremental refresh
may skip valid roots and uses different contexts; this is not warm/cold semantic
equivalence. Changes during analysis are still detected at final publication;
this is no atomic snapshot and such a change can waste the remaining native work.
The session retains semantic symbols and conservative dependency candidates,
not source contents. Unchanged TS/Python projections reuse symbols without rereading bytes;
changed source or resolution-candidate identities re-resolve imports and recompute affected
projections. Publication validates unique source/directory revisions and the
permission configuration before swapping generations. Failed refreshes preserve
an earlier still-valid catalog. A source change or policy revocation refuses stale
queries until refresh. Invalid permission configuration refuses indexing.

The catalog admits at most 100,000 files/directories and 64 MiB of serialized
entry metadata; actual heap usage is larger and remains under the strict worker
OS budget. Old and in-progress generations can coexist. Query pages validate the
whole catalog metadata, so their cost is O(catalog size), not just page size. Directory-only discovery invalidation, including Go package siblings, still
relies on filesystem metadata. Changes sharing the same metadata stamps are a
remaining freshness limitation; refresh explicitly after external changes. This
is an incremental cache, not an atomic filesystem snapshot. These are the classic path guarantees. Restored generations additionally retain
the complete native attestation described below; switching back to classic indexing
rebuilds imported entries before dropping that attestation. A synthetic 20,000-source test exercises
cold indexing, zero-query no-op refresh and one-file recomputation; it does not
benchmark 20,000 real server requests or a production repository's permission cost.

`indexed_symbols` searches cached symbols with `query`, returning 200 per page.
Pass `next` as `offset` with the returned `generation` for later pages.
`indexed_references` first resolves the selected definition, then uses reverse
local dependencies to select up to 16 caller roots per page. A real language server
confirms locations in each bounded projection; selecting an imported use includes
sibling callers. Continue with `offset`/`generation`; deduplicate locations across
pages. Oversized dependency closures refuse; dynamic imports, external packages, aliases
not followed and cross-module workspace configuration remain outside coverage.

## Persistent semantic artifacts and monorepo graph

When full catalog restoration is unavailable, `index` reconstructs the live
authorized catalog using persistent native semantic artifacts. `reused` counts roots reused from session memory;
disk-cache hit history is not exposed to workers. Source bytes, project identity and the
immutable runtime identify each artifact. Host-selected session/profile and
delegate identities partition normal cache reuse. A resumed root session keeps its
namespace; new sessions/profiles and newly issued delegate leases do not share
cache hits. Host validity is checked before reading/publishing an artifact. The host keeps at most 8,192 artifacts
and 64 MiB globally (plus one 512 KiB staging file); oldest artifacts are evicted.
Corrupt bounded entries are recomputed. Source files are still authorized and
read again after restart; saved metadata never grants access.

`indexed_incoming_calls` and `indexed_outgoing_calls` take
`path`/`line`/`character`; incoming pages discover reverse callers from the full
catalog without manual `include`. Follow `next` with `offset` and `generation`.
`call_graph` walks the catalog's callable declaration candidates, resolving at
most one symbol per page. Its `items` contain outgoing adjacency and call-site
ranges; an empty page may still have `next`. Deduplicate repeated edges across
pages. All pages require a complete, unchanged index and current read permission.
Coverage follows local literal dependencies and followed TypeScript aliases, not
external packages; oversized individual projections still refuse.

This artifact store holds successful native answers. The separate catalog store
below holds only host-produced complete generations, never worker-supplied snapshots. The private host cache is absent from worker mounts; the broker exposes
no arbitrary cache path, key or storage write operation. Complete validated projections select
artifacts, so a changed permission scope cannot reuse a wider answer. The worker receives live catalog metadata only after current validation; optional
restoration can avoid reconstruction on restart. Failed native
cleanup, revocation and cancellation cannot publish a new cached answer. Edit
proposals and server continuation state are never persisted. Storage failures
bypass caching without discarding or repeating a completed native answer; native
errors and cancellation still refuse. Cache hits inspect only the selected entry;
a bounded directory inventory runs only on writes. Graph symbol order and counts
are prepared once per generation. Live catalog metadata validation remains
O(catalog size) per operation; this is not a constant-time whole-graph guarantee.

Go values/constants are omitted from automatic declaration traversal: gopls only
prepares function/method declarations. No server error is converted to an empty
call graph. TypeScript/Python callable-value candidates remain included.

Workers sharing the root broker socket share one OS authority: the logical
`parent` field is not a transport-authenticated process identity. Namespace
partitioning is therefore not claimed as isolation against a raw peer on that
same endpoint. The broker strips cache-history status from all worker replies;
cache timing within that shared authority is not hidden. Source and permission
revalidation still applies to every tool operation.

## Call hierarchy

`incoming_calls` and `outgoing_calls` select a symbol by path and UTF-16 position.
The host prepares its call-hierarchy items and resolves each in the same native
server invocation. It never accepts a worker-supplied item or continuation data.
Only projected source URIs may initiate the second request. Opaque server state
is bounded and retained only between these two requests; results expose explicit
item metadata and call-site ranges, never that state. Server commands still cannot
execute. A missing capability refuses; valid null/empty results mean no item/calls.

Each request allows at most 16 selected items, 1,024 total call edges, 4,096 total
call-site ranges and 256 KiB output. Prepared opaque data is at most 16 KiB per
item and depth 16. The existing native time, memory and source-projection limits
still apply. Incoming ranges belong to the caller (`from`); outgoing ranges belong
to the selected item, while `to` names the callee. Subsequent navigation selects
the returned item by URI/selectionRange through a fresh authorized projection.

Coverage is the current projection. Use `include` for explicit reverse callers;
this operation does not automatically traverse the monorepo catalog. External
packages and aliases not followed remain outside coverage. The operation follows
[the LSP call-hierarchy protocol](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/language/callHierarchy.md).

## Confined edit proposals

`rename` requires an indexed generation, path, position and `newName`. Continue
with its `cursor` until the complete proposal appears. `formatting` and
`code_actions` need a path (and a position for actions); only ready edit-bearing
actions are offered, at most two. Availability depends on server capabilities.
Commands, unresolved actions, resource operations, annotations, foreign URIs and
versions other than the opened document version are refused or omitted.

Preparation never writes. `lsp_apply` consumes an opaque proposal within two
minutes and delegates each file to the ordinary `edit` tool through the real SDK
pipeline. Plan mode, deny rules, GUI consent and diffs still apply, including
through codemode. The proposal store allows four handles/4 MiB total, at most
256 files/2 MiB per proposal. Source preimages, revisions and policy are checked
before dispatch. A session-wide write consent may change the rule fingerprint
during application; live read authority is reloaded after every nested edit and
before each remaining file. Read revocation, invalid configuration, cancellation
or session shutdown stops further application. UTF-16 ranges, surrogate boundaries and overlap are validated;
ordinary SDK edits preserve BOMs and uniform LF/CRLF conventions. Mixed endings,
new leading BOMs and nonempty replacements of empty files are refused.

Application is ordered per file, not atomic across files, and adds no cross-process
compare-and-swap guarantee. Interruption reports completed, uncertain and remaining
paths; there is no rollback over another writer. After an attempt, refresh the
semantic catalog. Closing the session drops proposals and pending work.

Every file is checked before the first write: one stale, missing or read-denied
file refuses the whole proposal and nothing is dispatched. A failed application
also returns `reasons`, one `{path, reason}` per file it did not complete, in
proposal order: `stale` (the file is no longer its stored preimage, or after the
nested edit it holds neither the preimage nor the proposed image), `denied` (read
authority or the policy revision was lost), `edit-error` (the nested `edit` threw
or returned an error, whatever the file holds afterwards, readable or not) and `interrupted` (cancellation, shutdown, or a file the
application never reached).

`lsp` with `action: "preview"` and `proposal` shows a live proposal without
consuming it: the handle, its two-minute expiry and its store slot are left as they
are, and nothing is written. Each file is reread under the live read policy and
reported `fresh` (its stored preimage), `stale` (changed, or no longer a readable
regular UTF-8 file), `missing` or `unauthorized`; `applicable` is true when every
file is fresh. Fresh files carry a unified diff with three lines of context, built
from the proposal's own edit ranges in linear time (no alignment over file text),
with CRLF endings reported per file instead of shown on each line. The diffs of one
preview share 64 KiB of UTF-8, counted per shown line; every control, format and
invisible character is spelled out by `printable()`. Past the budget, `diff` says
`truncated`, and counts the files with no diff shown, the lines left out and the
line cut at the budget. A cancelled request refuses before any file is read. A
proposal prepared under another policy revision, a
policy change, cancellation or shutdown during the preview, or a store busy with
another operation refuses. A preview is a snapshot: application still revalidates
every file.

## Persistent complete catalogs and restart

Strict public CLI/GUI sessions create a complete workspace identity during private
native capture, using path/type/mode/size and already computed content hashes.
The init transfers its held mount, authenticated capture metadata and sole inotify-reader
capability to the native owner over its private descriptor channel. A fresh mount
can have different inode identities; persisted inode stamps never authorize reuse.
The owner checks its kernel peer UID on a private abstract Unix socket, which is
unreachable from the worker network namespace. The endpoint is revoked at worker
reap, before potentially slow cleanup. An unusable optional proof disables this
optimization while preserving ordinary workspace capture.

The host builds symbols and reverse dependencies from its private seed and complete
native inventory. The worker supplies only a freshly evaluated Read bitmask (one bit
per manifest entry, set only for a representable path its policy permits), the
withheld bits of each manifest folder's two config candidates, and its
policy revision, not source paths outside that inventory, saved symbols or cache
keys. Restoration binds the immutable runtime, project, session/profile or delegate,
complete workspace identity and exact current Read view, withheld bits included. The host checks complete
namespace freshness and hashes all authorized contributing language sources before
and after publication. Restored queries retain these checks, including known-file
content validation for shared-mapping changes that inotify or timestamps can miss.
Missing candidate names are covered by the complete native namespace proof.

A hit does not enumerate source directories, reproject source contents for analysis,
or rebuild symbols with a language server. Native capture still reads the workspace,
and attestation still examines known metadata and contributing bytes. This is
linear validation, not zero I/O or an atomic snapshot. A dirty baseline makes a new
index request use the classic path. A mid-request authority/policy change refuses;
an ordinary failed replacement preserves a still-current published generation.
A classic replacement recomputes imported entries rather than silently discarding
their stronger attestation. Active header retention is bounded to two generations
per owner and ten per service; repeated replacements can evict an older header.

The private host store holds at most 32 catalogs and 64 MiB committed bytes, with
at most 64 MiB temporary staging. Each generation is one atomic blob; writes repair
an existing binding and eviction removes whole generations. Host checkpoint input
is capped at 32 MiB; delivery to a worker is capped at 8 MiB and uses bounded chunks.
Canonical paths in delivered metadata are rooted at `/project`; private host paths
and inode stamps are absent. Storage failure leaves the freshly computed result
usable. Unreadable cache envelopes are a miss; malformed checkpoints and authority
failure cannot publish saved symbols.
The broker does not report disk-hit history. Edit proposals are never persisted.

The native baseline admits at most 100,000 entries, 16 MiB encoded inventory and
8,192 watched directories. Unsupported names or limits disable acceleration only.
These engine ceilings do not raise the current product workspace quota of 4,096
entries and 16 MiB. The 20,000-source fixture exercises the engine with synthetic
native answers; it is not a production-scale CLI performance benchmark.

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

Assumed residual: for a candidate that is absent, pi's read policy judges the first
variant spelling of it that exists (decomposed accents, a curly apostrophe, a narrow
no-break space before `AM.`/`PM.`), as pi's read tool would open that variant. A
deny rule that names the variant's exact spelling and not the candidate's can
therefore tell, through what the LSP follows, that the variant exists. For a
candidate that exists, the policy judges the path the LSP opens.

Still open: complete build graphs and package dependency resolution, additional language servers, atomic multi-file
editing and additional server code actions. Existing subagents, messages, codemode
and ultracode can use the strict broker route; write operations retain their
ordinary mode and permission checks.

### Bounded-review corrections (December 2026)

Applying a proposal dispatches the same absolute target used to qualify its preimage
through the ordinary edit tool. Display paths remain relative; read revalidation,
write permission, consent and post-write verification still use the ordinary pipeline.
A project folder with a literal leading `@` or `~` is not an edit-tool shortcut.

A projection memoizes candidate results and linked-prefix checks only during its
synchronous calculation. It preserves missing candidates and distinguishes symbolic
prefixes from ordinary directories so replacement invalidates the generation. Linked
ancestors are omitted before any descendant observation; missing Go subpackages remain
unresolved. A configuration temporarily held by a write lease cannot produce a reusable
projection: the projection stops, and in the catalogue the root is a transient omission
that every later refresh reads again (see "Declared omissions").

In addition to existing source and byte bounds, a projection refuses above 4,096 new
relative TypeScript/Python source candidates or 16,384 resolution/directory-entry work
units. Cached candidate hits do not consume those work units; new Go package probes and
every enumerated Go directory entry do. Exhaustion never publishes a partial relative
dependency graph: in the catalogue the root is left out with the reason `work-budget`. The separate alias probe budget retains its explicitly reported
`notFollowed: budget` behavior, without consuming the relative-candidate allowance.
A Go import naming an ordinary file stays unresolved; replacing it with a directory
invalidates the projection. Persisted candidate categories remain compatible.
A catalogue step shares 32,768 work units, dispatches at most two bounded native shards
and resumes at its first deferred root. It opens at most one native-work lookahead root beyond the selected shards; warm
refreshes may also reproject roots whose symbols can be reused without a native call.
It retains no source projection between requests. It yields between
roots and between post-query verifications. These are operation bounds, not a hard
wall-clock latency guarantee; dense closures may require more steps or be refused.

The worker computes the selected read view once during continuation. That value is not
reusable authority: the live mask and withheld-config bits are recomputed before and
after host attestation, even when the configured-rule revision is unchanged. Mask
calculation yields every 128 entries and observes cancellation. Native host content and
authority attestations remain in place. Qualification status is recorded separately in
`integration-git1.md`; these corrections do not enable automatic replay or R1.

### Bounded catalogue restore follow-up

Restoration reads each unique path's source, directory and candidate metadata once per
kind while staging records, then revalidates the unique observations and the complete
host attestation before publication. This memo lasts only for that restore. Conflicting
expected candidate categories still refuse, including on a memo hit. The parser yields
at every 128 metadata pairs, including cached pairs, and checks cancellation/generation
before each metadata kind. Live policy revisions are checked after event-loop yields and
before publication. Symbols and reverse edges are assembled before atomic replacement;
a failed replacement leaves the previous still-current generation intact. These are
bounded work intervals, not a hard wall-clock guarantee for filesystem operations.


### Relative imports of assets

Relative imports of existing CSS, JSON, SVG, YAML, Vue or other non-source files do not
enter a source projection. They remain unresolved unless a permitted source fallback
such as `data.json.ts` or `data.json/index.ts` exists. Such an asset no longer aborts a
monorepo catalogue refresh. Asset contents are not read; source fallback candidates,
their permissions and later appearance retain the usual invalidation checks.
Relative probe work is still charged before filtering the exact non-source candidate,
because its name can be examined as an ancestor of an `index.ts` fallback. Explicit
roots/includes still fail closed; the projection size/work limits leave the root out
of the catalogue, declared, as described below.

### Declared omissions

A catalogue root whose projection stops at one of its bounds, or at an entry it cannot
read or list, is left out of the catalogue; the rest is still published. Nothing is
left out silently. The reasons are a closed set of codes, never free text or a path:

- `projection-too-large`: more than 256 files, a file above 256 KiB, more than 1 MiB
  in total, more than 1,024 pending names, a `go.mod` above 64 KiB, a source file
  above the bounds of import discovery (256 specifiers, 512 characters each), or a
  native symbol answer for the root above 2,048 symbols, 32 levels of nesting or a
  symbol name of 512 characters;
- `work-budget`: more than 4,096 relative candidates, 16,384 work units, or 8,192
  entries of one Go package folder;
- `unreadable`: an entry or folder on the projection's way that the file system will
  not let the index look at or list (`EACCES`, `EPERM`, `ELOOP`, `ENOENT`,
  `ENOTDIR`), an entry that stands where a source or `go.mod` is read but is no
  regular file at its own path (a link, a folder), a source that stands but cannot be
  read, or a source or configuration held under another process's write lease;
- `invalid-content`: a source or `go.mod` that is not UTF-8, or a `go.mod` whose
  `module` line names no valid module;
- `native-failure`: the native language session of the root's symbol batch failed by
  itself (below). It is the catalogue's own reason, never a projection's, and always
  transient.

A folder that discovery cannot list is left out the same way, with the reason
`unreadable`, and discovery goes on with the rest of the tree.

A refresh that completes says so: `complete: true`, with `partial`, `omitted` (the whole
count of omitted roots and folders) and `omissions`, the first 64 by path, each
`{path, reason, kind}` where `kind` is `root` or `folder`. Only the completed reply
lists `omissions`. A step that has not completed carries a running `omitted` and
`partial` when the catalogue is built in the session itself; built by the host, as a
strict session's is, its steps carry no count, and only the completed reply does. Its `coverage` begins with
`partial catalog:` when anything was omitted. `indexed_symbols`, `indexed_references`,
`indexed_incoming_calls`, `indexed_outgoing_calls` and `call_graph` carry `partial` and
`omitted` as well. A query that names an omitted root, or a file below an omitted
folder, answers `notIndexed: {path, reason}` with no result instead of an empty answer;
no native query is made for it. The queried path is admitted as for any other indexed
query: a path that is not representable is refused at once, and the live read policy is
judged after the catalogue's verification, the last await of the answer; a path it does
not permit is refused whether or not it lies below an omitted folder, and so is a path
that is neither indexed nor left out, each after the same verification.

An omitted root is no member of the catalogue's graph: it records no symbols and no
dependencies. A rename or a reverse-dependency walk of an omitted root is refused
before any native query (`indexed_references` and the call-graph actions answer
`notIndexed`, above), and a definition that lies in an omitted root
adds no reverse candidates of its own. Since an omitted root records no dependencies, a
file left out may import an indexed root and hold uses its reverse dependencies cannot
show: a rename prepared on a catalogue that holds omissions still publishes its
proposal once its pages are done (`complete: true`), with `partial: true`, `omitted`
and a `coverage` that begins with `partial catalog:`, as the catalogue's own answers
declare what it left out. `indexed_references` and
`indexed_incoming_calls` say the same of their answers with `partial` and `omitted`.

An omission is retried when what it observed changes. It keeps, as an indexed root
does, the revisions of every file, folder and candidate its projection had looked at
before it stopped, its own file's revision included, and the stamp of the folder that
refused a look or a listing. A refresh reuses an omission whose observations are all
current without projecting it again; one that changed is projected again and becomes
an indexed root or an omission again. An omission is never reused as an indexed root.
An omitted folder's stamp is validated with the other folders of the catalogue, so a
change of its rights makes the published catalogue stale until the next refresh.
A file held under another process's write lease leaves its root out as `unreadable`.
The end of a lease changes no revision, so such an omission keeps the file's own
revision and is never reused: every refresh projects the root again, and the first one
after the lease ended indexes it. A catalogue that holds such an omission is neither
stored for a later session nor handed to a worker: the store judges it on the
generation it checkpoints, after its attestation, and a restart after the lease builds
the catalogue again instead of restoring an omission that no longer holds. While a
lease is held when a catalogue completes, that catalogue is never persisted.

In a strict session the host builds the catalogue from the session's baseline and
hands it to the worker. A lease never refuses that catalogue: where the host's
catalogue holds a lease omission, or where the native view cannot attest the contents
it is asked about while the catalogue is built or downloaded (a file held under a
write lease, a workspace changed since the baseline), the host steps aside, as it does
when it offers no catalogue at all. The worker then builds its own catalogue from its
own copy of the workspace under `/project`, keeps it in session memory, and declares a
lease omission there as above. The attestation that a restored catalogue still holds,
asked after its download, stays a refusal: a lease that starts between the download
and that attestation refuses that one `index` call, and the next starts over. A native answer that is malformed (a symbol without a
string name or an integer kind, a location of another file) stays fatal.

The roots of one native symbol batch share one native language session: the catalogue
groups up to 256 sources of one language, base and module into a batch, and at most two
batches per step. When that session fails by itself, every root of the batch is left
out as `native-failure`, with what its projection observed, and the rest of the
catalogue is published. A session fails by itself when, before it completes (its answer
validated, `shutdown` acknowledged and `exit` sent), the host's own time limit for it
(30 s) passes, or the native controller ends or breaks its pipes and exits either
cleanly (status 0: the owner exits so whenever its worker was reaped and cleaned, a
language server that died, was killed, ran to the sandbox's deadline or never started,
the server's own status being no error of the owner's) or with its plain refusal
(status 78, no admission or state code, which is how the owner reports a failure of its
own). Nothing in the files explains such a failure, so it is transient, as a lease omission is: it is never
reused, never stored, and never handed by the host to a worker (the host steps aside
and the worker builds its own catalogue, which asks the same host service and may meet
the same failure); every refresh asks again, and the first one whose session answers
indexes the roots. The host classifies the failure, after the native cleanup has
settled; the worker sees only the closed answer `{nativeFailed: true}` to its symbol
batch, never a reason of the server.

These native failures stay fatal, and refuse the whole refresh: a refusal of admission
or of state by the controller (capacity, busy, recovery, changed); an answer, a frame
or a size the host's own validators refuse; an LSP error response; a session that
completed and then failed, its controller's exit or the host's limit coming after
`exit` was sent; a native cleanup that did not settle within its 3 s (the
service then refuses every later request); and a caller's cancellation, at any point.
A native failure of any other request than a catalogue's symbol batch (definition,
references, rename and the others) is a refusal of that request, as before. A catalogue in which no root is indexed and a symbol batch failed so is
refused too: it would show the failure of the native service itself, not of one
shard. A root reused from an earlier refresh counts as indexed, so a refresh that asks
again only for changed roots still publishes when their batch fails. A checkpoint of that
shape is refused by a restore as well.

What stays fatal, and refuses the whole refresh: cancellation; a change of the policy
or of its revision during the refresh; a stale cursor or revision; a change of the
files during the refresh (a projection that no longer verifies, a published revision
that moved); a root or include the policy does not admit; the native failures named
above (admission refusal, malformed answer, uncertain cleanup); and any other failure,
which is not classified.

Two bounds are written limits of the catalogue as a whole, not omissions: discovery of
more than 100,000 names or 8 MiB of path bytes (32 bytes counted per entry), and more
than 100,000 catalogue entries or 64 MiB of serialized entry metadata. Past either, the
refresh is refused and no catalogue is published; a repository that size is not
indexed by `index`. The operations that work on one projection (`definition`,
`references`, `hover`, `symbols`, `diagnostics`, `workspace_symbols`,
`incoming_calls`, `outgoing_calls`, `formatting`, `code_actions`, `files`) do not use
the catalogue and still work there, each within its own projection's bounds; `rename`,
the `indexed_*` actions and `call_graph` need a published catalogue and are refused. A host catalogue whose
checkpoint passes the 8 MiB of worker delivery is not handed over: the host steps
aside, and the worker builds its own under the same written limits. A refusal
never carries a host path: raw file-system errors are mapped to the omission above, or
to the generic `SEPIA_LSP_REFUSED`. A restore that meets a file gone since its
checkpoint refuses with that generic refusal.

The host computes the omissions from its own projection and carries them in the
checkpoint it persists and delivers (checkpoint version 2, storage key
`sepia-catalog-v2`). The worker's catalogue requests cannot carry an omission: their
fields are closed, as for the mask and withheld bits, which only narrow the view. A
restore refuses an omission with a reason outside the closed set, with symbols or dependencies, a
folder whose reason is not `unreadable`, a folder outside the folders it validates
live, and the workspace root as a folder. The worker holds the host's announced count
to the catalogue it restores.
