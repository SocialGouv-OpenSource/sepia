# Cumulative hardening review — 5 December 2026

Target: `c03f478..eb77c0b` plus the automatic cgroup provisioner and the corrections
in this increment. Six dossiers contain the cumulative diffs and 56 complete
production files, separated into runtime, persistence, broker, startup, GUI and
profiles. A bounded seventh review covers the resulting fixes, cross-surface
contracts and the cumulative carrier wording diff. This is a review of those
surfaces, not of every repository file or every supported platform. R1's previously
filtered command-journal review was excluded, never retried or rerouted; R1 remains
inactive.

Claude Code 2.1.282 routed to Z.ai and returned model metadata `glm-5.4`. Reviewers
had no tools, hooks, MCP, real HOME or persistent sessions. Only selected Sepia
source and test text was sent. All seven completed source reviews explicitly report
no substantiated high/critical finding. This is independent static analysis;
execution evidence belongs to the author, not to the reviewer. No remote gate or
full release qualification is implied.

## Findings and disposition

| Surface | Finding | Verified disposition |
|---|---|---|
| Startup F1, medium | Only `/mnt` was excluded for project/data roots; other runtime overmounts could hide them. | Reproduced by the new native test. Shared bootstrap predicate now refuses canonical paths under every covered root, including procfs; neighboring names remain valid. Tested and mutated. |
| Startup F2/F3, low | Reserved environment selection and closed version-1 schema needed an explicit compatibility contract. | Deployment documentation now states both. Unsupported values/configurations still refuse, without aliases or fallback. |
| Broker L1, low | Worker metadata admitted token caps above the broker's one-million cap. | Test failed on 1,000,001 before the correction; admission now matches the broker. One and one million remain valid. |
| Broker L3, low | Null catalog members threw an incidental TypeError. | Typed refusal added before property access, with regression test and mutant. |
| Broker M1, medium report | JSON envelope overhead could exceed a provider frame allowance. | The wire allowance intentionally includes the whole envelope. Exact encoded cap passes and cap+1 refuses. Do not subtract an arbitrary second budget or silently truncate events. |
| Broker M2, medium report | Synchronous transcript helper might ignore its timeout's SIGTERM. | The pinned helper has no such handler and bounds its socket to 30 seconds; an actual stalled-peer probe checks SIGTERM termination. Uninterruptible kernel I/O is not cured by changing this signal. The enclosing scope retains its lifetime/resource limits. |
| Runtime F1, medium report | High clone flag bits could enter another cgroup. | Refuted: Linux legacy clone discards the upper 32 bits; cgroup selection belongs to clone3, already refused by worker policy. Local raw-clone probes keep the child's own membership unchanged. |
| Runtime F3, low report | amd64 statx/rseq numbers were allegedly wrong. | Refuted against the kernel syscall table and local invocation: 332 is statx, 334 is rseq. No speculative policy change. |
| Runtime F2, low | A private writable copy differs from its source-mode evidence. | Intentional: `Entry.Mode` records source evidence, while the independent copy is writable. Both Capture and Project now exercise a 0444 source, private edit and unchanged source bytes/mode. No apply consumer is claimed. |
| Persistence M1, medium | An init failure without workspace handoff retains the recovery fence. | Intentional fail-closed behavior. Absence of a usable authenticated handoff is not a successful checkpoint; exit status alone is not recovery authority. Keep explicit reconciliation rather than silently release the slot. |
| Persistence probes | Filter could exceed a prestart pipe; repeated Group.Close could affect a later session; capture might follow unsafe objects. | Filter is compared with the actual pipe capacity. Close clears its held parent on success and is idempotent. Existing native rejection tests cover capture links/special objects and the lifecycle's recovery fences. |
| GUI M1, conditional | Two projects might share the cached session-directory mapping. | Controller preparation rejects duplicate identities/directories; SessionPaths accepts only `/project`. Existing controller/path tests and real CLI/GUI catalog/resume exercise the producer/consumer pair. |
| Profiles F1, conditional | Noncanonical library roots could miss the storage hook. | Sole production caller `bin/pi` canonicalizes package and entry and supplies the entry. Library-only calls are in tests and canonicalize too. The bounded review checked this actual caller. Future library consumers must preserve that precondition. |

Kernel oracles: [legacy clone implementation](https://github.com/torvalds/linux/blob/master/kernel/fork.c)
and [amd64 syscall table](https://github.com/torvalds/linux/blob/master/arch/x86/entry/syscalls/syscall_64.tbl).
These resolve specific disputed facts, not a claim of qualification on every kernel.

## Accepted limits and remaining work

- A pre-handoff init failure conservatively consumes a recovery-fenced session slot.
  The later public-admission increment now identifies `.pending-transcript` as
  RECOVERY; no automatic deletion or reconciliation occurs.
- Cancellation racing a reaped worker can classify a nonzero exit as stopped.
  A library retry of StartWorker after an early failure can require a fresh lease
  because workspace transfer is single-use. The shipped Run makes one attempt.
- Size refusal poisons the transcript writer, as do I/O failures. No in-session
  compaction recovery after exceeding its budget is promised.
- A timed-out profile availability race can report unavailable; a native model
  choice during an in-flight profile setter may not persist as an override. These
  host-driven UX races are separate from strict-mode isolation and remain open.
- Generic broker errors intentionally hide provider details. Desktop strict mode,
  interactive CLI, dynamic OAuth/profiles/grants, provider-specific OS budgets,
  recovery/apply UI and the distro/full-gate matrix remain unqualified or unsupported.

## Evidence and retrospective

Artifacts are under `.scratch/hardening/runtime-closure`, with one prompt, source
hash inventory, raw result and transport receipt per review. Completed reviews:
startup-r1 369.677 s, broker-r1 288.314 s, runtime-r2 368.959 s,
persistence-r2 138.778 s, gui-r2 68.827 s, profiles-r2 183.511 s,
closure-r1 28.221 s (all prefixed `glm-cumulative-`). Runtime, persistence,
GUI and profiles r1 exhausted their 420-second transport limit without a usable
verdict. Their same-source retries used explicit low effort; no retry is credited
as high-effort execution. Startup/broker completed at high effort. No subagent-token
telemetry exists; aggregate token claims are not inferred from stream counters.

The review's principal limitation was missing cross-package context, followed by
incorrect kernel facts. Splitting the source inventory made the volume manageable,
but the closure pass needed real callers and producers to resolve conditional
claims. Keep source-only review distinct from executed proof, reproduce a finding
before changing policy, and give reviewers exact syscall and format oracles.

Provisioner qualification also caught two author mistakes: assuming a pure-v2
`/proc/self/cgroup` (the host has a harmless v1 net_cls line as well), and assuming
`os.Root.OpenFile(O_NOFOLLOW)` rejects an in-root symlink. Unified membership is now
selected unambiguously, and control files are checked for kind and inode identity.
Four initial delegation mutants and one later path-guard mutant did not compile because they removed the last use of a
variable; those runs were not credited, and valid replacements were killed.
A first path-regression probe missed its strings import and did not compile; only
the subsequent assertion failure counts as the reproduced defect.

Six byte-identical public-launcher repetitions completed under a two-CPU quota
(289.512 seconds total, 18 synthetic SDK calls). Four ran wholly under two added
CPU burners, one partly, and the last after those bounded burners ended. The earlier
NoModel/NoAPI incident did not recur; its root cause is not established and this
sample does not prove elimination. Default rollout still needs a broader matrix.

## Public auto qualification and diagnostics follow-up

Two scoped GLM-5.4 source reviews (diagnostics and the dedicated auto fixture) and
one bounded closure completed through the same Claude Code/Z.ai route. The initial
high-effort attempts both timed out at 420 seconds without a verdict. Same-source
low-effort retries completed in 112.266 and 120.682 seconds; the closure completed
in 43.628 seconds. Model metadata confirms `glm-5.4`; no tools, hooks, MCP or
personal HOME were available. All three report no substantiated high/critical;
the closure also reports no substantiated medium introduced by this increment.

| Probe | Disposition |
| --- | --- |
| Typed diagnostic origin absent from the auto dossier | Actual `nativeFailure` and `sessionDiagnostic` require the private pipe, EOF, exact frame, bounded size, exit 78 and the typed host exception; no stderr parsing. |
| GUI idle-output completion might race private EOF | `whenOutputEnds` uses close or one second of idle after exit; fd5 is independently closed and never passed to the worker. A bounded descendant-retaining-stdout test exercises this route. |
| Commands could address a failed handshake | Server inserts the thread in its command map only after successful trust; failed admission is stopped and rethrown. No production change needed. |
| Optimized Python strips the auto fixture assertions | Accepted test-boundary hardening: the module now refuses import when `__debug__` is false. Ordinary authorized invocations already use env-i and no `-O`. |
| Capacity and recovery precedence lacked caller evidence | Preparation provisions every configured project. The real E2E exhausts all eight reservations; native `pending-full` and joined quota/cleanup tests cover the two precedence contracts. |
| An unstatable pending name remains generic refusal | Deliberate limit: an I/O/permission error does not establish interrupted staging. It still refuses; do not promise recovery authority that was not observed. |

The closure's incidental claim that prepare continues buffering beyond its stdout
limit is not borne out by the source: the over-limit branch kills and returns before
`output.push`. Already provisioned reservations are intentionally not rolled back
when a later project refuses; they remain quota-accounted. No new product change
was needed from these conditional probes. The optimized-Python guard is test-only.

Retrospective: provide real producer/consumer contracts in the first review dossier
to avoid conditional findings caused by missing callers. A redundant invalid-state
mutation could not change behavior because overflow also cleared and froze the
buffer; the replacement disables overflow invalidation and the test now handshakes
between chunks. A mutation batch omitted the session capsule and skipped its native
E2E prerequisites; that attempt is not credited. Keep these failed attempts alongside
successful replays. Static reviewer statements never substitute for the author's
runtime evidence. R1 remains excluded and inactive.

## Explicit maintenance and provider OS budgets — 2026-12-06

Two GLM-5.4 first-round source reviews completed through Claude Code/Z.ai in
111.329 and 229.225 seconds, with low effort, no tools/hooks/MCP or personal HOME.
Neither substantiated a high/critical finding. The bounded closure completed in
78.836 seconds with no substantiated high/critical or new medium. Served model
metadata was checked; these are static reviews, not reviewer-executed tests.
R1 command-journal review remains excluded and inactive.

| Finding | Disposition and executed proof |
| --- | --- |
| Medium: workspace-less archives could never restore | Confirmed red, then conditional binding validation; acquisition-only reservations now release/restore/reacquire. |
| Low: restrictive umask changed restored permissions | Confirmed under umask 0777; created entries are explicitly chmodded to archived modes. |
| Low: one unsafe reservation hid the whole list | Individual inspection failures now return `unavailable`, with no revision, while other entries remain visible; cancellation still aborts the operation. Invalid global inventory still refuses. |
| Medium: SDK could rewrite its own cgroup limits | Confirmed by opening only its own `memory.max` for writing, without modifying limits. Recursive read-only mount attributes and capability removal now deny that open. |
| Medium: native owner death left SDK descendants alive | Confirmed with owned fixture descendants; native PID1 in a fresh PID namespace now links to owner death and the kernel reaps descendants. An empty leaf may remain until aggregate scope collection. |
| Incidental claim: `g.started` was never read | Refuted by the existing `Group.Start` admission check; no change. |

The closure followed three contracts end to end: the parent-death/pipe race,
recursive mount/capability protections versus owner cleanup, and restoration/list
quota behavior. Content revisions are tested with identical file size and restored
mtime; stale revision 82 also crosses the real public launcher. Current native
fixtures observe PID1, zero capability sets, no-new-privileges, immutable resource
limits, independent deadline and descendant death. A broker-side fixture verifies
copied native authority and SIGTERM cleanup before settlement.

Retrospective: the first read-only remount missed a delegated leaf submount; the
kernel oracle remained red until recursive `mount_setattr`. Mapping the namespace
user to a nonzero inner UID dropped setup capabilities across exec; mapping to
inner root, then explicitly dropping all capabilities before the fixed SDK exec,
resolved setup without weakening the final boundary. Initial mutation preparation
omitted generated strict payload files, then its destination directory; neither
attempt reached mutations and neither is credited. The temporary detailed-output
runner then missed its relative TAP-parser import; that attempt is also uncredited.
One native deadline oracle failed before mutation and passed when replayed alone;
its cause is unestablished, so it is retained rather than attributed to load.
Some initial negative tests
were satisfied by another guard (stale revision or a per-directory bound); the
assertions now isolate unsafe inspection and aggregate tree entry counts.

Limits retained: provider filesystem/network authority remains trusted-controller
scope, ordinary-mode adapter behavior is unchanged, and cancellation cannot bound
uninterruptible kernel I/O. There is no personal-provider call, interactive/desktop
release gate, GUI maintenance panel, continuous workspace journal or command replay
claim in this increment.

### Additional author-found namespace-alias correction

After the first closure, an author probe disproved a stronger interpretation of
read-only cgroup mounts plus capability removal: a single-thread native child
successfully created a user/mount/cgroup namespace, mounted a new cgroup2 view and
opened its own `memory.max` for writing. It did not write any limit. Both bounded
provider cases failed the assertion (`provider-nested-probe-v2`, 7.788 s). An earlier
Go UID-mapping attempt failed before reaching that operation and is inconclusive.
This confirmed medium was missed by the preceding static review and is retained
in the retrospective rather than hidden by its earlier no-new-medium verdict.

The fix adds an inherited amd64 seccomp namespace fence before fixed Node exec:
arch and x32 checks, unshare/setns refusal, clone namespace-flag refusal and clone3
ENOSYS fallback for normal threads. TSYNC must return exactly zero. The native C
regression probe covers these API paths; the final build/auto and mutation receipts
must supersede the pre-filter binaries. This is a namespace-creation restriction,
not general filesystem/network or io_uring confinement of the trusted SDK.

One additional bounded GLM-5.4 closure (84.942 s, seven source files) substantiated
no high/critical and judged the mechanism to close the observed alias path,
conditional on final-code replay. Its test-validity caveat is addressed by the
positive pre-filter alias probe and final negative mutations on the same host;
EPERM alone on an arbitrary host would not prove this filter caused the refusal.
The summed diagnostic in the C fixture is intentionally coarse, but the per-arm
mutants isolate failures. No further speculative review loop was opened.

Two incidental kernel statements in that review were inaccurate: namespace flags
fit the low 32 bits, not 25; `CLONE_INTO_CGROUP` does not require `CLONE_NEWCGROUP`
(the existing native owner exercises that combination without NEWCGROUP). The
conclusion does not depend on either statement: clone3, which accepts the target
cgroup descriptor, is refused outright in the SDK; ordinary clone cannot select
that descriptor. Keep executed oracles separate from reviewer explanations.

The final-code `maintenance-build-v4` completed native/type/55 Node checks and the
strict build, then reproduced the known GUI `No API key found` transient before
running its mutations. That failure is kept separately from subsequent isolated
same-binary explicit/auto replays. No root cause or filter causality is asserted;
this remains a release/default-rollout reliability gap.

## GUI startup auth follow-up — 6 December 2026

`glm-gui-auth-r1` and bounded `glm-gui-auth-r2` served `glm-5.4` with no tools.
The first candidate serialized refreshes; review identified head-of-line blocking
and remaining sequence invalidators. That candidate was discarded. Final changes
only replace cached-auth selection in explicit default/resume paths with bounded
live authentication, in pinned source and bundle. No substantiated high/critical
remains. The conditional virtual-only model regression was refuted by the actual
virtual auth provider and four new SDK checks. Auth errors deliberately refuse
startup; stale positive snapshots no longer authorize selection.

The existing setModel deadline patches predate this scope. The compatibility
restore helper has no shipped call site and is unchanged. Review source limits,
obsolete passing build, fixture cleanup error, and final execution evidence are
recorded in [model startup](model-startup.md). The two RVA rounds are recorded
once under `sepia GUI model startup authentication after 68e7357`. Command-journal
R1 remained excluded; the review finding labelled R1 about virtual providers was
unrelated to that disabled workstream. No new release gate was run.

## Strict session authority follow-up — 6 December 2026

The approved Claude Code/Z.ai source-only review attempt requested GLM 5.4 for
12 initial binding source/test files. It returned HTTP 429 (five-hour quota), with
only the synthetic error model and no reviewer verdict. This is not a clean
review. The final product integration still requires independent GLM review;
no GLM co-authorship or zero-finding conclusion is attributed to this attempt.
One journal entry records this under `sepia strict session model authority after
fe081d7`. R1 command-journal review was neither retried nor rerouted.

Author inspection found an interoperability defect before delivery: the strict
resolver initially disagreed with the pinned SDK on GUI literal-key escaping and
custom header placement/case overrides in grant fingerprints. The actual SDK
counterexample failed on that implementation, passes after correction, and its
mutants detect regressions. Execution, mutation counts and the interrupted-control
qualification are recorded in the evidence document. The successful earlier
startup-auth review must not be used to imply this new policy was reviewed.

Review backlog: live-profile admission transactions, strict subagent approval and
lease transport, binding quota reclamation/fork inheritance, shared account
rotation across controllers, paid-provider/OAuth and interactive/desktop release
qualification. Current account/grant checks fail closed; source review and execution
claims remain explicitly separate.

## Live authority and delegation qualification — 6 December 2026

Author inspection and executed counterexamples fixed descendant reservation leaks,
lease bootstrap duplication across ESM/extension instances, and missing system/tool
context at the provider boundary. The final strict carrier exercises nested and
background agents, messaging, stopping, ultracode/codemode and active revocation.
The evidence document separates failed controls, named mutation kills and final
replays. This is execution evidence, not an independent review verdict.

The second prior-binding GLM attempt also returned quota 429; both attempts are
recorded in the RVA journal. Three bounded source-only packets split the current
live increment into authority, transport and GUI surfaces, awaiting quota. No
GLM co-authorship is attributed. Delivery follows the user's explicit permission
to continue signing while quota is unavailable. R1 is neither retried nor rerouted.

Retrospective: keep full end-to-end delegation under native memory observation;
unit mocks did not reveal the original OOM or duplicate loader cache. Releasing
a hierarchy must reclaim reservations as well as invalidate capabilities. Keep
a separate ancestry-revocation oracle when recursive deletion makes the former
oracle redundant. Run mutation controls sequentially, including small probes.
The remaining release gate and isolated LSP index are the next wave work.


## Live profiles, delegation and confined LSP — 6 December 2026

Seven additional GLM source reviews completed through the same restricted route:
three live surfaces (authority, transport, GUI), native LSP and protocol, then two
bounded closures. Actual served model was `glm-5.4`; reviews had no tools and did
not execute probes. Author execution is recorded separately. R1 remained excluded.

| Finding | Disposition and evidence |
|---|---|
| Provider-wide consent showed only one model. | Reproduced before correction. Host wording now explicitly covers the account's models; wildcard grant semantics remain unchanged. |
| Implicit delegates survived a live profile change. | Reproduced. Commit retires their whole subtrees; independently granted valid chains remain usable. |
| Removed optional grant model prevented valid primary admission. | Reproduced. Omit an unavailable optional target without mutating its grant. |
| Failed profile startup left the input gate absent. | Reproduced through real SDK handlers, which catch startup exceptions. Initial/repeated failures now clear the old controller and refuse input; before-agent-start aborts as backup. |
| Caller data could overwrite control action/parent. | Captured on the synthetic socket, then fixed by construction order. |
| A pending GUI prompt could race a strict profile change. | Reproduced; pending acceptance now refuses the transaction synchronously. |
| Malformed LSP URIs exposed native error classes. | Red `Invalid URL` witness; normalize to the generic refusal. |
| Alleged host-root bind in native LSP (high). | Refuted by the actual mount-boundary test: host paths are invisible. No host-root bind exists in the launch vector. |
| Alleged snapshot leak on any nonzero server exit (high). | Refuted by lifecycle source and twenty exit-7 runs with zero leftover snapshots. Application `Code` and cleanup `Err` are distinct. Removing a snapshot after uncertain cleanup would be unsafe. |

Both bounded closures explicitly reported no substantiated high/critical finding.
The native review was supplied the lifecycle source missing from its first packet.
Existing native tests also prove timeout, readonly sources, denied network/user
namespaces and actual TypeScript definition/shutdown. A missing controller fails
and settles twice rather than wedging the service. Resource Close is idempotent.

Accepted bounds: same-target consent cancellation can deny other waiters, which
can retry. Worker application failure can revoke a profile transaction within its
bound. No producer slot is freed before verified settlement. Non-controller local
mode is outside the strict transaction contract. Catalog visibility of a stale
account grant is not authority: the request-time check still refuses it. Read
permissions classify paths rather than provenance of authorized hard links/copies.
Host-crash orphan reclamation and a future enlarged seccomp-filter pipe remain
unqualified. None of these reviews qualifies paid providers, all language servers,
all distributions or the full wave gate by itself.

### Full-gate integration closure

An eighth source-only GLM 5.4 review (`glm-lsp-gate-closure`, 16.358 s) examined
LSP no-address rule classification and strict-package import, usage and symlink
entry behavior. It reported no substantiated high/critical finding; no probes were
executed by the reviewer. Author red/green execution is recorded in the evidence.
The supported capitalized `LSP`/`Lsp` spellings are canonicalized and now tested.
The official strict task requires a fresh ordinary payload and refuses an enriched
old tree; direct manual reuse across different server versions is not qualified.
The two fixture corrections found by the full unit suite preserve its assertions
and add no permission bypass. R1 remains excluded.


## Multilingual LSP and runtime capacity — 6 December 2026

Seven GLM 5.4 source reviews completed for the bounded index, native assets/protocol,
closure, two integration rounds, early admission and shared archive backing. Each explicitly reported no
substantiated high/critical finding. The initial maximum-effort index attempt
expired at 420 seconds without a verdict; the bounded low-effort retry completed.
The first shared-runtime attempt hit the five-hour quota (429, zero usage, no
verdict). After the recorded one-hour backoff, its retry completed in 113.124 s,
served by GLM 5.4 (31,934 tokens), with no high/critical finding. Reviews had no tools: author-executed probes,
not model claims of execution, establish the findings below. R1 is excluded.

| Finding | Disposition and evidence |
|---|---|
| Imported hidden/dependency paths reached native validation. | Filter unrepresentable imported paths before projection; explicit invalid paths still refuse. Red/green index probes retained. |
| An unusable nearest Go module could fall through to an ancestor. | Existing unreadable/invalid module files now refuse; the synthetic fallback applies only when no usable local file is present under policy. |
| Bare extensions and multiline Python imports were mishandled. | Require a basename; recognize bounded continuations and grouped literal imports. |
| Early push diagnostics could look complete. | Require explicit pull diagnostics from all three servers; admit only the fixed Pyright diagnostic registration and bounded refresh acknowledgement. |
| Cancellation could wait indefinitely for an owner. | Three-second grace, stop only the owned child, destroy local pipes and poison uncertain service reuse. Forced termination never attests native cleanup. Red/green stuck-owner probe retained. |
| Shared comment grammar, Go raw strings and Python semicolons missed imports. | Language-specific lexical handling, reproduced before correction. Invalid/incomplete source remains a partial lexical projection, not a full parser. |
| Host capacity did not cover archive plus extraction. | Real 540 MiB padding witness failed the old limit. Conservative build/admission bounds now cover bytes and entry overhead. Later sharing removes the redundant archive copy entirely. |
| Runtime preparation happened before busy admission. | Acquire the exact session lease before preparation; retain it through the private execution helper. A busy-vault counterexample failed before this change. Failed preparations keep inspectable bounded reservations. |
| A remote descendant holding stdout allegedly prevents the owner's close event. | Refuted by the actual probe: close arrived after 3.7 ms while the descendant held the pipe for three seconds. The distinct stuck-owner cancellation case is retained. |
| The image descriptor close-on-exec check was allegedly vacuous. | Refuted: immutable.Start appends the image after descriptors 3–5, at descriptor 6; the native witness exercises this launch. |
| Background Wait allegedly ignores cancellation. | Refuted: StartWorker separately watches the original context and stops the worker. Bounded archive verification is not immediately interruptible. |

Intentional limits include projection-only references/symbols, no third-party
module acquisition, no executable project configuration and no whole-repository
semantic graph. A synthetic archive receipt above 1 GiB is outside the actual
closed-USTAR producer's admitted byte/entry budget; arbitrary private-helper leases
have no caller-controlled route. Neither is evidence of an exercised product bypass.
The final sharing review found no break in lifetime, authentication or read-only
behavior. Its three low findings concern full archive rehash/inspection per product-session start,
allocation churn on caller retries, and additional descriptor-type/worker-visibility
test coverage. Ownership transfer and sealed inode reuse already have passing native
witnesses. The language-only controller route, exercised by the real LSP tests,
bypasses product.Control and does not rehash this archive for each navigation call.
The actual public control includes one live GUI plus a second launch and
passes under the stated 4 GiB bound; it does not qualify arbitrary simultaneous cold
hosts or retry storms. Abrupt bootstrap death/recovery and the suggested expanded
matrix remain unqualified. Authentication originates in the carrier's embedded build
inputs, not an independently trusted digest supplied by Init itself. No additional
production change was required by this bounded review. Subsequent full-wave
qualification passed both bounded stages, with all fourteen exhaustive families
and the complete serial E2E suite. The final source and binary hashes match the
recorded candidates; exact results and explicit skips are in the evidence document.
These executions strengthen the tested contract without broadening the intentional
limits above.


## Incremental semantic index and confined edits — 7 December 2026

The session catalog batches actual document symbols across authorized source
projections, reuses unchanged entries, and confirms reverse-dependency references
with real LSP requests. Imported-use selection resolves the definition before
choosing sibling callers. Pagination pins a generation; file/policy changes refuse
stale results. Candidate-presence metadata detects newly resolved imports even
when directory timestamps share a filesystem tick. TS/Python sibling creation no
longer causes unrelated source bytes to be reread. Query validation still scans
catalog metadata; directory-only discovery and Go package sibling freshness remain metadata based.

Rename, formatting and ready edit-bearing code actions produce bounded, expiring
session proposals. Application uses the ordinary SDK edit pipeline per file, with
plan/deny checks and GUI consent, including through codemode. It checks source
preimages, UTF-16 boundaries and overlaps, preserves BOM/uniform newline conventions,
and reports partial or uncertain writes without rollback. Resource operations,
server commands and unresolved actions do not execute. There is no new cross-process
CAS or atomic multi-file transaction guarantee.

Seven completed GLM source reviews cover the catalog, proposal lifecycle, corrected
candidate-resolution cache, nullable code actions and the actual permission bridge. A larger proposal packet
previously timed out without a final review and is not credited. Confirmed findings
were reproduced before correction: failed refresh discarding a valid catalog,
repeated metadata checks/source reads, serial reverse queries, missing yielding,
unrelated failed formatting cancelling a rename, and source creation rereading
siblings. An alleged high BOM failure was refuted by the actual SDK BOM/LF/CRLF
regression test; Node's default TextDecoder strips the leading BOM in both readers.
No substantiated high/critical remains from these reviews. Nullable formatting or
rename responses still fail closed; this low protocol-consistency limit was retained.

Qualification is complete: the immutable native/public/strict GUI controls, all 351
affected mutations and both full wave-gate stages passed. The dated hardening
evidence records exact counts, skips, timeouts and resource observations. No
paid-provider call or complete arbitrary build graph is claimed.

The last permission integration review found no substantiated high/critical issue.
Its conditional stale-policy claim in final rename verification was refuted by an
executed test: `MonorepoIndex.dependents` awaits its own revision-checked validation
and refuses a policy change during that await. Conservative uncertain-file reporting
after cancellation/shutdown is retained. An independently reproduced consent defect
was fixed: a session-wide write grant no longer invalidates an in-progress application;
live read authorization is still reloaded after every nested edit. The actual strict
GUI passed with one session grant covering all five edits. The earlier five-dialog
expectation failed after the operation succeeded; the corrected replay uses the same
immutable binary. No new product change was made for the conditional review claim.

The full unit gate then exposed one missed integration entry: `lsp_apply` was absent
from the no-address tool set used to reject ineffective domain deny/ask rules.
The real registered-schema census failed before correction; the tool is now listed,
with deny/ask, harmless allow and entry-removal mutation coverage. The bounded seventh
GLM review found no product defect in that correction; its allow-case test gap was
filled. The failed full-gate receipt remains separate from the replacement run.

The two-stage harness needed a handoff repair after its first stage succeeded: an
obsolete stage-name condition left a variable unset. Source hashes, the successful
receipt and collected scope were reverified before resuming only the second stage;
both binary hashes were checked across it. This was a driver failure, not a product
fix or a reason to credit the original driver as successful. The replacement gate
finished with zero test failures/cancellations and zero full-family violations.

## Confined call hierarchy — 7 December 2026

The bounded GLM 5.4 source review covered seven files (58,527 prompt bytes) and
completed in 164.044 seconds, using 20,626 tokens. It found no substantiated
high/critical issue. It did not execute probes. Native containment evidence comes
from the author's confined controls and the existing runtime qualification.

The low URI-layering observation is intentional: prepared items must name projected
sources before follow-up, while final call-edge locations pass through the common
`languageResult` boundary, which also admits immutable standard-library labels.
Rejecting every non-projected callee inside the helper would remove that supported
navigation. Tests now exercise foreign `from` and `to` URI rejection and retained
standard-library mapping at the actual boundary. No product fix was needed.

The alleged ineffective opaque-data guards are not a regression: the public-result
validator explicitly refuses data-bearing envelopes, including if sanitization were
to regress. Direct negative tests and guard-removal mutations exercise both item
and call-edge checks. The assertion message describes its failure condition rather
than an expected state. Bounded revalidation across at most 16 items and valid empty
ranges are accepted protocol/implementation choices, not open defects.

The subsequent packaging failure was corrected by relocating the pure protocol
helper into the carried extension subtree; its contents are byte-identical to the
reviewed module. Fresh public CLI/GUI and native tests then passed. Test witnesses
were strengthened for the call-count limit and immediate follow-up refusal. The
range-count removal was equivalent under the stricter byte cap; its replacement
checks that a restrictive range guard cannot reject a valid call.
All 44 affected mutations and both complete wave-gate stages passed. No test
failure/cancellation or full-family violation remained; exact counts, skips,
timeouts, resource pressure and source/binary integrity are in the dated evidence.

## LSP5 review disposition — 7 December 2026

Sol replaced unavailable GLM on Jo's explicit instruction. Two read-only source
passes found no substantiated critical/high issue. Parent-executed red/green tests
cover cache-outage fallback, host authority partition, immediate revocation, stale
first-page generation and avoiding a full cache-directory scan on hits. Native
storage-fault tests retain one computation and its answer. The residual shared-socket
history concern was addressed after closure by suppressing cache status in worker
responses; it does not authenticate the logical parent selector or conceal timing.
All workers sharing that endpoint remain one OS authority. No GLM verdict is credited.

All 116 affected mutations, the final immutable qualification and both complete
wave-gate stages passed. No test failure/cancellation or full-family violation
remained. Exact receipts, failed attempts, availability-oriented mutation limits and
remaining catalog/build-graph limits are recorded in the LSP5 evidence section.

## LSP6 canonical restart batches — Sol review

Jo's explicit Sol replacement for unavailable GLM remains in effect. The reviewer
first rejected a worker-supplied catalog checkpoint as a source of completeness:
remount changes live identities, while omitted files and absent import candidates
cannot be authenticated by hashing the supplied subset. LSP6 therefore remains
within exact native artifact reuse after fresh authorized discovery.

Implementation pass: zero critical/high, one medium availability finding. Completed
discovery directories were checked only at final publication. A parent-executed
red witness observed native work after the directory had changed; the fix validates
all discovered directory revisions before the first native shard. One bounded
source-only closure pass found no critical/high or remaining new finding. It
confirmed the correction and documented final-only detection of changes during
analysis. The parent then advanced the fixture directory timestamp explicitly to
avoid a coarse-clock race; product code did not change after closure. Effort and
token counts were unavailable and are not invented. Review metadata and two journal
entries are retained; no GLM verdict is credited.

All 21 affected mutations, the fresh immutable runtime (14 real native tests and
both CLI/GUI scenarios), units and all full families passed. The original E2E had
one intermittent startup failure; its isolated scenario and complete file passed
without source changes. The cause remains unestablished; the failed run is retained. Canonical fresh batches do not imply warm/cold in-process equivalence,
atomic snapshots, persistent catalog metadata or no-rescan resume. R1 remains
inactive and excluded. No push, main advance or installation.

## Startup auth capsule freshness — 8 December 2026

Jo requested Sol explicitly. Source-only diagnosis isolated the synthetic fixture
path from production broker bootstrapping; the parent then ran the old archive's
own package against the four existing deterministic race witnesses. All four fail,
while the current eight checks pass. No separate current product regression is
established. The implementation review found zero high/critical, one medium double
shell-quoting bug in the new task, and one low admission/skip behavior observation.
The medium was reproduced and corrected. Early refusal of an explicitly supplied
stale archive remains a deliberate tested contract even without cgroup. Bounded
closure found no high/critical or substantiated regression. The parent then fixed
only the nested Node test environment after qualification exposed an inherited
runner marker. All execution is credited to the parent, not the source reviewer;
effort/tokens are unavailable. The rebuilt capsule then exposed four missing
strict bootstrap fixture responses. A further gate-driven source review confirmed
the exact root-only synthetic handshake without any high/critical finding; its
removal is killed by the real provider E2E. Four dispositions are journaled.

Final types, targeted tests, ten mutations and all nine real CLI/GUI runtime
session cases pass with the freshly built capsule. Failed attempts are retained.
The guard certifies two startup adapter members, not every byte's source freshness.
The native archive identity checks remain separate. No GLM or paid-provider verdict,
R1 review, installation, main advance or push is implied.

## LSP7 complete persistent catalogue — 8 December 2026

Jo explicitly requested Sol after GLM authentication failed. Eight source review
rounds covered native namespace ownership/transfer, complete host manifest creation,
persistent generations, worker restore and packaging. A supplied worker checkpoint
is not evidence of completeness; the host creates the full authorized catalogue.
Native watcher ownership and known-content checks also cover changes that ordinary
metadata checks alone would miss.

Two high findings were corrected: peer UID admission on the abstract native endpoint,
and missing catalogue modules in the carried runtime. Medium findings covered
revocation on worker exit, retaining the mounted workspace when optional proof
transfer fails, atomic cache publication/storage bounds, failed refresh preserving
a ready catalogue, and classic refresh accidentally reusing restored records after
losing their attestation callback. A low private-count disclosure was removed.
Parent-executed red/green witnesses and mutations verified the corrections. The final
small classic-refresh correction was tested after the bounded source pass; no extra
source closure is claimed. No GLM verdict or R1 review is credited.

Jo's cleanup subsequently deleted the old checkout and most verbose qualification
artifacts. All 36 intended changed files were salvaged with SHA256 verification and
restored over the signed base in a new worktree. Prior observations remain labelled
as observations; they are not reconstructed original receipts.

The operational disk controller received separate Sol source review. It now has one
owned copy, a supervised disk/free-space budget, an independent in-unit watchdog,
componentwise no-follow source reads, and one teardown gate used on both ordinary
and exceptional exits. Findings about launch acknowledgement races and ENOSPC skipping
the kill were fixed. Instead of another source enumeration of the same seam, bounded
contract tests exercised two pre-fix red failures, eight green cases including a
96-state admission matrix and four guard weakenings. Live initial/outer/inner budget
refusals verified rejection and owned-scope teardown. Final small operational fixes
have executable evidence, not an additional source-review closure claim. These
scripts are qualification scaffolding outside the product and do not alter product
sandbox authority. Effort/token metadata unavailable from the reviews is left unknown.

The resumed qualification exposed a transient nonzero disk traversal while E2E
fixtures were changing. The stopped tree measured successfully; the exact failed
filesystem entry was not captured. The initial retry-only helper still refused
during GUI cleanup. Sol's next review found no high/critical and a medium limitation:
a disappeared path can hide a renamed subtree whose blocks remain allocated. The
final helper retries before returning an explicitly degraded estimate and requires
25% headroom for that estimate. It preserves the independent free-space floor,
limits private diagnostic storage to 64 KiB and emits only counters. It remains a
periodic estimate, not a hard quota. Eleven parent contracts cover disappearance,
unknown/mixed errors, deadlines, actual GNU diagnostics and the kernel diagnostic cap;
owned-cgroup budget termination passed again after loading both supervisors. Final
small fixes have executable evidence, not an additional source-review closure claim.

The same interrupted run revealed an independent egress fixture failure, reproduced
alone. Its foreground witness received its signal callbacks and was killed during
terminal cleanup before the check's grace expired. The fixture now starts a detached
but traced descendant, installing handlers and publishing its PID before an IPC
readiness handshake. It retains the escalation-warning and disappearance assertions,
with bounded orphan-reaping time. Sol found no high/critical; its minor PID-validation
suggestion was applied before qualification. Types, all seven cases and all three
forced-cleanup mutations pass. The egress product implementation is unchanged.
The full E2E qualification now passes across 28 files: 345/354 cases, nine
launcher-inapplicable skips, no failures or cancellations. All fourteen guarantee
families and 315 affected mutation kills are accounted for, with earlier observations
distinguished from retained receipts. The replay kept source/runtime hashes intact,
peaked at 10.24 GiB and recorded no owned-scope OOM. One live degraded ENOENT estimate
was accepted by each supervisor; other errors remain refusals. Each file completed
its scratch cleanup. The sole final copy and lock were removed after compact proofs
were exported. Successful earlier files and families were retained, not repeated.


## UDR bounded delegate context and explicit recovery — 10–11 December 2026

Jo authorized Sol as the review route. The existing `gpt-6.2-sol` reviewer examined
the design, implementation and two bounded correction rounds without runtime
probes. The parent ran all witnesses inside the qualification confinement.

The initial high findings concerned fallback outside the approved recovery binding,
premature positive completion, and settled-turn publication racing the next turn.
Fixes bind each launch to the approved run incarnation, synchronously enqueue the
parent-owned settled checkpoint, and freeze the notification's result observation.
The first bounded round found that the old source leaf could survive a branch
transition and that descendant settlement could bypass direct-child protection.
The final implementation binds the new attempt's durable entry and gives its
launcher run-wide completion ownership. Explicit stop, failure and budget closure
still work. No remaining high/critical finding was reported in these bounded paths.

Medium findings corrected canonical cwd retention, raw predecessor/provenance
validation, rollback after failed publication, missing settled-context/todo labels,
and refusal without writing onto the old branch when the new anchor is absent.
The last medium correction has executable witnesses and a killed mutation; it is
not claimed as a further source-review round. The parent subsequently reproduced
an old acknowledgement writing idle after a new turn started but before output.
Its guard now preserves the running mailbox observation. The real-process witness
was red before the fix and green after it, and its dedicated mutation is killed.

`sol-review.json` in the lot's compact evidence directory records three implementation
rounds and the parent follow-up. The three journal entries are retained separately.
This review does not certify exactly-once external effects, a durable mailbox,
automatic dispatch or R1. No GLM or paid-provider verdict is credited.

The affected mutation pass exposed an insufficient older stop witness. Its
whole-workflow shutdown also closed the team publication channel, masking the
removed child-stopping guard. The final witness retains that case and also stops
one delegate within the original model turn, requiring no durable late checkpoint.
A separate user prompt was not a valid setup because it releases the workflow;
that failed witness extension is retained. The corrected source and immutable E2E
pass and the exact mutation is killed. Product code did not change for this repair.


## UDM durable team messages — 11 December 2026

Jo selected Sol (`gpt-6.2-sol`, xhigh) for the design and implementation reviews.
These were source reviews; the parent executed the confined witnesses. The design
review required parent-bound actor identities and receipts correlated with runtime
message-end. The first implementation round found five high and two medium issues:
participant privacy, pending-body access, fallback to live delivery after a managed
send loses authority, stale branch authority, revoked grants, inbound-cap handling
and internal permission tables. The corrected implementation keeps durable sends
inside their original managed scope, checks current authority and reserves broadcasts
atomically.

The first bounded correction round found two high issues and one medium issue:
an ordinary observer could reanchor an older branch, and an asynchronous grant check
could outlive the branch authorization or leave an old positive reply after throwing.
Publication now requires the existing latest run anchor. Replies remain provisional
until the final root authorization; there is no further asynchronous authorization
between that check and body use. The closing source review reported no high or
critical finding in these corrections. It retained one medium availability limit:
a navigation race may latch the observer-failure guard until extension reload.
UDM-NAV is a separate follow-up; UDM does not claim that limitation is fixed.

The mutation pass also exposed an older missing-anchor recovery witness that did
not observe an abort side effect. Its strengthened assertion requires an unchanged
abort count as well as no launch or journal write. Sol reviewed that test correction.
Two costly brace-analysis mutations eventually failed their CPU assertion after
minutes of synchronous computation. The same four inputs and 1000 ms CPU assertion
now run in a child with a 30-second collection deadline. Startup/import errors,
crashes, inconsistent status/CPU records and a stall after a completed measurement
are classified as non-execution, never named mutation kills. Sol's two source rounds
shaped that distinction; the parent owns the calibration and mutation evidence.

A separate grep-cost investigation reproduced the existing 2500 ms CPU threshold
failure. The narrow `lstatSync(..., { throwIfNoEntry: false })` change avoids creating
exceptions for missing rule paths while retaining the same lexical suffix fallback.
An instrumented comparison measured 4407 ms on the original first attempt (3102 ms
best of three, failing) and 1319 ms on the corrected first attempt (passing). Earlier
alternating runs were variable, so this is not a universal speedup claim. Sol found
no material semantic issue and reviewed relocation of the existing missing-target
mutation to the new undefined-entry branch. Thresholds, cache lifetime and permission
budgets were not relaxed.

No GLM or live-provider verdict is credited. Review dispositions, comparisons and
executed qualification receipts are retained separately in the three UDM evidence
directories named in `hardening-evidence.md`.


The third reboot used a separately reviewed in-place recovery of the sole candidate.
Sol found that the old fresh-copy cleanup pattern would delete adopted data after an
admission or between-control failure. Retirement is now armed only by explicit final
`finish`, after successful admission and settled teardown. The owner additionally
requires the matching boot and held root identity. Preflight binds prior state and
terminal receipts to the boot/root/source snapshots; the distinct group-17 recovery
requires all 13 named kills, the successful service footer, unchanged source/modes
and runtimes, and no budget-refusal marker. The lost parent-client status remains
unknown. The bounded closing source review reported no further material issue.

Sol also reviewed the local 64 KiB faux-stream setting for the oversized background
fixture: no high/medium issue, full final records and assertions preserved. An extra
runner mutation using that witness was added alongside the ten index mutations.

The final fixture-snapshot aggregation review tightened source attribution and required
the exact non-skipped seven-turn witness plus all 24 subagent cases. The bounded
closing source review found no material residual issue. The successful build service
with an ENODEV monitoring refusal keeps its failed receipt; separately verified
artifacts and successful runtime smokes do not rewrite that historical result.
