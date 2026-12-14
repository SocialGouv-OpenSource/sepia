# Harness hardening evidence

Status: implementation in progress, 2026-12-04. This is a local integration wave;
main, the installed Debian package and the remote have not advanced.

## H0: selected contracts, open integration gates

Signed contract commit: `5729a8d0366a387de44802fd2feb1463eb59bd6b`.
Signed R0 commit: `9c0950ec981e1cb2290e70bca23d620e1c1a74ae`; profile fix:
`05b5db1377b3dad8a02d1cca51e3480a821c1464`.
[ADR 0003](adr/0003-linux-isolation-and-recovery.md) records the trust boundary,
private workspace, provider broker, transcript ownership and journal decisions.
Nine confined component assertions passed on Node 24.21.0. This does not qualify
CLI/GUI/classifier/child integration, seccomp, cgroups, distributions or power loss.

## R0: transcript writer and explicit recovery

The immutable pi 1.5.2 unbundled manager and its shared CLI/RPC bundle are transformed
in memory only after their original hashes match. Launches additionally check all
executable bootstrap hashes. The payload includes the adapter, table, writer and
recovery command. The source-only integration does not qualify `--pi=system`.

First creation and forks publish without replacing an existing destination.
Rewrites write a private temporary file, synchronize it, replace atomically and
synchronize the directory. Appends synchronize before returning; a failed write or
sync poisons that manager. Syntax, UTF-8, version and current-format graph failures
are explicit. Recovery creates a new file from the intact prefix and leaves the
source unchanged. An interrupted initial link publication can leave two links;
normal loading refuses them and explicit recovery copies their evidence.

Observed evidence:

- The unmodified writer failed five of the first nine regressions (rewrite/first
  write failure, read-side mutation, corrupt-tail acceptance and sync failure).
  The adapted writer passed all nine. Later tests cover byte budgets, directory
  safety, killed publications, graph links, fork/migration and EN/FR recovery.
- The independent missing-parent finding reproduced as silent context loss.
  Graph validation now refuses it. The torn UTF-8 finding was fixed by decoding
  one record at a time during recovery.
- A real scripted RPC turn with an injected assistant-record write failure
  stops before executing its file tool. The ordinary control executes that tool.
  Public message events can precede persistence; they are not durable receipts.
- An initial 150-test targeted run passed. The wider run passed 2,904 of 2,905
  tests; its sole failure was the standalone decoy oracle, which expected the
  substituted bootstrap to execute. The updated oracle asserts the hash refusal
  and separately proves a direct attempt reaches the decoy.
- The first mutation campaign killed 127/127 selected mutants; 544 copied source
  hashes matched afterward. A subsequent campaign killed 127/128: the new symlink
  test also had missing unrelated bootstraps, masking the omitted link guard.
  Its fixture now supplies valid unrelated files. The focused rerun killed that
  mutant; all 128 R0 mutants are detected. The two profile mutants also failed
  their named regressions. All 544 source hashes matched after each campaign.
- Final targeted run: typecheck and 280/280 tests passed, zero skips or failures.
  The earlier failed runs remain documented, not replaced by this result.

The writer is synchronous and assumes one logical owner. R1 still owns durable
command acceptance, fencing and reconciliation. These tests are process-crash
and injected-I/O evidence, not hardware power-loss tests or complete semantic
validation of arbitrary conversation records.

## Standalone qualification in progress

The gate ran on a disposable copy of signed commit
`6f6d89b62e8f5a30459924706522094e01444f7b`, with 548 source hashes recorded.
The payload built successfully (18,670 entries; 274,102,272 tar bytes), the static
binary answered 1.5.2, and typecheck plus carrier/desktop Go tests passed. Payload
ID: `a575f7c72f162e5d4cd40f951ca523658819cc4f6419bba3014c8e6565bbc69f`.
Binary SHA-256: `9f8f0ce7b1743db4b8070fe269c2e7244acf67449f3ab500cd590259e22ec3e8`.

The unit run ended with 2,898 passes, one failure and one skip (2,900 tests;
777.423 seconds). The skip is the devbox-current-checkout PATH assertion: the
outer devbox belongs to the integration checkout, not the frozen copy. The short project-rule case in `grep-tool.test.ts` measured
2,849 ms of thread CPU for 100 names under 70,643 rules, exceeding its 2,500 ms
ceiling. A single isolated rerun of that exact test passed, under the same binary,
decoy gate and confinement, without changing source or threshold. That establishes
an intermittent result, not its cause. The initial gate remains status 201; it is
not reported as an uninterrupted successful gate. The relevant matcher, filter
and test sources are unchanged from main.

All 548 source hashes and the binary hash matched after every remaining stage;
all pinned-pi decoy logs were empty. The sampled guarantees passed 48/48 in
3,209.373 seconds. The 14 full families completed with status 0 in 7,367.968
seconds: 1,045,904 candidates, 511,806 executed, zero observed violations and
204 initial timeouts. Twelve known `tail`/`rev` cases remained explicitly unjudged.
The key family also identifies 32 wildcard keys whose chosen name is unused by
its generated commands; absence of execution is not evidence about another name.
Full-family log SHA-256:
`803807c78b0a4d649a9878100593a124c8f957429544f7253aafd0fba98df24f`.

The E2E stage ended status 201: 334 tests, 323 passes, two failures and nine
inapplicable skips, 530.096 seconds including the wrapper. The transcript fault
fixture used `NODE_OPTIONS`, which the standalone carrier intentionally removes;
its injected fault was therefore never reached. The web session returned its
answer but timed out awaiting settlement on the next prompt. These are retained
failures, not an uninterrupted green gate. Receipts and logs are under
`.scratch/hardening/gate/remaining/`; no run remains active there. E2E log SHA-256:
`83008706f1c82be52ce4c05e4a34027fa88903403173df276f0236b273d6f6ff`.

A separate real-RPC ordering probe reproduced the harness race deterministically:
if settlement is delivered before the prompt acknowledgement, the old harness
waits for a second settlement that will not arrive. It failed with the actual
answer already recorded. The correction takes the counter baseline before sending.
The fault fixture now loads as an explicit synthetic extension, preserving the
carrier's environment filtering. Both corrected scenarios pass through the source
launcher and the rebuilt standalone package.
Live-provider qualification has not run in this wave.

## Profile availability regression exposed during qualification

The intermittent startup refusal was observed with a known `fake/main` model but
a profile marked `unavailable`. In pi 1.5.2, `ModelRegistry.getAvailable()` returns
a synchronous compatibility snapshot while authentication refreshes asynchronously.
Awaiting that array does not await authentication. A deterministic RPC fixture
replacing the facade's `getAvailable()` with an empty array fails before the fix
and passes after using `getAvailableOfType("chat")`, with a ten-second discovery
deadline. That fixture does not hold the internal configured-provider snapshot
stale. The subsequent review identified that separate setter precondition, global
provider-auth interference, native-control races and an unbounded second auth
check in the setter. The real-runtime reproductions confirmed each case. The
correction queries only the selected provider and carries a ten-second application
signal through the real setter. A narrowly scoped bypass removes only the stale
compatibility-cache precondition: live authentication remains mandatory and
cancellation is checked again immediately before changing the model. Native model
choices also have their own ten-second auth cap. Rollback has a separate ten-second
budget. Changes to model and thinking made during lookup are reconciled separately.

The real SDK tests hold the internal configured-provider snapshot stale, reject or
stall unrelated authentication, stall the second auth check, cancel after auth
succeeds, and reject unauthenticated providers despite the scoped cache bypass.
The new native-selection test failed before the patch, then refused the held auth
check after about ten seconds without a late model change. Bundled RPC cases also
cover the extension-loader boundary and mandatory live authentication.

pi also queues `ui_prompt_end` without awaiting its handlers. The dialog regression
now observes the final profile status, rather than treating the earlier dialog
response as a completed transition. Its pending-state assertions remain intact.
Live-provider qualification is still outstanding; the previously observed
OpenCode Go quota refusal is not treated as a successful provider test.

## S1: private capture component only

The initial `carrier/sandbox` component copies into a private destination, retains
baseline hashes and rejects shared inodes, links and special files. It does not
activate a system sandbox. Independent review found a same-device bind-mount gap
and a destination-inside-source gap. Both reproduced under confinement, then passed
after mount identity checks on held descriptors and a pre-write ancestry check.
The destination parent must be a supervisor-owned vault inaccessible to workers.
The Go sandbox suite passed. All ten selected S1 mutations were killed by their
named tests; all 548 source hashes matched after the disposable campaign.
The full mutation registry had 5,147 unique, non-stale anchors.

A subsequent review exposed two additional cases. A lateral destination bind alias
caused writes into the protected source before the old ancestry walk rejected it;
a legitimate search-only ancestor was also refused. Both failed under the nested
confinement. The correction replaces that walk with a bounded source preinventory
that compares directory identities before any destination write. The vault and its
relationship to the source must remain stable and inaccessible to workers across
both passes. Both regressions and the sandbox suite now pass. This does not turn
the copy into an atomic filesystem snapshot or an apply operation.

[The execution inventory](hardening-execution-inventory.md) expands the inherited
pi process/thread sites and records the mandatory policy projection before any
private capture is mounted. A raw capture is not a protected-file filter.

Symlinked dependency trees, Git linked-worktree translation, conflict-aware apply,
provider authority, namespace launch, seccomp and lifecycle qualification remain
open. Do not mount this component as a production boundary before those gates.

## Review and execution constraints

Sol was requested for independent review. The exact served model identifier was
not exposed. Its final R0 bounded review reported no High/Critical in the graph,
UTF-8 and private-ancestor fixes. Some subsequent delegated attempts were
interrupted by the service's content filter; later Sol static reviews did return.
The later findings were reproduced on a 554-source copy: 13 expected Node failures
(six channel, five real SDK and two profile-control cases) and two Go capture
failures. A missing shutdown `reason` was a separate fixture type error, corrected
without changing an oracle. A separate ordering probe failed on the test harness.

The revised channel operation explicitly separates event iteration from producer
settlement, retains capacity until both finish and the socket closes, binds each
socket to its first lease, cancels on write EOF, and snapshots validated limits.
It remains an unconnected development component; message-schema normalization,
real provider adapters, external process supervision and entry-point integration
are still required. See [the channel contract](model-channel-protocol.md).

A source-only review of the revised drafts reported no High/Critical in that
bounded delta. This is not a runtime qualification verdict. On the corrected
558-source copy, typecheck, 195 targeted Node tests, the Go sandbox suite and
14 source-launcher RPC tests passed, with all source hashes unchanged. All 5,196
mutation anchors were unique and current. All 92 selected mutations were killed, with all source hashes restored (202.085
seconds). The rebuilt standalone package passed the same 14 RPC scenarios in
40.932 seconds, with unchanged sources/binary and an empty pinned-pi decoy log.
Payload ID: `5c0e769542fc09647c16d7de60e8aec7679c89f9097a2f02d3191972f84052c9`.
Binary SHA-256: `fce002b59901722e328d7fb659cdfd4b615b87159a770b1ceb569304e5c9866a`. The final bounded independent review ran 33 Node tests and both Go regression
probes successfully, with 558 source hashes unchanged, and reported no
High/Critical within that scope. Its requested route was `gpt-6.2-sol/max`; the
served model identity was unavailable. The report, raw logs and receipts are
preserved in `review-corrections/reports/`. Six preparatory reports originally
kept only in temporary files were no longer available at final review; they were
not recreated as originals. Their findings were reproduced in the preserved red
runs and the final applied delta received the independent execution above.
Corrected source tests do not retroactively
qualify the older frozen binary. No merge qualification or active system sandbox
is claimed. Reproductions, preserved drafts and receipts are under
`.scratch/hardening/review-corrections/`.

All executable probes ran inside the plan's outer user/network confinement plus
read-only mounts, hidden home, private temporary/runtime directories and a PID
namespace. Mutation runs use disposable source copies with restoration hashes.
No installed dependency, real transcript or credential was used as a fixture.
Local logs and scripts are retained under `.scratch/hardening/`.

Earlier wrapper setup queried `go env GOMODCACHE` before the inner hidden-home
mounts without `GOENV=off`. That lookup could consult a personal Go configuration;
no such file was inspected to determine whether it existed or was read. The
recorded test subprocesses still ran under the stated confinement, but the setup
cannot support a claim of no personal-configuration lookup. Subsequent persistent
wrappers and the independent review disable GOENV before this query.

The independent GOENV canary used only a disposable HOME/XDG directory. Its
synthetic cache setting affected the default lookup and was ignored with
`GOENV=off`; both commands ran under the outer and inner confinement. This proves
the guard's effect without inspecting the real Go configuration.


## H0 Linux capability preflight — 2026-12-04

This wave adds `carrier/isolation` and a separate trusted static diagnostic helper.
They are not connected to production sessions or included in the release payload.
The [component contract](linux-preflight.md) explicitly excludes worker seccomp
policy, FD sanitization, lifecycle/resource containment and supported-platform
qualification. No main advance, installation or push is part of this lot.

All executable checks used the authorized outer confinement and an inner
read-only filesystem, hidden home, private temporary/PID/runtime directories and
only a disposable candidate writable. `GOENV=off` precedes cache lookup. There
were no personal-config reads, host inventories, real providers or live sessions.
Evidence is under `.scratch/hardening/linux-preflight/`:

- `red`: the initial empty implementation compiled; the real-capability and
  cancellation tests failed, while refusal of unavailable executables passed.
  Exit 1, 9.891 seconds, source hashes unchanged.
- `green-v1`, `green-v2`, `green-v3`: real diagnostics refused respectively the
  nested-user-namespace, environment and read-only-runtime observations. The
  oracles were corrected: fork/exec before the Go runtime instead of multithreaded
  unshare; exact private PWD included; actual read-only mount flag plus write-open
  refusal rather than EROFS alone. No required facility was dropped.
- `green-v4`: all eight top-level tests and their 22 evidence-validation subcases
  passed (17.685 seconds wrapper). This preceded the review corrections below.
- `review-red`: the review's direct-invocation finding was reproduced: Observe
  returned no error outside its boundary. Exit 1, 17.294 seconds wrapper. The
  helper now rejects before nested execution or private-file writes and checks
  that `/probe` is its own executable on a read-only mount.
- `green-v5`: all Go packages in `carrier` passed (carrier 8.860 seconds,
  isolation 5.345 seconds) and TypeScript typecheck passed. The wrapper then exited
  1 because it named a nonexistent `scripts/stale.mjs`; that was a runner error,
  not a source/test failure. The actual anchor check was performed next.
- `mutations`: 5,219 unique anchors, zero stale. 22/23 mutations were killed in
  28.122 seconds. The namespace-count mutant survived because the missing-entry
  fixture was also rejected by another guard. No source was left mutated.
- `green-v6`: one additional unexpected-namespace fixture isolates that guard;
  the one selected mutant was killed (6.545 seconds wrapper). Thus all 23 named
  mutants have been seen red; the original 22/23 receipt remains preserved.
  All 562 source hashes were restored/unchanged after both mutation runs.

Preparatory mutation validation also stopped on two nonunique/missing anchors
before any mutation ran. One attempted wrapper then exited 127 because its script
had not been created. These attempts do not count as executed tests. No thresholds
or skipped capability checks were introduced to obtain the final results.

The first bounded Sol review reported two medium and one low observations, no
high/critical: actions before the diagnostic's own boundary, deadline/late
cancellation wording and handling, and insufficient namespace-identity grammar.
The first was reproduced at runtime. The process deadline's scope is now explicit
(it does not interrupt kernel I/O during path inspection), cancellation is checked
again before accepting success, and canonical numeric nsfs identities are required.
The review also identified the redundant missing-namespace oracle, corrected above.
The independent `green-v6` run subsequently passed all 12 top-level tests and
23 evidence-validation subcases: 5.385 seconds test process, 9.918 seconds wrapper,
562 source hashes unchanged (`independent.log`, `independent-receipt.json`).
The requested review route is Sol/max; the served model identity is unavailable.
The final report is `review-final.md`. None of these receipts qualifies the full
H0 exit gates or a production system sandbox.


## R1 transactional journal core — 2026-12-04

`supervisor/command-journal.ts` is an internal core receiving a trusted exclusive
SQLite connection; it does not open a worker-selected path, own a process lease,
write pi transcripts, or change current GUI/CLI behavior. The exact
[storage/ownership contract](command-journal.md) remains a release prerequisite.
A local development commit must not be interpreted as completion of R1.

Receipts are under `.scratch/hardening/r1-journal/`. Every executable check used
the established outer confinement plus hidden home, read-only host/repository and
dependencies, private temporary/runtime/PID directories and a disposable writable
candidate. `GOENV=off` preceded the wrapper's cache lookup. There were no real
providers, live sessions, personal configuration reads or host inventories.

- `runtime.log`: devbox Node v24.21.0 reports SQLite 3.53.3. The separate
  `runtime-packaged.log` reports SQLite 3.53.4 in the official pinned Node of the
  same version. Both observe WAL, synchronous=2, trusted_schema=0 and busy_timeout
  100. These two capability probes injected no crashes. The official executable
  hash checked by subsequent runs is
  `7fde7b8afa198da66257f42ee2001d874c7355631e6d1579a5fb5ef1f246df4c`.
- `red`: all 14 initial tests failed against the empty implementation, source
  hashes unchanged. Crash fixtures did not yet reach their SIGKILL points.
- `green-v1`: types and 22 tests passed, including four reached SIGKILL points,
  post-COMMIT fault simulation, full storage, lock contention, stable dedup after
  100 commands/reopen and generation fencing. Wrapper 2.389 seconds.
- `review-red`: both schema/encoding defects from the code review were reproduced.
  A synthetic `sqliteX` trigger yielded two permits while durable state remained
  accepted. A UTF-16 database acknowledged a command and then refused reopening.
  Exit 1, 0.300 seconds, sources unchanged.
- `precision-red`: two tests failed as intended. A source number 9007199254740993
  was persisted as 9007199254740992 and treated as the same retry. Duplicate-member
  and precision-loss rejection also failed. Exit 1, 0.229 seconds, sources unchanged.
- `green-v2`: types and 26 tests passed after exact schema enumeration, UTF-8
  enforcement, durable-state postconditions and strict numeric/member handling.
  Wrapper 3.596 seconds.
- `green-v3`: types plus 32/32 tests on each runtime passed, including structured
  bounds, escaped-key layouts and altered terminal-state fault injection. Wrapper
  4.240 seconds. `green-v4`: final 36/36 on each runtime and types passed, 3.186
  seconds. Eight SIGKILL fixtures ran across the two final runtime suites; each
  runtime independently checked the four crash positions.
- `mutations`: 5,262 unique anchors, zero stale; 43/43 selected mutations detected
  using the official Node. The one scoped filesystem-reader census test passed.
  Wrapper 12.917 seconds, all 568 source hashes unchanged/restored.

The contract review raised four high design clarifications; the initial code
review raised three high concrete defects, reproduced as above. Reports are
`contract-review.md` and `code-review.md`. The corrective independent review was
requested only after these results, but the service returned a cybersecurity
content filter error before providing a verdict or running tests. That blocked
attempt is preserved in `code-review-final-blocked.md`. No independent final pass,
served model identity or usage is invented. The route requested was Sol/max as
previously authorized by the user. This is distinct from an approval denial for a
local command. No repeated attempts to route around that filter were made.

No new whole standalone gate, main advance, installation, push, live-provider,
filesystem/power-loss, worker-lifecycle or GUI durable-acknowledgement qualification
is claimed by this internal lot. Its final independent review and R1 integration
gates remain open. The earlier completed hardening/preflight commits and their
separate review receipts remain valid within their recorded scopes.

## S1: private transcript binding, not production activation

The internal `carrier/sessiond` lease separates the controller lock from the one
worker data directory. [Its contract](session-transcript-binding.md) requires
stable private controller provisioning and prior worker termination/reaping;
flock acquisition alone is not generation fencing or proof that a worker ended.
Only newly created entries receive explicit private modes; unsafe preexisting
entries are refused. No JSONL is written by this Go component.

Evidence is retained in `.scratch/hardening/session-binding/`:

- The initial stub failed creation/resume, ownership and held-directory tests.
  The first implementation run failed to compile because the shared flock API
  takes int rather than uintptr; the receipt is retained.
- Sol's separate component review found two Medium defects, no High/Critical in
  the stated contract: a restrictive umask left an unusable directory even after
  resetting the mask, and the namespace census omitted an external launcher
  target. Both reproduced independently and in permanent tests before correction.
- The bounded corrective Sol review independently reran the umask regression and
  the original external-override census: both passed in 15.55 seconds, with all
  five reviewed source hashes unchanged and no substantive remaining findings.
  The requested route was gpt-6.2-sol/max; served-model metadata was unavailable.
- Corrected `green-v4`: all carrier Go packages and types passed; its sessiond
  suite has 12 top-level tests, including cross-process exclusion, failed-open
  release, owner death, restrictive umask, directory retention and safe refusal.
  The Node run passed 44 of 45 tests (four E2E and launcher checks), with one
  existing devbox-PATH check skipped because the frozen copy is not the devbox
  checkout. There were no failures; the wrapper took 36.224 seconds.
- The real pi regression starts, resumes in another process, observes both user
  prompts in pi's context, keeps a third session separate, and refuses a corrupt
  transcript without changing its bytes. The namespace boundary probe's negative
  checks were seen positive by a whole-vault-mount mutation.
- All 15 selected mutations were detected, including both review regressions.
  All 5,277 aggregate anchors were unique and 574 frozen source hashes matched
  after restoration. The mutation wrapper took 36.916 seconds.
- The previously built standalone binary with SHA-256
  `fce002b59901722e328d7fb659cdfd4b615b87159a770b1ceb569304e5c9866a`
  passed the same four E2E tests under the pinned-entry decoys (zero starts), with
  fresh private worker extraction. Binary and 574 source hashes remained
  unchanged. The wrapper took 30.638 seconds. This is a targeted runtime check,
  not a new binary build or a new full standalone gate.

The fixture's adapter is test-only. Worker seccomp policy, lifecycle recovery,
resource limits, general inherited-FD sanitization, filesystem/mount attestation,
policy-filtered workspace projection, fork identity mapping and actual
CLI/GUI/classifier/child broker integration remain open. R1's final independent
review remains blocked, untouched by this separate review. Main and installation
have not advanced; nothing was pushed. No real-provider or power-loss result is
claimed, and the earlier whole-gate failures remain recorded above.

## S1: owned native lifecycle and scoped CLI/GUI broker integration

The internal [lifecycle contract](session-lifecycle.md) adds an owned namespace
init, atomic pidfd, independent liveness/deadline and durable reservation to the
private transcript lease. The CLI print and GUI ThreadChild/RPC tests share that
owner through an unshipped adapter and use a synthetic Unix-socket model broker.
The default carrier and GUI server have not enabled a production strict sandbox.

Receipts are in `.scratch/hardening/session-lifecycle/`:

- The initial native stub failed five new lifecycle tests. The model-binding stub
  failed all seven unit tests before host exit/stop coupling was connected.
- The design review rejected Go Pdeathsig across a new PID namespace. A dedicated
  owner-only liveness pipe replaced it. Failed green-v2/v3 attempts exposed the
  inherited proc namespace and missing owned-userns mount capabilities; their
  logs remain available. No outer test confinement was weakened.
- Initial implementation review independently reproduced EMFILE after reservation,
  leaving a false dirty session before any worker existed. The green-v5 GUI and
  census also failed because the adapter searched for bwrap with an empty PATH.
  The fixes preallocate pipe and directory-sync handles and resolve the fixture
  launcher to an absolute path. Existing markers remain untouched. Static close
  atomicity and failed-signal cancellation observations were addressed too.
- Green-v6 passed all carrier packages, types and 25 Node tests, with no failures
  or skips, in 38.892 seconds (582 frozen source hashes unchanged). The final
  native suite contains 30 top-level tests: the 12 transcript tests and 18 owned
  lifecycle tests, including descriptor exhaustion at margins 2/3/4, injected
  pre/post-spawn fsync errors, retryable rollback, owner death with a surviving
  unrelated canary, detached descendants, undeclared inherited descriptors,
  wait timeout, dirty refusal, cancellation during reservation and EOF exit 125
  when pidfd signalling is unavailable.
- The independent bounded corrective review passed eight targeted Go and five
  Node cases in 13.6 seconds with all 13 overlaid source hashes unchanged. It
  found no remaining High/Critical within this scope; the documentation review
  also found no qualification overclaim. The requested route was gpt-6.2-sol/max;
  a separate served-model ID was unavailable. Reports preserve the two original
  High findings separately from the corrected static/minor refinements.
- All 96 affected mutations were detected: 30 new lifecycle/model-binding cases
  and 66 existing mutations around the changed files. All 5,307 aggregate anchors
  occur once. The wrapper took 193.638 seconds; all 584 frozen source hashes
  matched after restoration. Event revocation tests assert before the explicit
  revoke call so that a missing exit/error/close binding cannot pass vacuously.
- Final carrier Go packages and types passed again on the final snapshot. Six
  targeted E2E tests passed with the existing standalone binary SHA-256
  `fce002b59901722e328d7fb659cdfd4b615b87159a770b1ceb569304e5c9866a`
  under pinned-entry decoys, including actual CLI and GUI broker requests and
  transcript resume. Sources and binary remained unchanged; the combined wrapper
  took 39.602 seconds. This checks the existing pi runtime with current host/test
  source and freshly compiled native helpers, not a rebuilt released GUI/owner.

No new full standalone gate, real-provider test, power-loss proof, cgroup/resource
qualification, production syscall policy, full final-descriptor/mount-policy
qualification, interactive TUI, classifier/granted-child broker path or packaged
strict-launch activation is claimed. The earlier real-provider quota limitation
and whole-gate failures remain recorded. R1's service-filtered final review was
neither retried nor treated as passed. Main, installation and remote are unchanged.

## Immutable bootstrap, worker filter and product admission — 2026-12-05

The scope is [product-sandbox.md](product-sandbox.md). The optional required
selection refuses unprovisioned starts; no general product sandbox is enabled.
All receipts below live in `.scratch/hardening/product-sandbox/`.

- The initial image and policy stubs were seen red. Subsequent kernel tests cover
  sealed bytes after source replacement, wrong digest/ABI/dynamic formats, mode
  and write/resize seals, explicit environment/cwd and FD sources 63/128. The
  session owner accepts an image mutually exclusively with a pathname. Its
  declared data FD is separate from the init image and liveness descriptors.
- Sol identified Go remapping of a hidden FD during design. The implementation
  uses an explicit final ExtraFiles slot. Its later static observations moved
  digest/ELF verification after sealing and made TSYNC's test use an OS thread
  that already existed. A separate reviewer oracle confirmed that thread's   pre-
  filter AF_INET success and post-filter EPERM. The bounded replay passed   eight
  image tests, three policy assertions plus helper, the real sealed-init
  namespace test and three Node cases in 10.09 seconds; 11 source hashes matched.
- The first combined real-pi run failed on stdout setup. A synthetic syscall-only
  trace identified FIONBIO and TCGETS2; both were added to the bounded ioctl set.
  The actual CLI print and GUI/RPC adapter now installs that filter before pi.
  Its broad host test mounts and dynamic host bubblewrap remain test scaffolding.
- Packaging now includes the missing GUI value import   `supervisor/owned-model-
  channel.ts` and the compiled native init at   `libexec/session-init`. Sol's
  static review moved the helper out of PATH and   kept the root type check before
  inspecting libexec. The packaging fixture only   asserts transport/manifest
  bytes; it does not qualify arbitrary supplied ELFs.
- Admission was red in the carrier and actual GUI before implementation. Sol
  identified self-launch/desktop reuse and direct GUI argument inspection as
  earlier paths. Required selection now refuses before these operations, before
  defaults, state or listeners. Only absent selection permits the historical
  runtime. Host selection cannot be removed by the GUI's worker environment.
- `packaged-green-v5` passed all carrier Go packages, types, 60 Node tests without
  skips (including six E2E), GUI catalog checks and a fresh standalone build with
  its actual GUI import check, in 88.901 seconds. All 596 frozen hashes matched.
  The resulting carrier SHA-256 is
  `e8be3753f4a7ed24510583b0640539eb7f7c22ef9a2655d4896231df865b2da1`.   The native
  helper is 2,490,530 bytes, mode 0555, one manifest piece SHA-256
  `99e7c5bcaa02ce8262b3831ee2d7c7b2bbd2267ff5371a887cc3eec2b8423c9b`.
- `qualification-v2` passed all desktop Go packages, a real desktop build and
  metadata check, 14 carrier and six desktop EN/FR refusal cases (status 78,
  fixed code, no state writes), two GUI admission tests and six E2E with the new
  standalone under pinned-entry decoys. The decoy log is empty. The assembled
  helper separately matched its manifest, ran through InitImage after its copied
  source changed, retained declared FD3, closed FD4/5 and exited 17. This is not
  an exhaustive final-descriptor qualification. The run took 82.106 seconds;   all
  596 source hashes and the standalone binary remained unchanged.
- The mutation campaign covers 347 affected mutations, all detected by their
  named tests. The first 190 detections were retained from `mutations-v2`, which
  reached its 2,400-second wrapper limit. Its interrupted source was archived,
  restored by hash, and all 596 frozen sources verified. No timeout is counted as
  a successful campaign. `remaining-v1` added 3 named detections but was
  interrupted after a   second existing test leaked a listener on its failed
  rejection assertion. That   test now registers unexpected servers for cleanup
  after assertions.   `remaining-v2` detected the remaining 154 in a completed run
  (557.568 seconds), with all 596 sources unchanged and all 5,338   mutation
  anchors unique. The earlier source E2E and its final-standalone E2E each passed
  six   cases; the corrected GUI lifecycle file and types also passed. The new
  real-pi oracle observes EPERM for IPv4 listen; omitting the adapter's   seccomp
  installation is detected by that assertion.
- An existing GUI fixture could keep a synthetic child alive after a mutation
  correctly failed its stop assertion. Test-owned stop markers now clean up only
  after every assertion, including assertions following GUI closure. Sol checked
  that ordering statically. `orphan-oracle-v2` passed all 61 GUI session cases,
  types and the offending L4 mutant in 15.84 seconds, with all frozen   sources
  unchanged. The earlier twenty-minute mutant timeout remains recorded.
- `desktop-mutation-v1` (26.105 seconds) extracted the actual final   standalone
  into a fresh private home, verified its store and helper manifest,   then sealed
  and ran that extracted helper after replacing its source bytes.   The declared
  FD3 survived, FD4/5 were absent, and the worker exited 17. A separate   mutation
  removed the real desktop entry's admission: the native refusal oracle   failed,
  then passed after source restoration and rebuild. This adds one native   entry
  mutation outside the 347-mutation registry selection; all 596 frozen   source
  hashes were restored.

- `policy-oracle-v1` (15.62 seconds) preserves the precise paired result:
  without the adapter filter the same worker's IPv4 listen returned `allowed`,
  failing the exact EPERM assertion; after source restoration the test passed.
  All 596 frozen hashes matched. This demonstrates that the real-pi test   depends
  on filter installation; the separate raw-syscall Go oracle qualifies   the
  socket restriction itself. Sol's review of these late test oracles and   both
  fixture-cleanup fixes was static, with no structural false green found.

Failures are preserved, not reclassified as passing runs: combined-green-v4 ended
on the parent's nonexistent `task types` command; packaged-green-v1's new fixture
omitted its transform table; packaged-green-v2 caught an optional test-field type
error. Mutations-v1 stopped before injection because dynamically selected GUI
translation keys were not recognized by the catalog census. Explicit literal
translation calls fixed that integration defect. The final GUI test also checks
empty and unknown selections without reflecting their values into diagnostics.

Sol's supplementary admission/payload review and documentation review were static;
its earlier component replay was executed independently. No High/Critical remained
in those bounded scopes. The requested route was gpt-6.2-sol/max; the served model
identifier was unavailable. No new R1 review was attempted.

The full release gate, real-provider test, resource quotas, immutable runtime
closure, authorized workspace projection, real broker, host/guest session mapping,
interactive terminal, classifier and granted-child integration remain open. No
main advancement, local installation, release or push is part of this increment.


## Selected projection and native resource ownership — 2026-12-05

The checkpoint described by `docs/runtime-closure.md` adds explicit-file projection,
delegated cgroup budgets and ownership through the native session lifecycle. Strict
product admission remains a refusal. No complete immutable runtime, production
CLI/GUI/broker path or R1 recovery admission is claimed.

Receipts and frozen source hashes are under `.scratch/hardening/runtime-closure/`:

- `session-resource-red`: both new admission tests failed before lifecycle wiring;
  `session-resource-green-v1` passed the resource, sandbox and sessiond suites in
  9.193 seconds, with all 601 frozen hashes unchanged.
- `astra-projection-red`: the named zero-size regular proc fixture supplied content
  but was accepted as an empty copy. The expected failure took 4.480 seconds. The
  EOF witness correction never writes an extra byte into the destination.
- `astra-corrections-green-v1` failed on two fixture assumptions: v1 membership may
  accompany v2, and cgroup v2 rename is forbidden. `...green-v2` passed in 9.635
  seconds after exact v2-line comparison and an empty child blocking rmdir instead.
- `astra-baseline-v3`: all three Go packages passed; the subsequent types step ended
  nonzero without a diagnostic under a 1 GiB enclosing unit. Its cause is not proven
  by that receipt. `astra-mutations-v1`, with a 3 GiB enclosing limit, passed task
  typecheck and all 5370 unique-anchor checks. Its 53 affected mutants detected 51:
  the hardlink mutant failed compilation, and the alignment mutant was masked by
  kernel rounding/readback rejection. Neither was counted as detected.
- `astra-final-v2`: all three component suites plus 16 targeted mutant replays
  passed in 26.437 seconds, with 603 frozen hashes unchanged. The hardlink mutation
  now compiles; inotify observes invalid-budget admission before any leaf creation,
  with a successful-creation positive control in its own delegated subtree. Union
  with the earlier named detections is 53/53; `astra-mutation-union.json` records
  every name and both log hashes. Types did not change after their successful run.

Live cgroup controls ran in unique user test units, with only each unit's own PID
moved into its owner child and only its subtree writable inside the nested bwrap.
The units are disposable; no machine-wide process inventory or signaling occurred.
Intentional leaf OOM tests increment hierarchical memory counters, so those counters
alone do not establish an enclosing-unit OOM. Kernel probes test memory, pids and
CPU separately, not full product workload support.

Astra reviewed the projection/resource corrections, then native ownership, then
one bounded corrective diff. No High/Critical was reported in those static scopes.
The EOF defect was reproduced before correction. The late test-supervisor PGID
concern was addressed with an atomic pidfd and a private PID namespace. Reports
are retained as `sepia-astra-*-review.md`. The requested route was
`gpt-6.2-astra/high`; the served-model identifier is unavailable. Earlier Sol notes
and red/green receipts remain separate. A final bounded test-only Astra read
reported no High/Critical/Medium; one Low remains: the invalid-budget fixture
ignores errors in two deferred directory/leaf cleanup operations. Its external
disposable-unit cleanup was not independently reviewed. R1's service-filtered review was not
rephrased or sent to another model.

No new standalone build, full release gate, real-provider test, installation, main
advance or push was performed for this checkpoint. The static bubblewrap build
experiment remains an unintegrated artifact, not a packaged runtime closure.


## Local integration checkpoint — 2026-12-05

The operator authorized local integration with ZAI GLM 5.4 review and a
retrospective pending its allowance return this evening. Qualified code head:
`a77577ab5b6634dae322efee30e18985fcc8b2ae`; the evidence commit adds documentation
only. The untracked capsule draft is excluded from this integration.

Pre-merge controls used frozen copies, an empty environment, hidden home, private
PID/run/tmp surfaces and no external network. One heavy control ran at a time.
Build/type checks, all carrier Go tests with an owned cgroup delegation, desktop Go
tests, standalone and desktop builds passed. Unit tests: 2982 total, 2981 passed,
no failures, one expected skip. The full standalone E2E run behind pinned-entry
decoys finished with 332 passed, nine expected skips and one readiness timeout;
that exact test passed unchanged in an isolated retry (25.611 s). All 26 desktop
smoke scenarios then passed (411.667 s), including the real WebKit surfaces.

The first E2E attempt was interrupted by the enclosing test unit's 4 GiB limit:
its local counters recorded 20 OOM events. That failure remains preserved. The
retry retained the same confinement and exact built binaries, ran E2E files
sequentially and placed its private temporary filesystem on owned disk storage
instead of tmpfs. The completed E2E retry recorded no OOM or OOM kill; its single
readiness timeout is not described as an uninterrupted green suite. The final
isolated/desktop unit recorded no OOM and peaked at 1594486784 bytes. An earlier
wrapper start failed before tests because its PATH omitted devbox; the corrected
explicit PATH started the same frozen copy successfully.

Receipts and SHA-256 identities are indexed in
`.scratch/hardening/runtime-closure/premerge-evidence-index.json`, with the stage
logs under `merge-validation-v1`, `merge-surfaces-v2` and `merge-isolated-v3`.
Every frozen source hash remained unchanged. Target-main history, executable
script changes and the local post-commit/post-merge hooks were checked before
integration; no workflow changed in this range. Personal untracked files remain
untouched. No push or installation is part of this checkpoint.

This is the pre-merge perimeter, not a new uninterrupted full release gate.
The real provider test and deferred independent review are not credited here.
R1 is not marked reviewed; its journal remains inactive. Strict sandbox mode
still refuses product startup. The complete runtime capsule, read-only mount,
product quota provisioning and real CLI/GUI/broker wiring remain outstanding.


## Sealed capsule component — 2026-12-05

The new `carrier/capsule` package is a standalone internal component; no native
init or product entry point imports it. It authenticates a sealed archive and
expands a bounded physical USTAR grammar into private output. The required
bootstrap is structurally checked with a bounded ELF program-header reader.
It does not publish an immutable mount or prove the complete runtime closure.

Two static Astra reviews of drafts found no High/Critical, but identified FD
blocking, physical tar termination/metadata/padding issues, insufficient ELF
qualification and unneeded section decompression, plus test-oracle shortcomings.
The requested route was gpt-6.2-astra/high; served-model metadata was unavailable.
Reports: `runtime-closure/sepia-capsule-draft-review.md` and
`runtime-closure/sepia-capsule-corrected-review.md`. The final fixes after the second
report were checked by the author; there was no third independent review. GLM
review remains deferred and must include this component.

The stub was seen red on successful admission/expansion. The original draft was
then seen red on the inherited FIFO (helper killed at its own three-second
deadline), missing terminators, hidden PAX headers, padding, unloadable/misaligned
segments and section-metadata handling. The corrected copy passed. Helpers use
explicit minimal environments; only synthetic files in the confined test tree
were read. No full parent environment was passed to the FIFO helper in any run.
Section metadata is now never read, rather than decompressed in a memory probe.

Final tests and type checking passed. All 5399 aggregate mutation anchors occur
exactly once. The first campaign killed 26 of 29 capsule mutations; three mutants
failed to compile because removing a check left an unused Go variable, so those
results were not credited. Corrected mutants remained executable and all three
were killed on retry. The union is 29/29 with identical product/test source bytes,
recorded by name and log digest in `runtime-closure/capsule-mutation-union.json`.
Every frozen source hash remained unchanged. No coverage or parallel heavy run
was used. One unit wrapper failed before tests because its working directory was
unset; the corrected absolute working directory ran the same snapshot.

Stage receipts: `capsule-{stub,draft-red,green}-v1-receipt.json`,
`capsule-final-v1-receipt.json` and `capsule-final-v2-receipt.json` below
`.scratch/hardening/runtime-closure/`. ELF fixtures have fixed bytes and are not
executed. Kernel-seal fixtures check the effective bits independently. This lot
has no complete capsule build, native read-only-mount test, provider test, product
activation, new standalone/desktop rebuild or full release-gate claim.


## Immutable runtime mount and session exercise — 2026-12-05

The offline static launcher recipe reproduced the same 1,103,704-byte binary in
separate build directories: SHA-256
`7e44768495fcf2f085784af8f6079f6e78c1eb6ff09dae198e044070eddf94e0`.
The runtime packer closed the pinned Node/pi payload and selected ELF tools without
running inspected inputs, then native init mounted the sealed archive read-only.
Create/chmod/unlink were refused before bubblewrap; worker execution additionally
observed no inherited directory FDs, no host canary, IP denial and scoped socket use.
Bash, Git hash-object, rg, fd and env ran from the capsule.

Final confined control `runtime-sessions-v2` passed in 44.438 s: affected Go packages,
real CLI/resume and GUI ThreadChild RPC tests (2/2), in-capsule launcher census and
types. It also repeated the static build and the last corrected mutation. Archive
and native resource tests ran with explicit runtime and disposable cgroup inputs;
the corresponding tests skip without those inputs and skipped runs count for no
qualification. No production provider credentials or external network were used.

The mutation union has 80/80 named kills: 27 new build/mount guards and 53 existing
affected capsule/lifecycle guards. All 5426 registry anchors were unique. Preserve
`runtime-mounted-mut-v1`, `runtime-mounted-mut-v2` and `runtime-sessions-v2`: the first
pass had an ambiguous output-file anchor and a surviving dynamic-ELF oracle; the
second exposed an overwrite oracle masked by the later manifest failure. Distinct
LOAD+DYNAMIC headers and an existing-output byte sentinel now kill those defects.
`mounted-runtime-evidence.json` records per-name results and the 15 final code/test
file hashes, equal to the qualified confined snapshots. A final targeted
`runtime-pack-platform-v1` pass validates explicit Linux amd64 build tags on the
packer; its source bodies are otherwise byte-identical to runtime-sessions-v2.

Earlier failed runs remain evidence: real closure rejected an empty whole RUNPATH
and foreign npm prebuild before those cases were handled; a runtime socket fixture
failed to close its host peer and timed out despite correct boundary facts; one
wrapper used an unavailable bare tsc. Final controls corrected the cases, used the
same verified capsule boundaries and passed. No failure was erased or credited.

This increment is on the integration branch, not an installed product release.
The session bridge is a test adapter, uses synthetic model events and disposable
RW data/project directories, and does not establish persistent write quotas. Full
product policy/configuration, CLI/GUI identity mapping, real provider settlement,
interactive terminal and R1 journal integration are still open. No new browser or
full release gate, installation, push or independent review is credited here.
GLM 5.4 review and the retrospective remain deferred by explicit operator decision.

## Persistent transcript service — 2026-12-05

The native supervisor now owns bounded durable transcript writes. The worker's
/session mount is read-only; the existing pinned pi writer uses a fixed native
Unix transport. Content bytes, per-file bytes and file count survive reopening.
These are content budgets, not filesystem block quotas or global provisioning.
Partial writes and uncertain sync keep the lease dirty after native reap.

Evidence lives in `.scratch/hardening/runtime-closure/transcript-*`. The final
standalone build, Go storage/session lifecycle tests and two real capsule tests
(CLI/resume and GUI RPC) passed in final-v1. Its broader JS run had 215 passes,
one expected skip and one source-census failure. The missing census entry was
corrected; final-v2 passed that file (40 passes, one expected skip), types and all
44 new mutations. Regression-v3 passed 124 mutations; two overlap the new set.
The union in transcript-evidence.json contains 166 distinct killed mutants. All
5470 aggregate mutation anchors occur exactly once. Qualified copies were hash
checked before and after each control.

Preserved failures: the invalid-frame test initially rejected a legitimate
ECONNRESET; invalid-limit fixtures lacked a positive private-directory witness;
a per-file quota assertion was masked by a full aggregate budget. Surviving
mutants exposed those inadequate oracles. A nested real-runtime test failed
because its Unix socket path exceeded the native bound; the fixture now uses
a short private path and checks its byte length. An inotify negative control
proves special entries are refused before open. These are not credited as
passing runs.

No product dispatcher, physical/global disk quota, real provider call, browser
run, full release gate, installation, merge or push is claimed for this lot.
GLM 5.4 review and retrospective remain deferred by operator decision.

## Host/guest session mapping — 2026-12-05

See `session-mapping.md`. mapping-v2 passed three real capsule scenarios,
including GUI fork and resume, and types. Its mutations found the foreign-prefix
fixture was insufficient (12/13); a same-length foreign prefix now sees the
missing check. mapping-v3 passed 234 unit tests (one expected skip), types and
131 mutants before a legacy live-hold mutant leaked its fixture listener. The
owned control was cancelled at 9m52s, its one planted mutation saved then restored
and all frozen source hashes verified. This is not a successful full run.

mapping-v5 passed ten mapping/hold tests, types and the remaining 15 mutants in
68.695s after cleanup was fixed. mapping-v4's intermediate type error in the next
uncommitted worker-config increment is preserved. The nominative union contains
146 distinct killed mutants, with 5483 unique anchors. Logs, source hashes and
interruption evidence remain under `.scratch/hardening/runtime-closure/`.
No browser or full release gate was run; product admission remains closed.

## Provider SDK bridge and public configuration — 2026-12-05

See `provider-broker.md`. The trusted subprocess, public model catalog, worker
proxy and explicit payload transport now pass real pinned-SDK tests against a
local synthetic HTTP endpoint. No account credential was read and no paid provider
call was attempted. Live provider/auth qualification remains deferred under the
operator's quota decision, separately from the GLM 5.4 review and retrospective.

Final source copy: runtime-closure/provider-release-v1. In 80.853s it passed 29
provider/client/config/catalog-language tests, types, the actual standalone build,
four real immutable-capsule scenarios (CLI/resume, GUI cancellation, GUI fork/resume
and CLI+GUI through the real SDK), then 193 packaging/source-census tests with one
expected devbox skip. All 5529 aggregate mutation anchors occur exactly once.

Mutation evidence: provider-final-v1 passed 119/119 in 174.535s. Author inspection
then added an owner-liveness descriptor and independent provider watchdog;
provider-owner-v4 passed seven provider tests, types and all 22 affected mutations
in 24.250s. The final union contains **121 distinct killed mutants**, including
46 new broker mutations. Source hashes are unchanged after every successful run
and compared again before commit. No full release gate or browser run is claimed.

Preserved intermediate failures: provider-v1's test variable shadowed process;
provider-v2 needed module declarations (its initial launcher had a PATH typo and
ran no tests). provider-runtime-v1 passed the first full build and four scenarios
in 76.700s. provider-mutations-v1 killed 109/112: an invalid total-budget witness
was masked by the frame relation, a frame witness was masked by the stream budget,
and a mutation replacement was invalid syntax. The corrected independent witnesses
and runnable mutation pass. provider-owner-v2 needed nullable stdio annotations;
v3 killed 20/21 because two deadlines masked each other. A paused-owner witness and
separate timing bounds now prove both deadlines. All failed controls remain saved.

The strict product selector remains closed. Aggregate/durable catalog provisioning,
bounded workspace persistence, native product dispatch/provider OS budgets,
auth refresh, dynamic profiles/grants/classifiers, interactive platforms and the
release gate remain required. These results do not activate R1 or demonstrate
cancellation of remote billed work.


## Global provisioning and private workspace publication — 2026-12-05

The shared `carrier/product` controller now owns the provisioned transcript store,
workspace transfer and native lifecycle in the real CLI/GUI capsule scenarios.
`sessiond.OpenVault` charges permanent global content/entry reservations under a
short flock. The sealed init prepares a tmpfs with byte/inode ceilings; publication
happens after verified native cleanup and transcript drain. Resume keeps private
edits, executable bits and deletions. The original host project is unchanged.

Final confined control `provision-final-v1` exited 0 in **92.960 seconds**; all 651
snapshot files remained unchanged. It ran the affected Go packages with both
native runtime witnesses enabled, rebuilt the actual standalone and complete
runtime, passed all **six real CLI/GUI scenarios**, and passed **193 source/packaging
tests with one expected development-environment skip**. Types passed in
`provision-v8`. Both controls used the prepared private cgroup, empty environment,
network confinement and disk-backed private tmp; one heavy control at a time.

**109 distinct affected mutations, including 59 new ones, were killed.** The full
`provision-v8` run killed 107; two corrected catalog witnesses killed the remaining
two in `provision-final-v1`. All **5588** aggregate anchors occur exactly once.
The named union and receipts are in
`.scratch/hardening/runtime-closure/provision-evidence.json`. The witnesses prove
kernel ENOSPC for workspace bytes and inodes, durable resume, no writes into the
original project, and preservation of dirty ownership after refused capture.

Failures remain in the logs: `provision-v1` found an unsafe-package name collision;
`v2` showed that mounting over /tmp hid host descriptor paths during bubblewrap
resolution, fixed with the runtime's dedicated /project mountpoint. `v3` passed the
four original scenarios; `v4` rebuilt and passed the expanded six. `v5` stopped on
mutation anchors moved out of the fixture into the controller. `v6` stopped before
mutation because a native runtime witness lacked its explicit archive variable;
no skipped witness was credited. `v7` killed 95/108: some quota checks masked other
checks, several substitutions left Go variables/imports unused, and a redundant
positive-byte predicate was implied by the positive per-file bound. The redundant
predicate was removed, witnesses and substitutions corrected. `v8` exposed two
remaining catalog witnesses that only checked final failure; they now also check
that a replaced root cannot acquire a reservation and that an unknown root entry
is refused independently of the directory-count bound. All were seen red and then
green; invalid substitutions and skipped controls count as no evidence.

The persistent budgets are logical content/entry ceilings, not physical block
reservations. Snapshot-on-cleanup is not continuous workspace journaling, original
project apply, reboot/power-loss testing or automatic reconciliation. The product
controller is currently called by the qualified test adapter, not public startup.
Strict admission remains closed pending authenticated packaging, actual CLI/GUI
catalog dispatch, permission/profile/grant projection, provider OS budgets/auth
refresh and platform/release qualification. No browser, paid account, full release
gate, main merge, installation or push is credited. GLM 5.4 review and retrospective
remain deferred to allowance return by Jo's decision; R1 stays inactive.


## Prepared CLI/GUI startup and catalog — 2026-12-05

The packaged native `session-controller` now serves `SessionController.prepare`,
`startControllerCLI` and `startGui({controller})`. Preparation snapshots host
authority, provisions the catalog and validates its exact response. Private FD 3
carries bounded control JSON; FD 4 independently carries owner lifetime. CLI
prompts follow the fixed session tuple as positional data. The GUI loads prepared
projects at startup, lists a CLI transcript before creating a GUI thread, and
reopens it after restarting the server. No historical launcher is selected for
an unprepared project. Native cancellation is reported after cleanup rather than
as successful completion; execution and packet deadlines have independent witnesses.

Final confined control **startup-final-v2** exited 0 in **127.018 seconds**, with
all **660 snapshot files unchanged**. Types and Go product/sessiond/sandbox/
transcriptstore tests passed, including available native runtime witnesses.
**343 unit/source/packaging tests passed, with one expected development-environment
skip.** The actual standalone and complete runtime were rebuilt, then all **nine
native CLI/GUI scenarios passed without skips**. They include shared catalog startup,
server restart/reopen, real fork/resume, provider SDK over synthetic local HTTP,
workspace quota and unsafe-publication cases, owner loss and execution deadline.
The deadline witness requires timely shutdown before the broker's own timeout.

**485 distinct affected mutations were killed, including 61 new mutations.** The
six existing-code batches killed 75/75/75/75/75/49; their durations were
287.637/586.946/284.731/218.455/249.608/66.555 seconds. `startup-mut-new-v5` killed
61/61 in 172.040 seconds. All **5649 aggregate mutation anchors** occur exactly
once. Every snapshot was restored. The 23 committed code/test files were compared
to the final qualified snapshot. Named mutations, source hashes and control receipts
are preserved in `.scratch/hardening/runtime-closure/startup-evidence.json`.

Earlier failures are retained, not counted as passed checks. Startup v1–v5 exposed
missing GUI error-code declarations, wrong receipt field casing in the JS fixture,
a signed numeric budget, and legacy session holds rejecting mapped external paths.
The expanded unit checks exposed outdated payload fixtures and a route-prefix guard
outside the exact-route census; both were corrected. Build v3 passed six original
E2E cases but exposed an incorrect GUI polling field and cancellation reported as
success. `startup-mut-new-v2` then passed eight E2E cases and killed 48/55 mutants:
some refusal witnesses were masked by other guards, one substitution left a Go
import unused, and the private-project witness omitted filesystem side effects.
These witnesses were isolated and strengthened. New-v4 killed 57/58: the extra
host deadline duplicated the native init deadline. The duplicate was removed and
the test now mutates the actual forwarded execution limit and measures shutdown.
The UTF-8 reply witness detects a multibyte path split across transport chunks.
Transport-v1 stopped on test-only stdio nullability before running its mutants;
new-v5 qualified the corrected argv, pipe-kind and packet-deadline witnesses.
Prepared new-v1/new-v3 and final-v1 copies were never executed.

A chat interruption lost the coordinator's tool handle during existing batch 5.
Only the two owned units 5/6 were inspected: 5 finished with its success receipt,
6 had not started. Batch 6 was then launched once, after both units were inactive.
No process inventory, concurrent heavy control or cancellation of another task
was used. Every control kept empty-environment, network, filesystem, PID and cgroup
confinement; no personal credential store or account was read or exercised.

This qualifies prepared host API integration, **not automatic stock-carrier
activation**. Strict sandbox admission remains closed. Logical persistent quotas,
shutdown checkpointing, provider OS budgets, public authenticated bootstrap and
dynamic profile/auth/grant integration retain the limits described in
`product-provisioning.md`. No browser/desktop smoke, full release gate, paid-provider
test, installation, main merge or push is credited. GLM 5.4 cumulative review and
the retrospective remain deferred by Jo; R1 stays inactive.


## Automatic public strict bootstrap (2026-12-05)

The opt-in `standalone:strict` carrier now owns public dispatch before historical
startup. Its embedded helper/runtime/receipt are authenticated and sealed, then a
private user/mount/PID bootstrap expands a bounded tmpfs, refreshes procfs, makes
the runtime read-only and starts the fixed host entry. Explicit private deployment
settings select projects, an existing cgroup delegation and a stored Sepia API key.
The real CLI JSON/resume and GUI catalog use the persistent controller and SDK
broker. This is automatic controller construction for configured strict deployments,
not a default-mode switch, automatic system service or user installation. See
[public-sandbox.md](public-sandbox.md) for the exact activation and limits.

Qualification artifacts live under `.scratch/hardening/runtime-closure`:

- `public-qualified-v3`: **exit 0, 79.755 s, 672 source files unchanged**. Go
  bootstrap/carrier/capsule/runtime-pack tests, TypeScript, **40 unit/source tests**,
  complete offline strict build and actual public E2E all pass. The E2E (17.010 s,
  no skip) checks CLI completion/resume with exact prompts at the synthetic SDK
  endpoint, durable session prefixes, selected workspace import, GUI catalog/RPC,
  rejection of a second worker without revoking the first, cleanup and absence of
  the synthetic credential in public output. Ambient `NODE_OPTIONS` and `PATH`
  are deliberately unusable.
- Native witnesses check authenticated inode identities for all five loader roots,
  read-only runtime/archive, usable Node `execPath` and child execution, private
  procfs, fixed environment, closed helper descriptor and owner cancellation.
  Incomplete capsules (missing dependency roots or the whole loader closure)
  refuse; conflicting authenticated libraries refuse. The fixture's inode bound
  now uses its actual archive entry count.
- **129/129 distinct affected mutants killed, including 37 new ones; 5686
  unique anchors.** Mutation accounting and the final probe receipt are indexed
  in `public-evidence.json`. `public-final-probes-v1` passed in **13.631 s**,
  checking the final native witnesses (cache/preload opens fail with EROFS), types,
  public unit tests and anchor census; its 672 source files stayed unchanged. The fixture for absent library roots was corrected after
  mutant 32 survived: it had retained empty root directories, allowing broad
  mounts to mask the weakened narrow-root branch. With those roots actually absent,
  the production skip-missing-root mutant fails the named negative test.

Failures remain part of the evidence. Initial null configuration acceptance was
fixed. Anonymous memfd rebinding across user namespaces was refused, so the sealed
archive is copied inside the private bounded tmpfs before its read-only remount.
The controller could not exec `/proc/self/fd/...` with inherited procfs; a procfs
for the new PID namespace fixes that. Directly invoking ld-linux made Node report
the loader as `process.execPath`; direct Node execution against the authenticated
library mounts fixes provider children. A test-copy-only synthetic controller
diagnostic was never credited as qualification.

`public-qualified-v1` built and passed units, but its first CLI received no selected
model/API key under very high shared host load. `public-qualified-replay-v1` passed
with the byte-identical binary (16.733 s); the failure is retained, not counted as
a pass or hidden by a speculative model change. Load/reliability qualification
remains a prerequisite for a default rollout. `public-qualified-v2` caught a real
inode-budget regression introduced by the broader library union: tmpfs hard links
consume its inode allowance too. Reserving `3*Entries+32` covers archive entries
plus the two possible union placements per member; the exact-count native witness
and a production mutation exercise this bound. The final v3 run is green.

### GLM review and local retrospective

Claude Code 2.1.282 routed to the configured Z.ai endpoint and actually served
**glm-5.4**, confirmed in returned model metadata. The reviewer had no tools, no
personal filesystem mounts, no hooks/MCP, a disposable HOME and no session
persistence. Only selected Sepia source/test text was supplied. These are static
independent reviews; all execution evidence was obtained separately by the author.
No primary remote gate or cumulative review of the entire hardening series is
claimed. R1's previously filtered command-journal review was not retried/rerouted.

- `glm-public-final` (124.798 s): zero high, two medium reports. Missing archive
  roots leaving host libraries reachable was reproduced by an incomplete capsule
  printing `HOST_LIBRARY_FALLBACK`, then fixed by an authenticated union mounted
  over every supported root. The conditional CLI flag-adjacency claim was refuted
  by the parser contract and exact-prompt real public CLI/resume test.
- `glm-public-bounded` (34.816 s): zero high. The symlink claim was refuted by
  `runtime-pack` resolving input symlinks and the capsule refusing link members.
  The compiled-in default-path concern was confirmed: the actual loader also lists
  `/lib` and `/usr/lib`. Both are now covered; packaging executes bounded diagnostics
  of the digest-matching trusted loader with an empty environment and refuses any
  unsupported default path. A wholly empty library closure was added to the test.
- `glm-public-closure` (62.631 s): the single extra bounded reread after those
  production fixes, **no high or critical regression**, no further product fix.
  Its informational cache/preload read-only probe and mount-target prerequisite
  were incorporated into tests/documentation. Review scope excludes worker-policy,
  provider OS-budget and OAuth/profile lifecycles.

Earlier review attempts (startup-r1/public-r1/public-r2) timed out or exhausted the
output budget in thinking mode; none is credited as a review. Disabling that
non-converging mode yielded actual reports. Requested effort was low on the served
GLM route; this does not stand in for the repository's full high-effort release gate.
Three local review dispositions are journaled separately; model usage is kept in
the transport artifacts, not invented as subagent-token telemetry.

The practical lessons are now executable: an authenticated archive alone does not
close host loader lookup; enumerate the actual loader defaults and mask each root.
Exercise namespace/proc and interpreter identity through the real public binary,
not only helper doubles. Use the actual archive budget in a fixture, and remove
missing directories rather than retaining empty ones. Preserve failed controls and
review transport failures so a later rollout cannot mistake a component pass for
cumulative/default-production qualification. The broader hardening retrospective
and cumulative GLM audit remain open alongside the release-wide gates.


## Automatic user-scope delegation and cumulative audit (2026-12-05)

Private version-1 deployment settings now accept `cgroup: "auto"`. The native
carrier authenticates the fixed user bus, verifies the manager's UID and its own
connection PID, creates a fresh transient systemd scope, checks its own unified
membership and the actual kernel limits, then enables controllers inside that
scope only. The scope admits its owner alone initially; its leaf has no authority
over ancestors or unrelated processes. Aggregate limits: 4 GiB memory, no swap,
1024 tasks, two CPUs of CFS bandwidth and a one-hour lifetime. Failure refuses
strict startup. Explicit delegation remains supported; no service/root change or
installation was performed.

The native final-source probe `delegation-real-final-v1` succeeded against the real
user manager, read back its limits and verified that its scope was collected after
exit. Earlier `delegation-qualified-v3` chained native automatic acquisition into
the existing confined harness, then passed Go, types, strict build and public
CLI/resume/GUI; its overall exit was 1 because four mutation definitions failed
compilation (24/28 valid kills). Those four were repaired and killed separately.
At that checkpoint this chain was not a single public-carrier `cgroup:auto` E2E:
the outer confinement exposed the specific new scope only after acquisition.
The dedicated public-auto qualification recorded below closes that evidence gap.

Final qualification, under `.scratch/hardening/runtime-closure`:

- `cumulative-final-v1`: 302.742 s, 676 sources restored/unchanged. Go delegation,
  bootstrap, carrier, resource, workerpolicy, sandbox, sessiond, transcriptstore
  and product packages pass; TypeScript passes; **105/105 targeted Node tests**,
  full offline `standalone:strict` build and **one real public CLI/resume/GUI E2E
  with no skip** pass (29.197 s). The final exit is 1 only because one mutant did
  not compile; 58 of 59 mutations were valid kills.
- `cumulative-final-probes-v1`: exit 0, 24.008 s, 676 sources unchanged. The repaired
  canonical-path mutant is killed by its regression test; **59/59 distinct
  affected mutants, including 33 new guards**, are now covered. All **5719**
  aggregate anchors occur exactly once. No production byte changed between these
  two controls. The final code/tests match the qualified copies.
- Native contract probes verify that legacy clone high bits leave the child's
  own cgroup membership unchanged, syscall 332 is statx and 334 reaches rseq
  (EINVAL for the deliberately invalid request). The pinned transcript client
  connected to a deliberately silent private socket exits on SIGTERM in 0.001 s.
  Source-mode preservation/private editing and actual prestart pipe capacity have
  dedicated passing Go tests.
- `public-load-v1`: six identical-binary public E2Es, exit 0 in 289.512 s, 18 local
  synthetic provider calls, two-CPU quota. Four rounds wholly under two added CPU
  burners, one partly, one after those bounded burners ended. The earlier
  NoModel/NoAPI incident did not recur; its cause is still unknown.

`delegation-cumulative-evidence.json` indexes the source hashes, scopes, logs,
mutation accounting and review inventories. All tests remained under env-i,
read-only host/hidden home, private PID/network (synthetic loopback only), and
finite cgroup budgets; one heavy control at a time. No personal provider call,
full gate, desktop/browser qualification, main advancement or installation is
claimed. The build remains opt-in.

The [cumulative review and retrospective](hardening-cumulative-review.md) records
six GLM-5.4 source reviews and one bounded closure, their transport failures and
accepted/refuted findings. No high/critical finding was substantiated; this does
not substitute for runtime proof or a release gate. The accepted product fixes
refuse roots hidden by bootstrap overmounts, align token admission with the broker
and type-check null models. R1 remains inactive and its filtered review untouched.

## Public auto admission and actionable diagnostics — 2026-12-05

The public strict carrier now preserves trusted capacity, busy and recovery diagnoses
through CLI startup and GUI admission. Native fd5 is distinct from control, lifetime
and worker output; its reader requires EOF, at most 64 bytes, the exact closed frame
and native exit 78. Authenticated host exits 79/80/81 cross both native launchers;
unknown failures remain generic. GUI admission uses 507/409/409 and EN/FR catalog
keys. Interrupted transcript staging is identified before quota enumeration, remains
untouched, and recovery outranks quota when cleanup is uncertain. This is diagnostic
classification, not automatic repair, deletion or reservation reclamation.

The dedicated auto fixture pins the built carrier by SHA-256, checks only synthetic
private deployment data, supplies a fixed minimal environment, and queries systemd
only for children it created. By Jo's explicit authorization, that carrier starts
before the outer PID/mount confinement so it can authenticate to the real user bus;
its own immutable bootstrap provides product confinement. The test runner retains
read-only host/hidden HOME/private PID confinement. The fixture and carrier remain
inside a private network namespace with synthetic loopback HTTP and finite quotas.
`setpriv --pdeathsig KILL`, bounded transport/deadlines and explicit cleanup tie the
carrier to its fixture owner. Optimized Python is refused before assertions can be
stripped. No arbitrary executable, user credentials or process inventory is used.

Completed controls under `.scratch/hardening/runtime-closure`:

| Control | Observed result |
| --- | --- |
| `public-auto-v2` | Baseline signed binary: real public auto path, four own scopes, limits/collection verified, 16.940 s. Superseded for this increment by the runs below. |
| `diagnostics-build-v1` | Full offline strict build and extended explicit-cgroup public E2E pass. Overall exit 1 only for one redundant mutant; 64/65 kills, 271.890 s. |
| `diagnostics-mut-1-v2`, `-2`, `-3` | 65/65, 65/65 and 2/2 affected mutants; 210.508, 186.187 and 2.129 s. |
| `diagnostics-final-probes-v2` | Go bootstrap/product/transcriptstore tests, native-helper compilation, types, **58/58 Node tests with no skip**, all **5740 anchors unique**, two noisy-diagnostic mutants killed; optimized fixture baseline import succeeds and final import refuses. 22.752 s. |
| `diagnostics-exit-mut-v1` | Three additional native-launcher mutations killed by rebuilt real public E2Es, 147.777 s. Stored TAP shows the intended defects: BUSY becomes 78, or a spurious bootstrap-refusal line appears. |
| `public-auto-diagnostics-v1`, `-v2` | Same newly built strict binary, real `cgroup:auto`, 60.030 and 36.593 s. Final fixture/assertions pass with no skip. Each run observes seven fresh scopes, reads all four kernel budgets and verifies collection. |

Across controls, **200 distinct affected mutants** are valid kills, including **21
new mutations**. The first redundant mutant is not credited; the replacement makes
an over-limit diagnostic eligible again and is killed after a deterministic chunk
handshake. An earlier mutation batch omitted the session capsule and stopped on
skipped prerequisites; it is not credited. Early type/census and duplicate-import
failures are retained as failed attempts, not defect reproductions. Assertion-red
admission/staging probes are recorded separately.

The final public auto sequence exercises CLI completion/resume, GUI catalog/RPC,
a concurrent refusal without revoking the active broker, interrupted staging with
saved bytes intact, all eight slot reservations exhausted and invalid CLI flags.
Its seven observed exits are 0, 0, 80, 130, 81, 79 and 78 (GUI exits after the busy
CLI). Every scope has 4 GiB memory, zero swap, 1024 tasks and CPU 200000/100000;
every recorded path is absent after collection. Three local synthetic SDK calls
complete per successful E2E. No personal provider call is inferred.

`public-auto-diagnostics-evidence.json` indexes receipts, all 200 mutant names,
source hashes, binary identity, scope records and review names. All 13 changed
production files match the built/qualified copy byte-for-byte; controlled snapshots
are restored/unchanged and the eight indexed test units are collected. Tests run
one heavy control at a time. Two GLM-5.4 source reviews and a bounded closure report
no substantiated high/critical; their actual conditional probes and disposition are
in [the cumulative follow-up](hardening-cumulative-review.md). Execution belongs to
the author, not the static reviewer. Two RVA rounds were appended.

Not claimed: full release/platform gate, interactive CLI, desktop admission,
personal-provider reliability, default installation, main advancement or a push.
R1 stays inactive/excluded. Explicit reconciliation, provider OS budgets and the
profile/auth/grant lifecycle remain subsequent work; the previous high-load
NoModel/NoAPI transient still has no established root cause.

## Explicit reservation maintenance and provider OS budgets — 2026-12-06

All controls used isolated source snapshots, env-i, hidden HOME, private PID/network
and finite systemd/bwrap limits, one heavy control at a time. The authorized auto
exception applies only to the pinned strict carrier before its native bootstrap;
the runner remains confined. Synthetic credentials and local HTTP only.

| Control | Observed result |
| --- | --- |
| `maintenance-build-v4` | Go bootstrap/sessiond/providerowner/resource/product, helper compilation, types, 55 targeted Node tests and offline strict build pass. Public GUI E2E then reproduces No API key; not credited as an E2E pass. 93.608 s. |
| `maintenance-review-green-v3` | Native/resource/unit/type checks after recursive read-only cgroup fix. 24.549 s. |
| `maintenance-mut-0-v3` | 61/65 valid kills; four surviving assertions were strengthened and replayed below. No product defect inferred from these redundant/test-masking cases. 190.772 s. |
| `maintenance-mut-1-v3` | 65/65 kills; standalone native deadline oracle also passes. 197.948 s. |
| `maintenance-mut-2-v1` | 64/65 kills; receipt validation masked invalid-budget admission, so the final replay uses the real cgroup-placement oracle. 142.613 s. |
| `maintenance-mut-3-v1` | 19/19 kills. 50.018 s. |
| `maintenance-final-v2` | Same final binary: explicit-cgroup public E2E passes; 5785 unique anchors and 23/23 final kills (five assertion/oracle replays, four new broker/quota guards, eight provider regressions and six namespace guards). 101.676 s. |
| `public-auto-maintenance-v2` | Real automatic delegation: 15 scopes with finite limits and collection; four actual provider budgets observed; public E2E passes. 46.024 s. |

Across controls, **224 distinct affected mutants** are killed, including **45 new
mutations**. Sources are restored after mutation; all final code/test hashes match
the final snapshot, and all changed production files match the built binary's
source snapshot. The receipt index verifies collection of all eight indexed control
units as well as the fifteen public scopes.

The auto sequence observes exits 0, 0, 80, 0, 130, 81, 0, 82, 0, 0, 0, 0, 0, 79, 78.
It covers CLI/resume, GUI/busy/list, preserved interrupted staging, credential-free
inspection, stale-revision refusal, archive release, committed restore, explicit
archive deletion, successful resumed execution and exhausted reservations. Four
synthetic SDK calls run in separate leaves, each read as 536870912 bytes memory,
zero swap, 64 tasks and CPU 100000/100000. Public scopes retain the existing 4 GiB,
zero swap, 1024-task, two-CPU limits; every observed scope is absent afterward.

A later native C probe reproduced a fresh writable cgroup alias despite recursive
read-only mounts and capability removal; no limit was written. An inherited
seccomp namespace fence now blocks unshare/setns/clone namespace flags, clone3 and
alternate ABI paths. Per-arm mutations and the final public binary replay qualify
this correction; previous pre-filter builds do not prove it.

Negative native probes reproduced workspace-less restore, restrictive umask and
surviving descendants after owner death. A separate writable-budget probe opened
only its own limit file for writing without changing it. Fixes then passed private
PID1/capability/read-only-cgroup/deadline/death tests, with the original archive
preserved. The test broker also observes graceful native cleanup before settlement.

Uncredited attempts remain in the artifact directory: missing generated payload
and destination directory stopped the first mutation launches; a temporary output
collector initially had a wrong TAP-parser import. One native deadline baseline
failed before mutation, then passed alone and in the successful batch; no cause is
established. The aggregate-entry and unsafe-file tests initially failed for another
guard, while redundant revision validation masked the first mutant. Final probes
isolate those contracts. No failed/skip/build-error run is credited as a kill.

`maintenance-provider-evidence.json` under `.scratch/hardening/runtime-closure/`
indexes receipts, 224 names, code hashes, binary identity, scope/provider records
and the two GLM-5.4 first-round reviews plus two bounded closures. Three RVA rounds were
recorded. The review disposition and retrospective are in the cumulative review
document; source review is distinguished from author-executed proof.

Not claimed: full release/platform gate, personal-provider call, interactive CLI,
desktop admission, strict profile/auth/grant lifecycle, automatic command replay,
continuous workspace journaling, default installation, main advance or push. R1
remains inactive/excluded. The old NoModel/NoAPI transient recurred in the final build’s GUI E2E and remains
unexplained. Same-binary isolated replays pass, but do not establish its elimination.

## GUI initial model authentication — 6 December 2026

See [model startup](model-startup.md). The old strict carrier selected `unknown`
in the instrumented GUI regression. A gated real-runtime test reproduces the
superseded authentication snapshot. The final patch checks the configured/restored
provider live with a per-check deadline; no serialization queue remains.

Types and 36 Node tests passed; 20 affected mutants were killed (12 new), with
5,797 unique anchors. The rebuilt strict public CLI/resume/GUI/reconciliation E2E
passed in 58.955 s. Final carrier SHA256: `57029f092dcc292f743615b37a59bf9c776536ca2f5fdfd65f67d6b61447a24f`.
Two GLM 5.4 source reviews and their disposition are recorded; nine owned control
units were collected. Evidence index: `.scratch/hardening/runtime-closure/gui-auth-evidence.json`.
No new auto-provisioning qualification, paid provider, release gate, installation,
main advance or push is claimed for this increment.

## Strict session profiles, authentication and grants — 6 December 2026

The public launcher now prepares a host-owned policy before admitting CLI/GUI
sessions. Saved profile/classifier snapshots and a private identity survive resume;
read-only public profile/catalog mounts contain no credentials or private grants.
Host grant endpoints and generation checks reject worker authority/status claims.
Account, model-definition and grant revocation cancel active provider work.
See [the exact support and limits](strict-session-models.md).

Final `session-models-build-v5` passed types, Go product tests, 112 Node tests, the immutable
strict build and the public CLI/resume/GUI/recovery E2E (40.964 s).
The GUI starts without a key for setup, chooses a saved alternate profile, sends
its private case-overridden header only to the local synthetic provider, exposes
none of those header values through worker model metadata, and the original CLI
transcript resumes its own model. Eight simultaneous OAuth requests share one
SDK-locked refresh. No real subscription or paid provider was used.

407 distinct mutations were killed: 354 existing mutations of changed production
files and 53 new ones; 5,850 anchors are unique. One 60-mutant GUI control reached
its 600 s bound after 56 successful kills. Only its test copy was left mutated;
that copy was archived then restored to its manifest hash. The four remaining
mutants passed in a separate control. This is partial evidence plus a completed
remainder, not a successful claim for the interrupted control. All 22 owned
control units are collected.

A true SDK comparison initially failed (`session-models-sdk-parity-red-v1`):
GUI literal-key escaping and resolved custom-header fingerprints did not match
legacy grants. The corrected resolver passes that comparison and five targeted
mutants. Earlier failures in typing, the route census and three redundant/invalid
mutation oracles are retained in the evidence; none is silently credited as green.
Prepared build-v3/v4 copies were superseded before execution, not qualified builds.

Final strict binary SHA256: `dce877c6644838fe789d8a778c650698a8c768c86e0fe9543eae1f475d205260`.
Index: `.scratch/hardening/runtime-closure/session-model-evidence.json`.
The GLM attempt returned quota 429 before any verdict. Independent review of this
new policy remains pending; the earlier GUI startup fix has separate completed
reviews. No fresh auto-scope qualification, full release gate, install, main advance
or push was performed. Live profile changes and complete strict delegation remain
outside this increment; R1 stays inactive/excluded.

## Live profiles and strict delegation — 6 December 2026

Final `live-models-build-v7` passed types, 268 Node tests, Go product tests,
the immutable strict build and both real-runtime E2Es: public CLI/resume/GUI
39.533 s and strict live/delegation 20.647 s, without skips. The latter covers
idle profile replacement and durable resume, nested agents, host consent,
background messaging/list/stop, ultracode instructions, codemode batches,
active provider cancellation on grant revocation and no revival after reapproval.
Only a synthetic local HTTP provider and synthetic credentials were used.

599 distinct affected mutations were killed; all 5,872 anchors are unique.
The recursive-release regression first failed after repeated parent/child cycles:
invalid descendants retained reservations. Recursive revocation/removal fixes it.
The final solitary `live-models-release-green-v3` passes ten tests and all thirteen
current live-authority mutations, including independently invalidated ancestry.
Two preliminary lightweight probes overlapped the heavy campaign; this final
solitary replay supplies the qualification under the one-at-a-time rule.

Earlier failed attempts remain recorded: real 768 MiB OOMs led to the documented
2 GiB/no-swap session budget (Node old space 256 MiB); native ESM and extension
module copies previously consumed different lease-bootstrap caches. Other failures
were stale payload/controller/read inventories, redundant mutation oracles, and
fixture races corrected to use the supported follow-up queue. A 29/30 mutation
control and a later control that killed its remainder before an unrelated E2E
failure provide named kills, not whole-control green claims. Build-v5 was prepared
but never run; build-v6 stopped on the read/parser inventories, fixed before v7.
All 41 exact owned scope paths are now absent; no process inventory was used.

Final strict binary SHA256: `a1dde02f5d1b3e70ead34127a94aa453dcb064625e722d66da262a3debc74f71`.
Index: `.scratch/hardening/runtime-closure/live-models-evidence.json`.
Root and delegated agents share one OS session sandbox; they are not mutually
hostile security principals. GUI supplies new host consent; print CLI requires
existing authority/project grants. The full wave gate, interactive/desktop and
paid-provider qualification remain due. The earlier GLM binding-review retry
returned quota 429, and current live-review packets are prepared, not reviewed.
No main advance, installation or push; R1 remains inactive/excluded.


## Confined LSP and live-review corrections — 6 December 2026

The LSP candidate adds five actual TS/JS operations, permission-filtered source
snapshots and a native readonly/no-network server owner. See `confined-lsp.md`.
Early public startup failed because the package regex omitted `lib.d.ts`; the
native stderr diagnostic on synthetic data established the cause. The package now
includes the base declaration and its whitelist has a regression mutation.

`lsp-build-v2` passed types, 303 Node tests, native tests, immutable packaging and
public CLI/GUI. Its strict LSP scenario reached all five operations but its deny
fixture was at the wrong project path. Correcting `.pi/sepia/permissions.json`
produced `glm-live-green-v1`: types, 46 targeted tests and strict E2E (24.370 s).
The deny test checks the actual configuration route, not a bypassed helper.

`lsp-mutations-new-v5` passed in 46.908 s: 42/42 new mutants, 5,914 unique anchors,
no source changes during the control. Three initial survivors exposed weak tests:
a response with neither result nor error, valid notifications exceeding total
bytes, and a 257-file packet including the actual queried target now fail on their
own guards. An earlier unbounded framing mutation was cancelled through its owned
control marker; its isolated source copy was restored against the saved manifest.
No cancelled or failed control is counted as a complete green run.

`lsp-final-v1` passed types, 309 Node tests, native product/language tests with the
real pinned TS server, the immutable build, public CLI/GUI and strict delegation
E2E (25.012 s). Its final direct-host fixture failed because a recursive readonly
root mount also made `/dev/null` readonly. The real public launcher already creates
private devices. `lsp-host-real-v3`, using the same production controller/runtime
with a private `/dev`, passed twenty sequential real definitions and missing-owner
settlement (2.529 s total). Diagnostic copies are not product builds. The native
boundary test also passed twenty application exit-7 cleanup cycles with no snapshot
left behind. Whole-control statuses and source manifests remain in
`.scratch/hardening/runtime-closure`; full affected-mutation and wave-gate results
follow below.

The full wave control first failed before tests on an already prepared Node cache,
then at ordinary packaging because an enriched strict tree is not an ordinary
payload tree. The cache matches the pinned Node hash; a separate ordinary payload
tree preserves the strict evidence. Neither preparation failure is a green gate.
The first complete unit pass (`lsp-wave-gate-v3`) ran 3,098 tests: 3,089 passed,
seven failed and two were skipped. It exposed missing LSP no-address classification,
strict-package entry-point coverage, a synthetic controller's unnamed process
import, and four launcher-fixture failures caused by treating the first two carried
bin files as launchers. These were corrected without relaxing the permission engine
or the test runner's launch census. The fixture now names the two actual launchers
and asserts they are carried. The strict packaging entry works through symlinks and
returns usage status 2; `lsp`, `LSP` and `Lsp` domain deny/ask rules are rejected.

`lsp-gate-red-v1` first reproduced eight enhanced counterexamples on pre-fix code
(355 tests, 346 pass, eight fail, one skip). Corrected `lsp-final-v2` passed in
176.774 s: types, 664 Node tests (663 pass, one devbox-checkout integration skip),
native product/language tests, immutable build, public CLI/resume/GUI E2E (43.652 s),
strict profile/delegation/LSP E2E (25.724 s) and the real host LSP/missing-owner tests.
All real-runtime E2Es and host LSP checks ran without skips. This build preceded
the complete wave qualification recorded below.

`lsp-wave-gate-v4` passed the complete unit suite (3,098 tests, 3,096 pass,
two skips, no failures), all 48 sampled guarantee tests and the full options family
(421,744 candidates, 182,391 executed, no violations, 150 timeouts). It then ended
with status 137 during option pairs; its outer status was 201 after 6,262.039 s.
The cause of that signal was not established. The guarantee harness retains traces
in its private in-memory `/tmp` across families, which accumulates memory; a new
bounded continuation runs each remaining full family in its own process with two
workers, then the end-to-end suite. It retains all cases, identical source hashes
and both binary hashes, and the standalone launch decoys. The original empty decoy
journal is preserved. Neither the interrupted run nor the continuation, which later failed during
parallel E2E, is reported as a complete green control. Only the continuation's own cgroup counters are
sampled; no host process inventory is used.

All 531 distinct affected mutants are killed across 31 successful controls; all
5,917 anchors are unique. This includes 45 new guards and the configuration and
harness surfaces added after the full-unit findings. Every corresponding exact
owned scope path is absent. The deliberate no-test repartition stop (43) and failed
or cancelled earlier controls are retained separately, not counted as green.
Final strict binary SHA256: `df9385de4eeceab7c1dcc82995e50e9304161188b6cbf175f76a89d27df26a30`.


The full wave qualification is complete across the original stages, the supervised
continuation and one isolated replay of every failed/cancelled E2E file. All 14
full guarantee families cover 1,045,904 candidates and 511,806 executed lines,
with zero findings. They retain 196 timeouts, including the 12 known tail/rev cases
that remain unjudged under the unchanged allowance. No family or generated count
was reduced. The continuation ran each family in its own namespace with two workers,
releasing its trace tmpfs between families.

The continuation returned 201 after 9,410.424 s because its parallel E2E stage ran
353 tests with 335 passes, five failures, four cancellations and nine skips. The
owned parent cgroup recorded memory allocation pressure (`oom=3`, `oom_kill=0`);
its hierarchical kill counters also include deliberately constrained native children.
Failures included interactive startup readiness, GUI suite deadlines, public
bootstrap waiting, native cleanup/deadline observations and a GUI catalog response
of `No API key found`. They were not silently counted as successes.

`lsp-e2e-serial-v1` replayed exactly the five affected files, one at a time, retaining
the original timeouts, sources, binaries, quotas and launch decoys. It passed in
828.037 s: 58 tests, 57 passes, one launcher-inapplicable skip, no failures or
cancellations. The GUI browser suite completed in 100.998 s; its design suite in
272.953 s; carried GUI in 80.941 s; public CLI/resume/GUI in 85.304 s. Native cleanup,
owner-loss/deadline and catalog scenarios all passed. The No API key response did
not recur; this replay does not establish its root cause or prove its elimination
under load. Across the original complete E2E run and this replay, all 344 applicable
cases passed; the nine documented skips remain. No successful unaffected E2E file
was repeated. No product or test source was changed to obtain this replay.

Eight GLM source reviews and their dispositions are recorded in
`hardening-cumulative-review.md`. All 71 exact owned LSP/review cgroup paths are
absent; every launch-decoy journal is empty. The frozen manifest covers 724 files;
only evidence/review documentation was updated afterwards. Proof index:
`.scratch/hardening/runtime-closure/lsp-evidence.json`, with the 531 named mutation
kills in `lsp-kills.json` and source/binary hashes. No paid-provider call, native
desktop smoke, other distribution or host-crash reclamation was qualified.
No main advance, installation or push; R1 remains inactive/excluded.


## Bounded multilingual LSP index — 6 December 2026

The new session index streams paginated file discovery and projects the target,
local literal imports and explicit includes. A fixture with 20,000 unrelated files
now projects only its two relevant files; discovery covers bounded pages, empty
pages, expiration, permission changes and cancellation. The immutable registry
carries TypeScript 7.0.2, Pyright 1.1.407 and gopls 0.21.1 with the Go 1.26 SDK.
All six protocol operations are exercised against all three real servers.
References and workspace symbols cover the returned projection, not the entire
repository. See `confined-lsp.md` for the exact limits and remaining work.

The larger runtime exposed actual memory failures, retained in the evidence:
`lsp2-final-v1` exceeded the old 512 MiB worker mount; the measured regular-file
allocation was 563,216,384 bytes. Admission and release now reserve entry overhead
inside a 768 MiB worker ceiling. A 540 MiB padding witness failed archive copying
under the old 1 GiB host ceiling. The host now checks a conservative 1536 MiB
capacity bound. These bounds are ceilings, not reservations or preallocations.

Controls v3, v4 and v6 and isolated public replays still failed when a second
launcher caused the shared 4 GiB test cgroup to kill a live GUI worker. Sampling
only that owned cgroup established the allocation peak; early session admission
alone could not prevent bootstrap copying. The final bootstrap retains one sealed
archive on descriptor 3 in its private PID namespace. Controllers reopen that
fixed backing, verify its seals, size, digest and archive grammar, and never fall
back to a mutable snapshot. The runtime mount has no additional archive copy.
The parent releases its archive references after successful exec. Namespace
witnesses check the sole backing, attempted writes, inode reuse and rejection of
unsealed files, pipes and FIFOs without writers.

`lsp2-final-v8` passed in 526.856 s with 736 source hashes unchanged: types and
36 targeted tests, native bootstrap/language/product/assets tests, immutable build,
six real LSP host tests, public CLI/resume/GUI catalog (141.747 s), and strict GUI
profile switching/codemode/Python/Go/delegation (92.665 s). Its owned scope was
collected. Memory peak was 4,294,975,488 bytes, with allocation pressure (`max`
2,836), but no OOM or OOM kill. This does not claim pressure-free operation.
`lsp2-fifo-v1` separately qualified the additional FIFO case in 24.762 s and found
5,974 unique mutation anchors, 196 affected. Later changes to test files are tracked
separately from the immutable product build; product bytes remain unchanged.

All 201 affected mutations are killed across twelve successful confined controls;
all 5,979 anchors are unique and every mutation control's exact scope is gone.
`lsp2-kills.json` records the name-to-control mapping. Two initial survivors exposed
test weaknesses: the directory stamp also protected the pathname-identity case,
and the lease test used a fixture bypassing the actual native controller. A private
bind-mount replacement now isolates pathname identity; the real CLI/GUI catalog
scenario exercises the retained native lease. Both mutants are killed after those
test-only corrections.

Two baseline timing failures were retained. The old five-second native deadline
scenario failed its isolated replay, while an instrumented replay passed; its exact
timing cause is not established. The test now exposes early controller exit, gives
startup fifteen seconds and requires native settlement within twenty seconds of
provider entry, before the broker's thirty-second timeout. Removing the native
limit still fails the named test. Separately, a cold Go build exhausted a transport
test's fifteen-second total limit (16.415 s observed); compilation now has its own
sixty-second bound, while the fifteen-second test and eight-second packet guard
remain unchanged. The transport mutation is killed. A missing payload directory
stopped one public mutation preparation before any test; its corrected replay
passed all three public mutations in 301.914 s.

The explicit build downloader is exercised without network using a substituted
fetch implementation and the pinned archive: valid/corrupted bytes, an oversized
stream, a bad HTTP status and redirect policy. All five mutations fail the named
test, including continued consumption of an oversized stream before publication.
The final additional control passed types and the complete anchor census in
11.398 s. No production source changed after `lsp2-final-v8`; six later test files
are recorded as overlays for the full gate.

Complete-wave qualification passed two bounded stages, retaining all fourteen
full guarantee families and all E2Es. `lsp2-wave-gate-v1` completed in 9,600.409 s:
types, all carrier/desktop Go tests, the complete unit suite, 48 sampled guarantee
tests and nine full families. `lsp2-wave-gate-v2` completed in 7,059.308 s: the five
remaining full families and every E2E file, run serially. Both stages verified all
736 candidate source hashes unchanged; both exact owned scopes are gone.

The unit suite ran 3,130 tests: 3,125 passes, zero failures or cancellations and five
explicit skips (360.214 s). Four require the immutable LSP fixture already exercised
without skips by `lsp2-final-v8`; the fifth is the checkout's devbox PATH integration,
absent in this copied standalone harness. All 48 samples passed without skips in
2,997.812 s. The full families cover 1,045,904 candidates and 511,806 executed lines,
with zero observed violations and 195 initial timeouts. Twelve known `tail`/`rev`
cases remain explicitly unjudged under the unchanged allowance. No family, generated
count or assertion was removed. The key family retains its caveat about 32 wildcard
keys whose selected name is unused by its commands.

The complete E2E suite passed 344 of 353 tests, with zero failures or cancellations,
in 1,614.051 s. Its nine skips concern the carried launcher's forced offline mode,
mandatory package, single package root and inapplicable store/checkout reloads;
they are not credited as passes. Actual public CLI/resume/GUI passed in 97.012 s,
and strict GUI/profile switching/codemode/multilingual LSP/delegation in 43.607 s.
Native deadline, cleanup and session persistence scenarios also passed. All twenty
standalone decoy journals are empty. Ordinary and strict binary hashes matched
between and after both stages:

- Ordinary: `74109e07e09c8c5a9eb6db0afb16f827c8e5efa2646cf18d7aad84d7d1340631`.
- Strict: `0b42a09bc33d2d38f51fece0c67a5ff1b2af4ebbaf2c3ec049dd94ca4186456d`.

The outer controls remained at 4 GiB/no swap/two CPUs/512 tasks. Measured memory
peaks were 4,294,967,296 and 4,295,036,928 bytes; allocation-pressure counts were
337 and 20,964. Both local OOM/kill counts were zero. Stage one's hierarchical
counters include deliberately constrained native children, not an outer-control
OOM. This is a passing bounded run under pressure, not a pressure-free claim.

The durable local index `.scratch/hardening/runtime-closure/lsp2-evidence.json`
records receipts, logs, source manifests, binary identities, mutation mapping,
review outputs, decoy checks and the exact files prepared for the commit. Later
documentation updates are separate from the frozen executable sources. Failed
preparations and interrupted controls remain retained and never count as passes.
No paid-provider test, installation or push is credited. R1 remains inactive and
excluded.


## LSP3 incremental semantics and confined edits — 7 December 2026

The immutable candidate `lsp3-final-v7` passed its entire control in
202.398 seconds with all 742 original source hashes unchanged. Types,
85 targeted tests (one download-fixture skip) and nine real native LSP tests passed;
the native tests have no skips and cover TS/Python/Go rename, Go formatting,
a null code-action result and a ready organize-imports edit. Public CLI/resume/GUI
passed in 51.943 seconds and strict profiles/delegation/semantic/edits in 53.206 seconds.
The strict scenario exercises the multilingual catalog, reverse references selected
at an imported usage, global declaration rename, formatting, a real code action,
codemode and one ordinary session-wide GUI grant covering five edits. It verifies
cache invalidation after edits and an unchanged selected host workspace.

All 351 affected mutations were killed across 25 successful bounded controls, with
6,029 unique anchors. The 17 edit-application mutations were replayed after the
session-consent correction; the 28 configuration mutations ran after the no-address
inventory correction. Witness-file selection uses literal source substring matching,
with the original all-unit fallback when no match exists, not AST analysis; each
selected witness must pass before mutation and fail afterward. No assertion was
weakened. The selector hash and exact mutation-to-control mapping are retained.

The complete replacement wave ran serially in two four-hour-bounded stages,
`lsp3-wave-gate-v3` (7,427.705 seconds) and `lsp3-wave-gate-v4`
(4,446.886 seconds), under env-i/devbox, private PID/network namespaces,
read-only host/hidden HOME and 4 GiB/no-swap/512-task/two-CPU outer limits.
Types and all carrier/desktop Go tests passed. Units: 3163 tests,
3155 passes, 8 skips, zero failures/cancellations
(278.350 seconds). Seven native LSP skips in this ordinary
gate are covered without skips by the dedicated immutable control; the eighth is
a devbox-only launcher case. All 48 samples passed without skips
(2,592.053 seconds). The 14 full families cover
1,045,904 candidates and 511,806 executed lines with zero violations.
They record 194 initial timeouts, including 12 known tail/rev cases that
never ended and remain unjudged under the unchanged allowance. Complete serial
E2E: 353 tests, 344 passes, 9 skips, zero failures/cancellations
(1,241.637 seconds).

All 20 pinned-program decoy journals are empty. All 742 candidate source hashes
were unchanged through each gate; only the final three evidence/status documents
were updated afterward. Ordinary and strict binary hashes captured after stage 3
and before stage 4 matched after stage 4. Every successful owned control scope was
collected. Outer local OOM/kill counters remained zero; memory pressure was observed
(local `max` events: 1869 and 20776), so this is not a pressure-free
claim. Hierarchical counters can include intentionally constrained native children.
Systemd's summary alone does not account for all delegated-child memory.

The original two-stage driver exited with a NameError after stage 3 had already
succeeded: renamed stage identifiers left an obsolete branch condition, so its
handoff variable was unset. That driver failure is retained, not labelled a success.
After verifying the successful stage receipt, all source hashes and collected scope,
the harness captured both binary hashes and resumed only stage 4. The resume driver
verified successful completion, unchanged binaries and collected scope.

Earlier failed controls remain separate evidence. `lsp3-sdk-red-v1` exposed newline
postimage mismatch and reads under invalid permission configuration;
`lsp3-rename-red-v1` exposed unrelated failed formatting cancelling a rename cursor.
`lsp3-create-red-v1` measured 206 source-read chunks for one new source among 102;
candidate-presence metadata avoids rereading unrelated siblings. Real gopls returned
null actions in `lsp3-actions-red-v1`; empty and ready actions passed after correction.
An initial packaging failure moved the data-only edit module into `extensions/lsp/`.
Strict fixtures were corrected for their actual file count and TypeScript's local
import-alias behavior when renaming an imported usage.

`lsp3-consent-red-v1` reproduced a session-wide write grant interrupting a rename.
The initial proposal policy must match; subsequent per-file steps reload live read
authority while ordinary SDK writes retain their own checks. Revocation, lockdown,
shutdown and cancellation have executed witnesses. Candidate v6 then completed all
five edits after one session grant, but its stale five-dialog expectation failed;
the corrected strict replay passed on the same binary before the fresh v7 control.
The first complete-gate attempt (`lsp3-wave-gate-v1`, 370.161 seconds) failed the
registered no-address tool inventory: 3,163 tests, 3,154 passes, one failure and eight
skips. Adding `lsp_apply` to that configuration set fixed ineffective domain deny/ask
rules; the replacement full gate above passed. None of these failed receipts is
credited as an overall success.

Seven completed GLM source-only reviews and one uncredited timeout are documented
in the cumulative review. Confirmed findings have red/green witnesses; no substantiated
high/critical remains. The high BOM allegation was refuted by actual SDK LF/CRLF/BOM
probes. Review verdicts do not replace execution evidence.

The synthetic 20,000-source test exercises cold/no-op/change indexing; it is not a
production monorepo or 20,000-real-server performance benchmark. Full catalog query
validation is O(catalog) metadata work with metadata-only freshness limits. The
session-memory catalog follows local literal dependencies, not a complete compiler/
build graph. Cross-restart persistence, atomic multi-file editing and a new
cross-process CAS are not claimed. Null rename/formatting responses fail closed.
No new paid-provider call, installation, main advance or push is credited; R1 remains
inactive and excluded. Detailed receipts, source/binary/log hashes, mutation mapping,
review receipts and the stage-handoff recovery are collected in
`.scratch/hardening/runtime-closure/lsp3-evidence.json`.

## LSP4 call hierarchy — 7 December 2026

The new operations prepare call-hierarchy items and resolve incoming/outgoing
calls inside one native invocation, with explicit projection coverage and bounded
item/edge/range/byte counts. The immutable candidate `lsp4-final-v3` passed in
232.867 seconds, all 745 source hashes unchanged and its owned scope collected:
types, 90 targeted passes (one download-fixture skip), 12 real native tests without
skips, public CLI/resume/GUI in 60.712 seconds and strict GUI/profile/delegation/
semantic/edit/call-hierarchy scenarios in 59.540 seconds. The latter uses both the
public LSP tool and codemode, including a denied-source refusal. A sampled own-scope
counter during that run showed memory pressure (`max` 5540), local OOM/kill zero;
that observation was not a final resource receipt. The systemd summary excludes
delegated-child memory and is not a full memory accounting claim.

The initial `lsp4-red-v1` failed the unsupported-action witnesses. `lsp4-green-v1`
passed types and protocol checks in 4.390 seconds. `lsp4-native-v1` passed in
29.436 seconds using the previously verified immutable server/controller runtime:
all 12 native tests passed, including TS/Python/Go actual incoming/outgoing call
edges. This was protocol evidence, not the fresh public build.

`lsp4-final-v1` failed in 117.754 seconds: the new supervisor module was omitted
from the closed carried-file list, and public bootstrap refused the incomplete
runtime. Moving the pure protocol helper under the already-carried extensions/lsp
subtree corrected packaging. `lsp4-final-v2` then failed typechecking in 2.883 seconds
on a test-only computed-key union; a named fixture reference corrected its type.
Both failed receipts remain separate from the successful fresh v3 build.

One GLM source-only review completed in 164.044 seconds (20,626 tokens), with no
substantiated high/critical finding. The cumulative review records its disposition.
The first mutation group detected three weak witnesses: aggregate call/range
limits were masked by the independent byte budget, and final revalidation masked
a missing early stop. The call-count witness now fits the byte budget and checks that no next
request is sent after count exhaustion. Removing the 4,096-range ceiling was
equivalent under the 256 KiB serialized-result cap: even minimal valid ranges
exceed that byte cap first (the separate budget-witness control exposed this).
That mutant was replaced with an over-restrictive range ceiling, which must not
refuse valid calls. The product limits were not changed. All 44 affected mutations now pass across three bounded controls (4.682, 6.681
and 9.188 seconds), with 6,053 unique anchors, unchanged sources and collected
scopes. The initial failed mutation group and failed witness baseline remain
uncredited. The complete wave results follow. No installation, main advance or push is
credited for this increment.

The complete wave passed serially in two bounded stages: `lsp4-wave-gate-v1`
(8,163.067 seconds) and `lsp4-wave-gate-v2`
(4,598.161 seconds), each under env-i/devbox, private PID/network
namespaces, read-only host/hidden HOME and 4 GiB/no-swap/512-task/two-CPU outer limits,
with a four-hour deadline. Types and carrier/desktop Go tests passed. Units:
3172 tests, 3161 passes, 11 skips, zero failures/cancellations
(293.454 seconds). The ordinary launcher/native-fixture skips
remain explicit; the dedicated immutable native control passed without skips.
All 48 samples passed without skips (2,543.818 seconds).
All 14 full families covered 1,045,904 candidates and 511,806 executed lines,
with zero violations. They recorded 196 initial timeouts, including 12
known tail/rev cases that never ended and remain unjudged under the unchanged
allowance. Complete serial E2E: 353 tests, 344 passes, 9 skips,
zero failures/cancellations (1,185.611 seconds).

All 20 pinned-program decoy journals are empty. All 745 candidate source hashes
were unchanged through each gate; only the final three evidence/status documents
were updated afterward. The gate's test/document overlay is separately retained
from the original immutable-build manifest. Ordinary/strict binary hashes captured
after stage 1 matched before and after stage 2. Every successful owned control scope
was collected. Outer local OOM/kill counters remained zero; memory pressure was
observed (`max` events 161 and 20572). This is not a pressure-free
claim; hierarchical counters can include intentionally constrained native children.

Hierarchy coverage remains the authorized projection with explicit caller includes,
not an automatically traversed monorepo or a persisted graph. Existing source,
metadata freshness, standard-library label and native cleanup limits remain. No
new paid-provider test is credited, and R1 stays inactive/excluded. Detailed receipts,
source/binary/log hashes, the mutation map, review receipt and final commit-file
hashes are collected in `.scratch/hardening/runtime-closure/lsp4-evidence.json`.

## LSP5 persistent artifacts and monorepo call graph — 8 December 2026

The new cache persists successful native semantic answers in the private host data
subtree (8,192 entries / 64 MiB total, 512 KiB per artifact plus one pending file).
Keys include validated projection bytes, query, module and runtime/project namespace;
host session/profile/delegate authority partitions reuse. Reads check only the
selected artifact; writes perform bounded inventory/eviction and atomic publication.
Corruption, private-path checks, cancellation and revocation are exercised directly.
The service treats storage as optional acceleration and computes once on an outage;
native failure and uncertain cleanup still fail closed. Edit proposals are excluded.

The monorepo graph pages over actual native call edges: incoming traversal supplies
16 local reverse candidates per page; declaration traversal makes at most one native
query per page. Explicit generations, read permission, source/catalog freshness and
existing projection budgets remain mandatory. Symbol ordering is prepared once per
published generation; live metadata verification is still O(catalog size). Local
literal imports do not form a complete compiler/package graph. The 20,000-source
fixture is synthetic, not a production real-server benchmark. Go noncallable values
are excluded from hierarchy preparation. Catalog metadata itself is rebuilt after
resume using persisted fragments; no zero-rescan claim.

Two source-only reviews by `gpt-6.2-sol` replaced GLM on explicit user instruction.
The attempted GLM cache review returned HTTP 401 after 190.549 seconds with no
verdict (zero tokens); the prepared graph packet was not sent. Sol first found
three medium issues (cache availability, history disclosure, scaling) and two low
issues (delegate revocation window, first-page stale generation). The closure found
no high/critical issue, with a residual medium concern about the shared socket's
logical parent selector. The author then stripped cache-history status from all
worker responses and documented that this endpoint is one OS authority: parent is
not transport authentication, and cache timing within it is not hidden. This last
change was tested directly and by mutation, not independently rereviewed. Both
review passes were read-only and did not execute tests; parent-run evidence is
separate. No successful GLM review or GLM coauthor credit is claimed for this lot.

Intermediate failures remain retained, not counted as green: the first types check
caught erasable parameter properties and fixture narrowing; the first real GUI graph
walk selected a Go constant rejected by gopls; named-code inventory initially lacked
the private pinned-directory fsync and three bounded envelope JSON parses. Five
regression witnesses failed in `lsp5-review-red-v1` (23 passes / 5 failures),
whose intended native command was never reached after the unit failure. The separate
cache-outage red failed at the read-failure case before native computation; it did
not reach the later write-failure case. Corrected unit/type qualification passed,
and the real native service subsequently exercised both storage fault paths.

The earlier immutable `lsp5-final-v3` passed in 240.869 seconds: types, targeted
tests, all 14 native language tests without skips, public CLI/resume GUI (54.804 s)
and strict GUI (66.828 s). All 749 source hashes were unchanged. Its product code
is current; later tests add host artifact filename/content stability across actual
GUI resume and a malformed envelope witness. The fresh final run below qualifies them.

All 116 affected mutations pass across eight bounded controls. The 6,101 anchors
are unique. An old outgoing-call enum anchor was disambiguated after new operation
names made it occur twice. The first second-group run killed 14/15: its response
shape mutant survived because the existing nested-field witness also hit the final
shape guard. An unexpected outer-envelope field now distinguishes the first guard;
`lsp5-mutants-1-v2` passes 15/15. Product behavior was already correct. Some capacity,
canonical-location, output-budget and selected-position mutations deliberately make
valid input fail rather than removing an equivalent/redundant bound; they are
availability witnesses, not evidence that every guard-removal mutant is killed.
The literal witness selector remains SHA-256
`434831af36b8eb1e902df592270140bb2e887e41e547e8080d37a72de54a11f1`;
it is a source substring selector, not an AST analysis, and the standard mutation
runner still requires a passing original and failing named witness for each mutant.

The complete wave results follow. No new paid-provider execution, installation,
main advance or push is credited. R1 remains inactive and excluded.

Fresh immutable qualification `lsp5-final-v4` passed in 239.917 seconds:
240/241 targeted tests passed (one download-fixture skip, exercised in the full
unit gate), followed by all 14 real native language tests without skips,
and both public CLI/resume GUI and strict GUI scenarios without skips. The latter
compares private host artifact filenames and content hashes before and after the
actual worker/session resume. All 750 source hashes stayed unchanged.

The complete wave passed serially in `lsp5-wave-gate-v1` (8,102.126 s)
and `lsp5-wave-gate-v2` (5,052.039 s). Each ran under env-i/devbox,
private PID/network namespaces, read-only host/hidden HOME and 4 GiB/no-swap/512-task/
two-CPU outer limits, with a four-hour deadline. Types and carrier/desktop Go tests
passed. Units: 3192 tests, 3179 passes, 13 skips,
zero failures/cancellations (278.530 s). Ordinary-launcher/
native-fixture skips remain explicit; dedicated immutable native tests had no skips.
All 48 samples passed without skips (2,759.377 s).
All 14 full families covered 1,045,904 candidates and 511,806 executed lines,
with zero violations. They recorded 195 initial timeouts, including 12
known tail/rev cases that never ended and remain unjudged under the unchanged
allowance. Serial E2E: 353 tests, 344 passes, 9 skips,
zero failures/cancellations (1,198.534 s).

All 20 pinned-program decoy journals are empty. All 750 candidate source hashes
were unchanged through each gate; only the final three status/evidence documents
changed afterward. The pre-gate document overlay is retained separately from the
immutable-build manifest. Ordinary/strict binary hashes captured after stage 1
matched before and after stage 2. Every successful owned control scope was collected.
Outer local memory events by stage: max=124/21444,
oom=0/0, oom_kill=0/0.
Memory pressure is reported, not erased by a successful exit; hierarchical counters
may include intentionally constrained native children and are not a host-wide claim.

Remaining boundaries: persisted native fragments, not persistent catalog metadata;
local literal imports, not a complete compiler/package build graph; O(catalog)
metadata revalidation; shared endpoint authority and observable cache timing. No
new paid-provider test is credited, and R1 stays inactive/excluded. Receipts, source/
binary/log hashes, mutation map, Sol dispositions and final commit-file hashes are
collected in `.scratch/hardening/runtime-closure/lsp5-evidence.json`.

## LSP6 deterministic semantic restart batches — 8 December 2026

The red `lsp6-resume-red-v2` witness recreated the same source project with a
different enumeration/page schedule and observed three unnecessary warm native
computations. Complete discovery followed by canonical root batches and sorted
native source inputs removes that dependence. The four-restart unit fixture uses
real distinct workspace directories and synthetic enumeration boundaries; it is
not a production filesystem-order benchmark. The native fixture also reverses
file creation order and checks exact artifact hits through actual language servers.

Discovery advances at most 200 names per call, before native analysis advances
32 roots and at most two shards. Names are capped at 100,000 and their UTF-8 bytes
plus 32 bytes per entry at 8 MiB; this is accounting, not an exact heap measurement.
Tests reject duplicate names, overflow, interrupted discovery, changed permissions
and stale generations. An old mutation witness now drains the refresh because a
changed file can belong to a later canonical batch. Cancellation has an explicit
analysis-page witness, independent of the discovery yield.

Sol reviewed the design, then the implementation and one bounded closure pass,
without executing code. The implementation review found one medium availability
issue: a change in a completed directory could waste native work before the final
refusal. `lsp6-review-red-v1` observed one native query where zero was required.
The transition now revalidates discovered directory revisions. The first green
attempt exposed a coarse-clock fixture race; explicit test-directory timestamp
advancement makes the witness deterministic. Mutation qualification removes the
check again and requires the witness to fail. Closure found no high/critical issue.
The final timestamp-only test adjustment followed that source review.

Limits: this persists successful native artifacts, not trusted catalog metadata.
Resume still discovers and authorizes files, reconstructs resolutions and creates a
live generation. Canonical fresh catalogs have stable exact batch contexts;
in-process incremental reuse can skip roots and does not promise warm/cold context
equivalence. Changes during analysis may still waste work until final validation;
metadata checks do not create an atomic snapshot. A full host-trusted catalog needs
an attested complete workspace manifest and a host policy evaluator. No claim of
complete compiler/package build-graph coverage or Claude Code feature parity.

Qualification is complete across the original controls and isolated E2E replay. Receipts stay in
`.scratch/hardening/runtime-closure/`; failed attempts are retained. R1 remains
inactive/excluded, GLM is not retried, and no paid-provider execution, installation,
main advance or push is credited.

Fresh immutable qualification `lsp6-final-v1` passed in 240.870 s:
246/247 targeted passes (1 pinned-download fixture skip,
covered by the full unit gate), all 14 real native tests without skips, and both
public CLI/resume GUI and strict GUI scenarios without skips. All 750 source
hashes remained unchanged. Native cache restart checks passed with reverse creation
order. The synthetic page-order witness separately exercises four discovery schedules.

All 21 affected mutations passed in two serial confined controls; 6,108 unique
anchors are current. Seven new mutations cover canonical roots, canonical source
order, discovery count/byte limits, duplicate names, completed-directory freshness
and discovery-before-analysis. Existing mutation witnesses retain live-source,
permission/generation and cancellation checks. Failed red/green attempts remain
in the evidence directory; no failed attempt is counted as a passing qualification.

Wave qualification completed across the original controls and isolated replay: 3185/3198 unit passes (13 skips),
48/48 samples, all 14 full families (1,045,904 candidates,
511,806 executed, zero violations). The original E2E run had 343/353
passes, one startup failure and 9 skips. The isolated scenario and its
complete test file then passed without source changes; all 344 applicable cases
passed at least once. The intermittent startup cause remains unestablished.
Stage 1 `lsp6-wave-gate-v1`: 7,630.909 s; stage 2
`lsp6-wave-gate-v2`: 5,037.544 s. Types and carrier/desktop Go tests
passed. Unit duration 283.082 s; samples
2,494.027 s; serial E2E 1,593.878 s.
Families recorded 194 initial timeouts, including 12 known tail/rev
cases that never ended and remain unjudged under the unchanged allowance.
Native/ordinary-launcher fixture skips are explicit and the dedicated native tests
have none; no paid-provider execution is credited.

Both stages ran serially under env-i/devbox, private PID/network namespaces,
read-only host/hidden HOME and 4 GiB/no-swap/512-task/two-CPU outer limits, each
with a four-hour deadline. All 22 pinned-program decoy journals (20 original and two replay) are empty. All 750
source hashes stayed unchanged during each gate. Only three final status/evidence
documents changed afterward; their pre-gate overlay is retained. Ordinary/strict
binary hashes matched across the stage handoff, failed E2E completion and replay. All owned
control scopes, including failed attempts, were collected. Outer local memory events by stage:
max=1710/20116, oom=0/0,
oom_kill=0/0. These are local scope counters,
not a claim about host-wide events or intentionally limited child tests.

The original second stage returned status 1 solely because the GUI/CLI catalog
scenario reported `No API key found` during startup. This symptom had already been
recorded in the earlier LSP qualification. It is not counted as an original green
run and is not attributed to load without proof. The first isolated replay attempt
could not start tests because devbox's daily launcher check tried an offline
download. Per the continuation plan, `devbox version` was run outside the namespace
and fetched checksummed 0.23.0; subsequent tests retained the same source manifest,
binaries, quotas, pinned project environment and confinement.

`lsp6-runtime-replay-v2` passed the exact failing scenario alone in
11.986 s. `lsp6-runtime-file-v1` then passed the full affected file
in 62.860 s: 9 tests, 9 passes,
no failures/cancellations/skips. This checks test ordering without repeating any
successful unrelated file or full guarantee family. No product/test source was
changed for either replay. The symptom did not recur; its root cause and elimination
under load remain unproven. Across the original run and replay, all 344 applicable
E2E cases passed, with nine original skips retained.

Receipts, source/binary/log hashes, mutation map, Sol dispositions and final commit
file hashes are collected in `.scratch/hardening/runtime-closure/lsp6-evidence.json`.
No push, main advance or installation. R1 remains inactive/excluded.

## Startup auth capsule freshness — 8 December 2026

The earlier E2E controls exported the historical `startup-build-v3` session
capsule. Its actual patch table SHA256 is
`aea231ff401a9324012bdc9607941c63c04a5dd916cefc1f2885789921aefc86`, with two old
auth replacements instead of six. `startup-auth2-archive-red-v1` runs the existing
barrier witnesses using that archive's own package, loader and table: all four
source/bundle default/restored cases select `unknown`. Raw SDK/bundle hashes match
the current pin. `startup-auth2-current-green-v1` passes all eight current checks.
The original failing E2E did not capture its scheduling; this establishes a real
pre-fix artifact still executed by the suite, not a reconstruction of that schedule.

The actual two embedded adapter members are now checked before the session suite
allocates anything, independently of the adjacent receipt. A tracked task rebuilds
the payload and packs a synthetic capsule into a new destination. Product startup,
credential handling and the existing live-auth fix are unchanged. The check is
bounded to these public code members; it is not full-runtime freshness attestation.

Sol's medium task quoting finding was reproduced in `startup-auth2-recipe-red-v1`
using a checkout path with space and apostrophe, then fixed. The early rejection
of an explicitly supplied stale capsule without cgroup is intentional and tested.
The first combined qualification (`startup-auth2-final-v1`) failed because a nested
Node test inherited `NODE_TEST_CONTEXT` and did not execute; removing that inherited
marker corrected the fixture. Failed receipts/logs are retained.

The fresh build in `startup-auth2-final-v2` exposed four further fixture failures:
its synthetic host did not implement the current strict bootstrap control request.
The fixture now answers only the exact root bootstrap message, returning its own
synthetic catalog; all other control actions remain unsupported. Explicit counters
prove both broker registration and profile startup used the handshake. No product
authority or refusal was weakened. Sol reviewed this gate-driven test correction.

Final `startup-auth2-runtime-v3`: PASS in 77.114 seconds using the
same freshly built capsule and byte-identical ordinary carrier. Types and all nine
fixture unit tests pass on the final runtime-test sources. The preceding build
ran 58 targeted tests (57 pass, one preexisting devbox launcher-path skip) and
killed nine mutations; the final serial mutation pass kills the new missing-handshake
mutation and repeats suite admission. Ten distinct mutations, 6,118 unique anchors.
The current payload, ordinary carrier and synthetic runtime are built offline from verified cached tools.
All nine real CLI/GUI runtime-session tests pass, without skip/cancellation,
including the original catalog-startup scenario, resume/fork, provider SDK,
workspace limits and owner loss/deadline cleanup.
All 8 owned scopes are collected and frozen source hashes are unchanged.
Tests use env-i/devbox, private network/HOME/PID, read-only host and finite
4 GiB/no-swap/512-task/2-CPU quotas. No full unrelated wave gate, paid-provider call,
installation, main advance or push. R1 is inactive/excluded. Receipts, archive/
adapter/source hashes and review dispositions: `startup-auth2-evidence.json` under
`.scratch/hardening/runtime-closure/`.

## LSP7 persistent complete catalogue — 8 December 2026

The host persists a complete authorized semantic catalogue in atomic private
cache generations (32 entries, 64 MiB committed plus bounded staging). It binds
runtime, project, session/profile and Read view. The native baseline captures the
complete projected namespace and transfers its sole watcher to the host. Warm
restore validates namespace and contributing contents before and after each query;
cache failure falls back to fresh indexing, authority failure refuses the query.
Failed refresh preserves a valid generation. The worker receives neither private
source counts nor cache history. See `confined-lsp.md` for the precise contract.

This avoids repeated directory discovery, analysis-source projection and native
symbol rebuild on the unchanged warm route. Native baseline capture and linear
known-path/content validation remain; these checks are sequential, not an atomic
snapshot. The 20,000-source fixture is synthetic. Product workspace admission
still limits imports to 4,096 entries/16 MiB. Shared worker endpoints remain one
OS authority; the logical parent selector is not hostile-worker authentication.
The literal import graph is not a complete compiler build graph.

Before the cleanup interruption, the following results were observed in this chat:

- Types, carrier/desktop Go tests, targeted catalogue and native transfer/owner tests passed.
- Fresh immutable runtime: all three real CLI/GUI cold/resume scenarios passed,
  without skips, in 218.911 seconds. Private catalogue identity/size/timestamps stayed
  unchanged across restart. All 766 source hashes remained unchanged.
- 312 distinct affected mutations were killed, including 28 new catalogue mutations.
  The strengthened provisioning witness checks publication-directory identity;
  the native 512 MiB fixture uses the base capsule, while full session tests use
  the complete capsule. No fixture quota was raised.
- Full units: 3,212 passes out of 3,225 cases, 13 skips, no failures/cancellations;
  48/48 sampled guarantee tests passed. The first nine full families completed
  with zero violations. The completed stage took 8,819.421 seconds.
- The second stage was interrupted during the Git family when Jo's disk cleanup
  removed its checkout and logs. No family completion is credited to that stage.

All 36 intended source changes were recovered byte-for-byte over signed base
`36aa8466810917d1197640b0c535557c69738e88`. Most original verbose evidence was
already deleted. The retained `observed-results.json` explicitly distinguishes chat
observations from original receipts; missing logs were not reconstructed. Recovery
and compact current evidence live under `/home/jo/.codex/sepia-recovery/`.

Qualification now uses one disposable copy with a 12 GiB allocated-byte supervised
ceiling, 20 GiB free-space floor and 64 MiB retained evidence budget (gzip logs,
16 MiB raw per control). Parent and independent in-unit watchdog checks run every
five seconds. This is not a hard filesystem quota; sampling permits transient
overshoot. Only the exact owned cgroup may be stopped; ambiguous teardown retains
the copy and lock. Descriptor-based cleanup removes completed disposable copies.
A pre-start space refusal, an outer live refusal and an independent inner-watchdog
refusal were exercised. The inner watchdog killed its own cgroup at 5.033 seconds;
receipt status 75 records refusal even when the systemd client exit alone is ambiguous.
Contract checks saw two expected pre-fix failures and eight green cases, including
96 admission states and four guard weakenings. These are operational controls,
not changes to product quota enforcement.

The five remaining full families passed: Git 178,337 candidates/143,357 executed,
discovery 2,432/430, started 15,701/10,213, keys 20,956/17,839 and tools 7,050/5,757.
All recorded zero violations. Git had two initial timeouts; started retained twelve
known cases that never ended and remain unjudged under the unchanged allowance.
The combined control stopped during E2E at 4,479.471 seconds when the independent
watchdog refused a disk measurement, below the cap (9.45 GiB observed peak). All
766 source hashes remained unchanged and its cgroup was stopped. This is a refused
control, not an original green E2E run.

The stopped tree measured normally. The exact transient error was not retained,
so filesystem churn is a plausible explanation, not a proven failing entry. The
first shared retry helper required a successful measurement within its logical
deadline. Two expected red witnesses and nine green contract cases passed; the real
budget refusal was repeated. The first copy and lock were removed before creating
the second. Its offline runtime build passed in 106.405 seconds, with a 5.3 GiB peak.
That helper still refused during GUI cleanup after 539.737 seconds (8.90 GiB peak).
The first three E2E files completed and were retained; the fourth passed its eleven
test bodies but had not completed cleanup, so it was not credited as a file pass.
The exact failed traversal diagnostics were not retained in either interruption.

The corrected helper bounds private diagnostic storage to 64 KiB and retries up to
three times within five seconds. It may return an explicitly degraded estimate only
when every diagnostic reports a disappeared name; unknown errors, malformed totals,
truncated diagnostics and deadlines refuse. A degraded estimate requires 25% headroom
below the supervised limit, and the independent filesystem free-space floor remains.
Renames and open-unlinked files can still evade a live tree estimate; this is not a
hard quota or an atomic inventory. Metadata-only counters record degraded samples.
Eleven contracts passed, including the prior refusal witness, actual GNU diagnostics
for a newline-containing name and the kernel diagnostic-size cap. The newly loaded
watchdog again stopped its owned cgroup on budget refusal (status 75, 10.056 seconds).
The second tree and lock were removed before the third copy was allocated.

An egress forced-cleanup fixture had also failed before the interruption. Isolated
replay reproduced it; selecting the pinned shell alone did not repair it. A bounded
trace of the synthetic witness showed its signal handlers running and its foreground
process killed during terminal cleanup, before checker escalation. The corrected
ready detached descendant keeps the existing warning/disappearance assertions.
`egress-fixture-green` passes types, 7/7 cases and 3/3 relevant mutations in 133.357
seconds, with unchanged source and runtime hashes. Product egress code is unchanged.
The full E2E qualification is complete across the first three retained files and
the remaining 25-file replay: **354 cases, 345 passes, nine launcher-inapplicable
skips, zero failures or cancellations**. Every file completed its scratch cleanup;
all standalone decoy logs were empty. The replay passed in 767.208 seconds with all
766 frozen sources unchanged. The six immutable runtime hashes match the first
recovery build exactly. The final census has 6,105 unique active non-R1 anchors,
none stale. The affected mutation total is **315** (312 earlier plus three egress
fixture mutations); the full wave includes all fourteen guarantee families.

The final replay peaked at 10.24 GiB allocated storage and recorded no OOM or OOM
kill in its owned scope. The in-unit watchdog accepted one explicitly degraded
ENOENT estimate among 150 samples; the parent also recorded one. This demonstrates
handling of a live disappearance, but does not retrospectively identify the earlier
unrecorded traversal errors. Temporary stores were reclaimed between test files.
After compact proofs were exported, the final owner exited successfully and its
entire temporary tree and lock were verified absent. No owned scratch copy remains;
retained evidence occupies about 1 MiB. The source worktree and shared dependencies
are preserved. `catalog-evidence.json`, the three cleanup receipts and compressed
logs under `/home/jo/.codex/sepia-recovery/catalog-final/` retain these observations.
No paid-provider call, installation, main advance or push is part of this lot.
R1 remains excluded.


## Durable shared tasks, dependencies and exclusive assignment — 10 December 2026

Branch `codex/ultracode-scheduler`, base signed `7096c66`. The task board and its
normal/strict CLI, GUI, delegated and Codemode routes use the existing transcript,
team admission and owned pipes. No new listener or authority store is introduced.
The contract and limits are in `ultracode-team.md`.

Sol reviewed the design, sources and bounded corrections. The final source review
closed four medium findings (restored loadout, cross-attempt cursor, predecessor
checkpoint and repeated full-board context), with no remaining high/critical
finding in scope. Sol ran no runtime probes. Review dispositions and four journal
rounds are retained separately; the parent executed the confined qualification.

Qualification uses one disposable candidate, synthetic HOME/accounts, read-only
host inputs, private network/PID namespace and an owned cgroup capped at 4 GiB RAM,
zero swap, two CPUs and 512 tasks. Parent and in-unit watchdogs supervise the
12 GiB allocated-byte ceiling and 20 GiB free floor. These sampled disk controls
are not a hard filesystem quota. Six immutable runtime/capsule hashes and 781
source hashes are checked around controls. Build input copies were retired once
the retained runtimes and capsules were verified.

Completed qualification:

- Types, 153 unit files: 3,263 cases, 3,250 passes, 13 explicit skips, no failures.
  Go carrier and desktop packages also pass. The final lost-ack witness passed.
- 443 existing affected mutations and all 23 new scheduler mutations were killed.
  A first page-revision witness lacked the run ID and survived; correcting that
  witness killed the guard independently. This is not a survivor exemption.
  The active non-R1 census has 6,203 valid anchors.
- All 29 E2E files completed with the immutable standalone runtime: 373 cases,
  364 passes and nine launcher-inapplicable skips, no failures/cancellations.
  This combines the separately retained 15-case Ultracode file and the actual
  strict GUI/profile/nested-agent/LSP/continuation scenario with the remaining
  27-file run. The latter passed in 1,217.055 seconds. The restricted-agent fixture
  initially required the unrestricted `agent` tool; its corrected assertion
  requires `team_tasks`. The strict replay passed in 96.920 seconds without a
  product change or relaxed sandbox. Native terminal confirmations also pass.

All three sampled guarantee files passed: 48/48 tests in 2,982.716 seconds. All
fourteen full families passed: 1,045,904 candidates and 511,806 executions, with no
observed guarantee violation. There were 194 timeouts, including twelve known
nonterminating cases in `started` that remain unjudged under the unchanged allowance.
Passing the family does not turn these twelve cases into proofs.

All required scopes acknowledged teardown, all six runtime hashes remained equal,
and 201 pinned-launcher decoy logs were empty. The supervised disk peak was
11,162,648,576 bytes (10.40 GiB); one explicitly degraded disk measurement was
accepted under the existing bounded-disappearance policy. The owned scopes recorded
no OOM or OOM kill; memory-limit pressure was handled by the existing cgroup.
After exporting compact proofs, owner 24493 exited with status zero. Its entire
disposable root and active lock are verified absent. About 3 MiB of receipts,
compressed logs and review dispositions remain in
`/home/jo/.codex/sepia-recovery/ultracode-scheduler-evidence`, including
`qualification-final.json`. Only prose describing these results and the backlog
changed after the tested snapshot; product code and tests remained identical.

No paid-provider test, installation, main advance or push is part of this lot.
R1 remains inactive and excluded. The source worktree is retained for later integration.


## Bounded delegate results and explicit recovery — 10–11 December 2026

Branch `codex/ultracode-recovery`, base signed `0b6d768`. The contract is in
`ultracode-recovery.md`: settled bounded observations, charged `team_context`
reads and explicit fresh delegation with current authority. No automatic replay,
old mailbox/claim/lease reuse or exactly-once effect guarantee is introduced.
Sol's three implementation review rounds and the parent mailbox follow-up are
recorded in `hardening-cumulative-review.md` and the compact `sol-review.json`.

Qualification retained one disposable candidate, synthetic HOME/accounts, a
read-only host, private network/PID namespace and an owned cgroup capped at
4 GiB RAM, zero swap, two CPUs and 512 tasks. Parent and independent in-unit
watchdogs kept the existing supervised 12 GiB allocated-byte ceiling, 20 GiB
free-space floor and bounded logs. These are sampled disk controls, not a hard
filesystem quota. The final source manifest contains 786 files; six immutable
runtime/capsule hashes remained equal. All 203 pinned-launcher decoy logs are empty.

Completed checks:

- Types, 154 unit files: 3,272 passes, 13 explicit skips, no failures or
  cancellations. The Go carrier and desktop packages also pass.
- 29 E2E files: 370 passes, nine launcher-inapplicable skips, no failing final
  case. This credits 20 immutable Ultracode cases, the actual strict GUI/CLI
  recovery scenario, 346 passes in the main session control and three in its
  two-file tail. The strengthened stop witness was then rerun against both
  source and the same immutable runtime. Recovery confirms current profile
  authority, fresh provenance/checkpoints and no extra coordinator model turn.
- All 29 new mutations are killed. Of 456 existing affected mutations, 455
  passed initially; the old late-stop witness needed an individual-delegate
  scenario within the original model turn. Its first extension still released
  the workflow and survived; the corrected witness passes and kills the exact
  mutation. This yields 485 unique affected kills, without a survivor exemption.
  All 6,232 active non-R1 mutation anchors are unique.
- All 48 sampled guarantee cases pass. All fourteen full families pass over
  1,045,904 candidates and 511,806 executions, with zero observed violations.
  Their 194 timeouts include twelve known nonterminating `started` cases that
  remain unjudged under the unchanged allowance. They are not positive proofs.

The main E2E control reached a resource stop during terminal scratch cleanup,
after all 21 terminal assertions passed. Its observed disk peak was 12,829,360,128
bytes (11.95 GiB); a degraded measurement lacked the required headroom. The receipt
remains failed. Completed per-file assertions and empty decoys were preserved;
only the two missing files were run afterward. The automatically started first
mutation control was frozen, checked against its source manifest and stopped to
recover space before any mutant was planted. Its client returned zero on external
stop; `affected-storage-stop.json` overrides that misleading raw success, and no
mutation is credited from it. The later `affected-existing-v2` results are used.

Cleanup of exact retired owned paths reclaimed about 4.24 GB by truncating only
large single-link regular files before paced descriptor removal. The paced cleanup
hit its deadline, leaving its holder inside the sole disposable root. Shared inputs
and all canonical runtime archives were preserved. The remaining qualification
stayed around 3.5 GiB. Resource thresholds were not relaxed and no second owner
was started. The final qualified controls recorded no owned-scope OOM or OOM kill.

Compact receipts, compressed logs, hashes and review dispositions occupy about
3.6 MiB in `/home/jo/.codex/sepia-recovery/ultracode-recovery-evidence`, including
`qualification-final.json`, `mutation-witness-closure.json` and the interrupted-run
records. Owner 57222 exited with status zero after acknowledged teardown and
descriptor-based removal of its entire disposable root, including the remaining
cleanup holder. The root and active lock are verified absent (`cleanup-final.json`).
Only prose describing these results changed after the tested source snapshot;
product code and tests remained identical.
No paid-provider test, installation, main advance or push is part of this lot.
R1 remains inactive and excluded. The source branch is retained for later integration.


## UDM durable team messages — 11 December 2026

Branch `codex/ultracode-messaging`, base `3e309df`. The delivery contract and its
limits are in `ultracode-messages.md`; source-review findings are recorded in
`hardening-cumulative-review.md`. Messages have bounded durable observations,
current parent-bound authority, explicit cancellation/resend and shared CLI/GUI
inspection. A receipt means correlated runtime acceptance, not transcript durability,
completed work or exactly-once effects. No automatic replay is introduced.

Qualification used one disposable source/build/test candidate at a time, synthetic
HOME/accounts, read-only host inputs, private network/PID namespaces and owned
cgroups capped at 4 GiB RAM, zero swap, two CPUs and 512 tasks. Parent and independent
in-unit watchdogs retained the supervised 12 GiB allocated-byte ceiling, 20 GiB
free-space floor and bounded logs. These are sampled disk controls, not filesystem
quotas. Two machine reboots required descriptor-based retirement of the exact old
copies before the next candidate; interrupted builds/families were not credited.
A third reboot was handled by adopting the same verified candidate and runtime,
without another copy. The last mutation group had complete 13/13 output and a
successful service footer but no parent receipt. A distinct reconciled receipt
retains the unknown parent-client status and records post-reboot source/mode/runtime
verification and absence of the old units; it is not an interrupted-prefix pass.

The original runtime wave covered 155 unit files and the required carrier/desktop
Go packages. An extra Go command against the language-server metadata directory
found no Go packages; it was a qualification-script error, not a product test failure.
The grep file initially passed 62 cases and exceeded its CPU bound in one case;
its isolated pass was retained, while later reproduced failures led to the focused
correction below. Types and targeted native-terminal/CLI/GUI messaging cases passed.

All 29 E2E files completed with the immutable standalone runtime: 375 passes,
nine launcher-inapplicable skips, no failing final case. The 48 sampled guarantee
cases passed across five retained original order cases, the corrected real-wrapper
case and the remaining 42 cases; their receipts are joined by name in the final
proof index. All fourteen full families also passed. The families covered 1,045,904
candidates and 511,806 executions, with no observed guarantee violation. Their
194 timeouts include twelve known nonterminating `started` cases that remain
unjudged under the unchanged allowance. Those twelve are not positive proofs.

A real timeout/watch wrapper exposed a prior joining assumption. Bash analysis now
conservatively treats that combination as returning early; the finite wrapper and
negative case retain their witnesses. The targeted control passed 835 unit cases,
types, the new mutation, the real wrapper and the then-current 6261 non-R1 anchors.
The reconstructed runtime, later full families, 42 remaining sample cases and E2E
use that correction.

The affected mutation union contains 1232 unique kills: 1161 from the initial
perimeter (including the timeout/watch correction), 28 new durable-message guards,
42 path-resolution guards for the final cost correction, and the runner guard
using the oversized background-turn witness. A recovery test now
checks the abort side effect that its earlier witness missed. No survivor is waived.
The final census finds all 6262 active non-R1 anchors at exactly one source location.
The proof aggregator reopens each group receipt and compressed log, checks hashes,
source snapshots, teardown and exact mutant names, and excludes interrupted runs.

The full families, samples and 29-file E2E wave preceded the final missing-entry
cost correction in `paths.ts`. They are not represented as executions of the rebuilt
final binary. The final delta retained the lexical path semantics and was checked
separately by the complete paths,
path-resolution, search-path, grep-tool and Bash-analysis unit files, all 42 path
mutations, the grep-cost mutation, types, and freshly built normal/strict runtimes.
The rebuilt runtime passed the Ultracode, strict delegation, permissions and
subagent E2E files. The oversized background fixture keeps its three full records,
seven turns, eight reports and 20-second mutation deadline while streaming in 64 KiB
pieces. A same-control diagnostic measured 19.97 seconds with default tiny deltas
and 8.98 seconds with larger pieces; all eleven consuming mutations were killed. Test-only recovery and bounded-collection witnesses
were also qualified separately. No threshold, cache lifetime, permission budget or
sandbox limit was raised to obtain a pass.

The final runtime build exited successfully and emitted all six artifact hashes,
but its outer monitor refused the control with ENODEV while collecting resources.
That original receipt remains failed. A separate bounded artifact verification
checks the six hashes and launcher version; runtime smokes qualify behavior.

Failures and resource stops remain in the evidence. A stopped control once returned
client status zero; the explicit failure disposition overrides it and credits no
mutations. Narrowed mutation targets retain the same named baseline and witness,
explicit test lists, ordering and deadlines; absent targets fall back to the original
panel. No interrupted mutation prefix was used as success. The original 620 Bash
mutations completed naturally, including both formerly costly brace cases.

Cleanup is the separate final step after the signed commit and compact proof export.
Only explicit final retirement and acknowledged teardown authorize descriptor-based
removal of the adopted root. The shared pinned bubblewrap binary is retained.
The final root/lock/unit checks and shared-slot release are recorded separately in
`cleanup-final.json` and the coordination log; a client exit alone does not release
the slot.

Compact hashes, compressed logs, failure dispositions, source-review records and
final proof indexes are retained under `/home/jo/.codex/sepia-recovery/` in
`ultracode-messaging-evidence`, `ultracode-messaging-resume-evidence` and
`ultracode-messaging-resume2-evidence`. No live paid-provider test, installation,
main advance or push is part of this lot. R1 remains inactive and excluded. The
source worktree remains available for later integration; UDM-NAV is separate.

## UDM-NAV — 11 December 2026

Qualified from signed UDM `79eb317` in `codex/ultracode-navigation`, under the shared
heavy lock after Claude's announced controls ended. One candidate, empty environment
and synthetic HOME/tmp, read-only host/checkout projections, private PID/network
namespaces and delegated cgroups: children use 4 GiB RAM, no swap, 2 CPUs and 512 tasks; the owner uses 512 MiB,
2 CPUs and 128 tasks. Children explicitly run nice19. The 12 GiB disk ceiling and 20 GiB free floor
are monitored, not a hard filesystem quota. Raw logs are capped at 16 MiB per control,
compact evidence at 64 MiB. Exact missing Nix toolchain inputs were restored from signed
cache.nixos.org substitutes, without building or changing versions/profiles; that
network-only preparation is distinct from the subsequent network-isolated controls.

Evidence is under
`/home/jo/.codex/sepia-recovery/ultracode-navigation-evidence`:

- `historical-red-v1`: nine named assertion-red witnesses against original/v1/v2
  variants, calibrated to reject wrong errors, skips and unrelated failures.
- `concurrent-unit-red-v1` and `concurrent-runtime-red-v1`: the two unit cases and
  real immutable CLI reproduce a prompt advancing the leaf during pending shutdown,
  leaving the selected branch detached. These expected failed receipts are retained.
- `concurrent-types-units-v1`: types and 128/128 Ultracode units pass after the fix.
- `runtime-build-v2`: types, 10/10 language tests and fresh normal/strict binaries,
  controller and three runtime archives pass. Six exact digests are retained in
  `final-runtime-hashes.txt`; product source hashes match the final census and checkout.
- `runtime-navigation-v2`: the two CLI declarations and GUI transport declaration
  pass, covering eight scenarios. The GUI concurrent case requires handled input,
  warning and no persisted user prompt. Pinned Pi entries are unreachable.
- `runtime-touched-suites-v1`: full Ultracode 25/25, GUI 25/26, subagents 24/24 and
  strict-delegation 1/1 pass. The sole GUI skip requires a child without this package,
  which the standalone launcher cannot start. No failed, canceled or todo test.
- `unit-mutations-final-v2` and `runtime-mutations-final-v2`: 101 + 4 unique affected
  mutations killed on the final product, including 22 NAV guards. Earlier two surviving
  witnesses were strengthened and rechecked; their failed control remains recorded.
- `final-anchor-census-v2`: 6,284 unique non-R1 anchors; 43 R1 mutations excluded.
- `proof-calibration-v1`: 22 cases check owner/phase linkage, named positive TAP,
  skipped/empty cases, exact artifact digests and required product hashes.

Sol's source reviews and the root's executed proofs are distinguished. The reviews
found the concurrency defect and two proof-aggregation gaps; the final product review
reported no material high/critical issue. The aggregator binds each receipt to its
owner and phase, verifies compressed-log digests, requires the named non-skipped
navigation tests and positive complete suites, reconciles 105 unique kills, and binds
six runtime digests to the successful build and exact before/after checks.
`qualification-final.json` is the compact index, not a replacement for failed receipts.

GUI navigation uses real ThreadChild pipes and public ordinary-prompt dispatch;
fixture-only slash commands are injected below its filter. This is not a GUI navigation
UI or HTTP endpoint acceptance. No paid-provider call or desktop visual check. Final
explanatory documentation may differ from the build snapshot; product source hashes
are exact across the final unit, build, runtime and mutation phases. The full standalone
wave gate remains due at coordinated integration; neither this targeted qualification
nor the previous UDM wave is claimed as that final integrated gate.

After the signed commit, only explicit owner finish and acknowledged settled teardown
authorize descriptor removal. `cleanup-final.json` records root/admission-lock removal,
exact unit inactivity, shared launcher preservation and heavy-lock availability before
Claude receives the release signal. The source worktree remains for later integration.
No main movement, installation, push or R1 activation belongs to this lot.


## Coordinated UDM/NAV and A/B/C integration

The integrated product at signed `4782c78` passes the complete standalone gate:
3,446 unit tests, 48 sampled guarantees, all 14 full families and 414 E2E tests
across all 31 E2E files. Ten launcher-inapplicable skips and twelve known unjudged
nonterminating cases are not credited as passes. The package's 34 selected checks
and native desktop's 26 scenarios/326 facts pass separately. See
[integration provenance, failures and limits](integration-udm-wave.md) for exact
receipts, hashes, review scope and the separate installed-acceptance boundary.
The earlier feature-lot entries above are historical; they are not substitutes
for the completed integrated gate. EVAL stays outside this wave; no push or R1.

## GIT2-B strict task workspaces

The [qualification report](git2b-qualification.md) records real strict CLI and
GUI checks with scripted providers and all 1,273 selected mutation detections.
The standalone evidence combines complete stages across a reboot and a failed
readiness check. It includes 3,624 unit passes, 48 sampled guarantees, 14 full
families, and 421 E2E passes with 9 exclusions. The failed observation remains
unexplained. All 6,818 catalogue entries had exactly one matching source occurrence.
Composite evidence SHA-256 is `c43441e747d2fde6cb00b9233796a15beeb6afdb59b0a38b2f1897db56172511`.
The branch has no host copy-back, automatic replay or R1 activation.
