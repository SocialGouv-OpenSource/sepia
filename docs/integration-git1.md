# GIT1 integration qualification

Status: coordinated provider/LSP follow-up qualified in one uninterrupted standalone gate, 13 December 2026.
Earlier staged qualification and its original disk-guard stop are retained below as history.
Main and the installed product have not moved.
This branch combines GIT1 with Claude's reviewed provider and LSP fixes. GIT2 remains
outside this wave; automatic replay and R1 remain disabled.

## Composed changes

- GIT1 `a930585`: operator attachment and inspection of existing task directories,
  with consent, persisted observations and current read-policy checks. No Git worktree
  creation, delegate cwd change, isolated writers or undo.
- Documentation `bca9b3f`, from Claude's `8ed2b46`: previous strict CLI, headless,
  aliases, preview and provider qualification, with the shared-preflight and result-trailer
  limits made explicit. The subsequent GLM findings remain subject to this wave's checks.
- Provider `a8c522e`, from signed `6adbf4c`: classify a session stopped by its provider
  before considering successful checks; strengthen positive/tool-specific observations,
  synthetic provider terms and receipt/console handling.
- LSP `351d9a7`, from signed `c793788`: one bounded path admission, bounded config
  search, config revision invalidation, and a worker-attested withheld-config view.

## Completed checks

The GIT1 feature qualification recorded 450 unit passes, one historical devbox skip,
29 CLI/GUI/terminal end-to-end passes and 196 killed mutation entries. These are feature
checkout results; they do not establish native or standalone acceptance of this composition.

On the integration checkout, separate read-only confined controls recorded:

| Control | Result | Outside these read-only controls |
|---|---|---|
| Provider integration | Types; 98 unit passes, one environment skip; 6542 mutation anchors current | Native launcher guard, composed end-to-end suite |
| LSP integration | Types; 151 unit passes, 13 native/environment skips across 14 files; 6561 mutation anchors current | Native LSP and strict alias sessions |

Each control attested unchanged source hashes and modes, stopped child scopes, and
completed descriptor-based cleanup. Compact receipts live under
`/home/jo/.codex/sepia-recovery/integration-git1-{provider1,lsp1}-evidence`;
cleanup receipts are in the matching `-control` directories.
Claude separately reported 36 provider and 143 LSP mutations killed on the source lots.
Those results are not a composed-runtime mutation pass.

Sol reviewed the new native GIT1 test without execution. Its medium observation-order
finding was corrected: the test now captures the transcript synchronously when the success
notification is first processed. This observes persistence at receipt, not ordering at the
worker's emission under every possible schedule.

## First composed native acceptance (qual1)

The fresh normal and strict builds passed. The native GIT1 test is signed as `901663e`.
It passed without skips, then failed on the exact missing-journal assertion with the
existing persistence mutation rebuilt into a new immutable capsule. Restoring the payload
source and transform table made the same test pass again. The mutant tar member was
checked against the altered source; all six original runtime artifacts stayed unchanged.
This re-exercises an existing catalogue mutation and adds no unique mutation count.

The composed integration control passed 52 tests without skips: 14 native LSP service
cases, one strict TypeScript alias scenario, four public strict CLI/GUI/catalog/result
scenarios and all 33 provider-fault scenarios. Two top-level Go language-owner tests also
passed. These are control-local counts, not a sum of distinct tests across earlier runs.

The affected pass killed 377 source mutation entries and one standalone launcher entry.
These 378 entries cover 375 distinct file/find/replace injections; three pairs exercise
the same injection through different test routes (provider stream cut, workspace consent
and workspace GUI routing).
The 830 frozen source files and their modes were restored; each child scope was attested
stopped. Sol checked the source/proof links and found no high or critical issue. Sol did
not run separate probes. Receipts and compressed logs are in
`/home/jo/.codex/sepia-recovery/integration-git1-qual1-evidence`, indexed by
`targeted-qualification.json`.

## Review findings and LSP correction

Claude's bounded GLM review ended at 18:30 and reported seven findings. Jo then explicitly
allowed Codex to take over LSP corrections while Claude was unreachable. The takeover was
announced at 18:43 in the shared coordination journal and local mailbox. Claude's branches
were not modified. The correction is signed as `525a612` on `codex/integration-git1`.

| Finding | Reported severity | Disposition in this branch |
|---|---|---|
| F1: preview/apply path identity | High | Delegate the qualified absolute path to the ordinary edit tool; retain relative presentation and permissions |
| F2: semantic indexing cost | High | Memoize candidates and prefixes, bound projection and catalogue-step work, dispatch only planned shards, and yield between roots and result members |
| F3: linked dependency ancestry | Medium | Inspect prefixes before descendants, distinguish omitted symbolic links from ordinary directories, and invalidate when the prefix changes |
| F4: provider refusal classification | Medium | Remains with Claude's separate provider correction lot |
| F5: interrupted final answers | Medium | Remains with Claude's separate provider correction lot |
| F6: transient config read failure | Low | A held configuration prevents reusable projection until an explicit refresh can read it |
| F7: synthetic provider request terms | Low | Remains with Claude's separate provider correction lot |

A projection refuses when its dependency budget is exhausted instead of publishing a
partial relative graph. A catalogue step dispatches at most two planned native shards
and retains unprocessed roots for continuation. Worker read views can survive continuation,
but their live masks and withheld bits are recomputed before and after each host
attestation, even when configured rules have the same revision. Missing Go subpackages
remain unresolved without aborting unrelated sources. See `docs/confined-lsp.md` for bounds.

Qualification recorded types, 167 broad LSP passes with 13 native/environment skips,
a dedicated post-query yield witness, and 49 final path/index/alias regressions after the cancellation adjustment. All 113
affected mutation entries represent distinct injections and were killed on the final
source manifest. The earlier 112/113 result remains retained: its redundant cancellation
witness was reanchored to the effective shared prefix guard. Source hashes and modes were
restored after mutation. Sol's read-only source/proof review reported no remaining high
or critical issue in this correction scope.

The dense host fixture used a simulated native provider. For 16/32/64 files it observed
73/281/1507 ms total and 4/7/85 ms maximum event-loop turns. These are measurements of the
fixture, not hard latency guarantees or native monorepo benchmarks.

## Post-correction native qualification (qual2)

The new immutable normal and strict runtimes were built from 830 frozen files, with
source manifest `3bf4f0f076ad8ba0d80313f1a54302b6803328028d8bfd39477d420634fe14f0`.
All six runtime artifacts have freshly computed hashes; no deleted qual1 artifact was reused.
The build passed in 123 seconds. Intermediate unpacked build trees were removed through
the owned descriptor-based cleanup before native qualification.

The initial native LSP attempt remains **failed: 13/14, no skip**. The Go navigation,
symbols and diagnostics case reported a native-owner closure refusal after its LSP
response and shutdown acknowledgement. Its exact action and exit code were not captured.
The cause remains unknown; neither host load nor gopls is established as the cause.
No product code, assertion, resource ceiling or cleanup requirement was relaxed.

A bounded diagnostic then passed all six Go actions and their original assertions.
One repeat of the original Go test passed, followed by the previously unexecuted suites:
two Go language-owner tests, one strict alias scenario, four public strict CLI/GUI,
catalogue and result scenarios, and 33 provider-fault scenarios. The GIT1 immutable
persistence witness also passed on the new runtime. These are assertions covered across
retained stages, not one uninterrupted native-suite pass; the six diagnostic actions
and repeated Go case must not be added as distinct product-test coverage.

The failed first attempt checked the six artifact hashes before its tests; its after-check
did not run and it did not rehash the extracted LSP input. The diagnostic, remaining-suite
and GIT1 controls subsequently verified all six artifacts and all 28,958 extracted LSP
entries, including modes, before and after execution. Each controlled process scope settled
and each source/mode manifest stayed unchanged. Sol independently reviewed these links
without probes. Receipts, compressed logs and the `native-qualification.json` index live
under `/home/jo/.codex/sepia-recovery/integration-git1-qual2-evidence`.

## Global gate and coordination

All phases are qualified on the frozen `525a612` tree **across retained stages**. The first
`standalone-global-v1` control remains stopped with status 75 after 14,248 seconds;
it is not an uninterrupted global pass. Its disk sampler lost sufficient headroom while
the terminal file's temporary stores were being removed. No assertion failure was reported.
Its sources and modes were unchanged and its process scope was attested stopped.

The completed prefix includes types, carrier and desktop Go tests, **3,514 unit passes
and one historical devbox skip**, all **48 sampled guarantees**, all **14 full families**,
and 27 complete E2E files (366 passes, nine skips). The terminal file printed 23 successful
assertions, but its scratch wrapper did not finish, so those assertions were not credited
until repeated. Before starting another wrapper, the original outer decoy journal was
attested empty through descriptors after the stopped scope; no command arguments were printed.

Only synthetic data under the owned temporary directory was retired. Large regular files
with a single link were truncated through held descriptors while their names stayed stable;
a complete allocation measurement then confirmed the existing 9 GiB degraded-measurement
headroom before descriptor-based removal. No disk guard, resource ceiling, test assertion,
product source or timeout was relaxed. The cleanup control passed and confirmed an empty tmp.

The remainder then passed in 278 seconds: twelve terminal groups, 27 Ultracode groups,
and the complete web and written-operand files, each with a separate scratch lifetime.
These 41 segments passed **53 distinct tests** without skips. The final index verifies
both wrapper completion and the exact passed titles per group; an empty selection or a
file-level placeholder cannot satisfy it. The original terminal assertions are not counted
twice. All 31 E2E files are covered: **419 passes, nine skips, no failure or cancellation**.
The nine skips are documented standalone exclusions: offline behavior already enforced by
the launcher, a package already carried by it, or a second package/store that it refuses.

The operational Taskfile retains every phase and full family, with serial file lifetimes
and verification of the already-built six artifacts. The remainder changes only test
lifetime grouping and uses a separate outer standalone decoy. All six artifacts, the
canonical Taskfile, operational overlay and 28,958 extracted LSP entries and modes were
verified before the original control and again before and after the remainder. Both
outer decoy journals are empty. All controls attest unchanged source and mode manifests.
Sol checked the receipts, compressed logs, exact titles and artifact links without probes;
no material discrepancy remains in this qualification scope.

Every full family reported zero violations in the observations it judged:

| Family | Generated lines | Runner `passed` count | Reported timeouts | Unjudged |
|---|---:|---:|---:|---:|
| options | 421,744 | 182,391 | 150 | 0 |
| pairs | 81,118 | 77,975 | 30 | 0 |
| spellings | 4,000 | 533 | 0 | 0 |
| globs | 6,480 | 2,211 | 0 | 0 |
| operators | 16,224 | 2,992 | 0 | 0 |
| pieces | 20,000 | 2,366 | 0 | 0 |
| files | 9,344 | 1,588 | 0 | 0 |
| copies | 22,848 | 13,914 | 0 | 0 |
| denied | 239,670 | 50,240 | 2 | 0 |
| git | 178,337 | 143,357 | 21 | 0 |
| discovery | 2,432 | 430 | 0 | 0 |
| started | 15,701 | 10,213 | 12 | 12 |
| keys | 20,956 | 17,839 | 0 | 0 |
| tools | 7,050 | 5,757 | 0 | 0 |

The runner counter above is not uniformly a shell-execution count: `discovery` counts
agreement checks between the engine and Git, while `tools` counts tool calls. The 215
reported timeout entries include twelve unjudged cases; they do not enumerate every
expiration and retry, nor establish normal command termination. For example, `options` judges the available trace after a deadline and reports
no unjudged cases. `started` retains twelve known cases as unjudged after their initial
attempt and longer retry did not finish, within its existing threshold. They remain
unjudged in the evidence. The `keys` family also reports 32 parameterized configuration
keys instantiated under its synthetic `sample` name; arbitrary names are not implied.

The child controls kept the same two-CPU, 4 GiB, no-swap and 512-task limits. Memory-cap
pressure was recorded, with no OOM or OOM-kill event recorded in the samples. The largest
recorded allocation was 11,456,278,528 bytes; the subsequent degraded measurement caused
the preventive stop, so this is not a claim of a hard filesystem quota or an absolute
transient peak. The remainder's recorded allocation peak was 6,822,707,200 bytes. The
free-space floor and monitored 12 GiB ceiling were not relaxed.

Proofs are indexed by `global-prefix.json`, `global-qualification.json`,
`global-sol-review.json` and `final-export.json` in the qual2 evidence directory.
The original failed receipt and all compressed logs remain retained.

Claude reported at 19:35 that his light checks were complete and only his mutation passes
were waiting on the shared heavy lock. Codex acknowledged at 19:36 and retained that lock
continuously for the gate. At 22:21 Claude adopted the local mailbox, suspended his
uncommitted overlapping `fix2-lsp` lot and withdrew its 122 queued mutations. He confirmed
that `525a612` is the reference for F1/F2/F3/F6 and no light probe was running during the
gate. At 22:21 only his 53 provider mutations remained queued. Claude subsequently
reported that pass complete and his lock released, outside this qualification; this
report does not independently credit his provider results.

The provider findings F4/F5/F7 remain outside this correction. Claude's separate corrections
were not imported or qualified on `525a612`; passing synthetic scenarios cannot discharge
those known findings. A separate bounded GLM review and LSP probes are agreed after release,
with the existing single-copy, confinement and resource constraints. That later review
is not credited here. Projection refusal at the documented budget is deliberate; no
measured legitimate-project failure has yet established a need to change that bound.

## Earlier owner cleanup (qual1)

The qualification owner is inactive with a successful exit. Its explicit finish produced
a descriptor-cleanup receipt; the disposable candidate and admission lock are absent.
The shared heavy lock was acquired and immediately released non-blockingly to verify
availability. No qual1 workload or disposable candidate remains. Claude was notified directly
in the shared coordination journal and mailbox; mailbox adoption was not yet acknowledged
at that cleanup. Claude explicitly adopted it later, at 22:21.
The mailbox is deferred local messaging, not an automatic wake-up mechanism for another
application's stopped agent session.

The temporary peak was 7.04 GiB, below the monitored 12 GiB limit and with more than
20 GiB free. Redundant build trees were removed during qualification; final cleanup
removed the remaining roughly 4 GiB source/build/cache copy. Compact evidence was below
0.5 MiB at cleanup and remains subject to the 64 MiB retention limit. Individual raw
control output stayed within the 16 MiB ceiling. See `cleanup-confirmed.json` and the
matching control directory's `owner-cleanup.json`; the removed candidate paths are
historical provenance, not live files.

## Qual2 cleanup and continuation — 12 December 2026

The qual2 owner is inactive with a successful exit. Its explicit finish produced the
separate descriptor-cleanup receipt; `run-pSy1HS` and the admission lock are absent.
The shared heavy lock was released by this owner, without probing or claiming global
availability because Claude had a provider pass queued. Release was published directly
in the shared coordination journal and adopted mailbox at 23:51 on 12 December.

About 4.1 MB of compact evidence remains, below the 64 MiB retention limit; the largest
raw control output was 599,621 bytes, below 16 MiB. The roughly 3.9 GiB disposable copy
remaining after the tests was removed. Source/build/cache data under that owned root
is gone; shared inputs and Claude's worktrees were preserved. `cleanup-confirmed.json`
and the control directory's `owner-cleanup.json` attest cleanup separately from tests.

The integration checkout remains unmerged. The completed GIT1 feature worktree was
removed earlier after verifying its signed HEAD was integrated. The complementary
provider/GLM work remains Claude's separate next lot, not part of this qualification.

No live-provider test or credential access is part of these synthetic controls. Main and
the installation remain unchanged; no push, automatic replay or R1 activation is allowed.
GIT2 stays deferred until this integration work is finished.

## Coordinated provider and LSP follow-up — 13 December 2026

The provider corrections are integrated as signed `e8f4212`, combining Claude's signed
`f64d769`, `40df8f1`, `ebfb5ff` and `977a78b` without changing their ten final files.
F5 binds each scenario to its explicit session id and canonical project, requires a
unique valid saved journal and rejects unfinished final answers before judging checks.
F4 carries the saved API provenance and reads only refusal forms supported by that
pinned producer. F7 checks the minimum envelope for each synthetic API, including an
explicit Responses message, and holds output-ceiling field priority.

Sol's review shaped two additional provider corrections after the first composition:
Codex raw error bodies cannot inherit arbitrary numeric status readings; explicit
Responses message items need role and content. The subsequent bounded review corrected
Completions prefix dispatch and inherited-property API lookup. A remaining ambiguity is
explicit: a Codex raw 400 body containing exactly a canonical usage/auth phrase can be
classified blocked rather than failed. This never establishes a held result. Structured
provider error provenance is still needed to eliminate that heuristic; undocumented or
ambiguous forms otherwise stay conservatively failed. No live provider call was made.

The preceding signed LSP correction `99c01ed` fixes distinct-probe accounting, restores
independent relative/alias budgets, handles ordinary Go files as missing candidates,
and bounds persisted catalogue restore work with cancellation and policy revalidation.
The confined regression control reproduced eight failures and one existing positive;
77 distinct affected mutations were covered across 75 + 2 retained stages. The two resumed
witnesses changed without another product change.

Claude's bounded3 review then identified an older LSP defect: a relative import of an
existing non-source asset could refuse a projection and the whole catalogue. Signed
`8467991` filters such candidates before admission while preserving relative probe
charging, source fallbacks, current permissions and invalidation. The source regressions
failed first; the old immutable runtime also failed the changed strict catalogue case.
CSS/JSON assets are now included in both native persistence and strict public-launch
acceptance. Oversized roots still refuse the complete catalogue deliberately; bounded,
explicitly partial catalogue behaviour remains future work, not an implicit omission.

Focused qualification used one disposable source/build/test candidate under the shared
heavy lock. Types and 243 tests passed in the focused provider control, including the
shared `named-code` and `pi-under-test` files, with one development-environment skip;
140 LSP tests passed in the first source-only control with 12 native-fixture skips, and
27 additional LSP/catalogue tests passed with one absent Pyright-archive fixture skip.
The alias witness file subsequently passed 11 cases. Each of the 6658 mutation catalogue
entries matches exactly one source occurrence; entries can share an anchor.
Provider 106 named mutation entries were killed for 105 distinct injections; two entries cover the
same cut-tool-call injection. SourceIndex 41 distinct injections are covered across 40 + 1:
the first survivor and a later invalid 316-import witness are retained. The invalid
witness failed before any mutation; its 158-import/two-target replacement preserves the
existing 256-import limit. No product code changed between those mutation stages.

The superseded runtime was verified, retired by descriptors and replaced in the same
candidate. The replacement build passed in 330.551 s; redundant intermediates were removed
before acceptance. The final 831-file source manifest is
`95e3ce164d3cd85c0881dd0843067f67fcef50d132641ca698f8e39e89c7932f`, with modes
`e8fcf78816d3228ba4690349456994ab7aa1e797f01903d07888a02235133e7d`.
Fresh native acceptance passed 14 LSP cases, two Go TypeScript fixtures, one strict-alias
case and four public CLI/GUI cases. The full provider E2E file passed 33 cases without
skips, and the standalone launcher mutation was killed. Six rebuilt artifacts and
28,958 extracted LSP entries were checked before/after each control. The Go TypeScript
fixtures use a separately shared read-only server fixture. Sol independently checked
these receipts, compressed logs and hashes; no material discrepancy remained.

Claude explicitly confirmed the bounded3 unit inactive at 10:00:32, with no remaining
probe, queue, qualification copy or heavy lock. The review was stopped at its announced
deadline before its final report; the incrementally written `findings.txt` is retained.
No claim is made that the reviewer completed every planned attack. The F1 asset defect
was reproduced by Claude and corrected before the gate. The low F2/F3/F3b observations
come from the reviewer's evidence and were not separately replayed by Claude or Sol.
Sol checked their source-level disposition without new probes:

- F2: the I/O/distinct-probe counter does not account for all synchronous cache-hit CPU.
  Projection input sizes still bound these visits. The reported roughly 166 ms is one
  reviewer measurement, not a latency contract. A proposed `1 << 20` visit counter exceeds
  the current structural bound; a meaningful scheduling/latency contract needs its own
  qualification rather than a redundant guard.
- F3/F3b: some filesystem errors retain raw details internally. The host channel uses
  fixed error codes, the tool gives a generic refusal and failed validation publishes no
  partial generation. Normalizing internal diagnostics is deferred; treating `EACCES` as
  absence or silently omitting roots would change the contract.
- Provider: no further finding was written, but the strict-broker refusal-classification
  experiment was unfinished when stopped, with its test path reporting an exited agent.
  This is an open qualification question, not a reproduced defect or a cleanliness result.
  The documented live-session harness currently follows `bin/pi`.

The final standalone gate passed in one uninterrupted control, in 16,099.928 s:
types, carrier and desktop Go tests, **3,557 unit passes and one historical Devbox skip**,
**48/48 sampled guarantees**, all **14 full families**, and **419 E2E passes with nine
known standalone exclusions**. No assertion failed or was cancelled. All 31 E2E files
are covered by 68 reporter blocks, including 39 separate terminal/Ultracode groups. Their
exact nonempty title unions and wrapper completion were verified. These are counts of
this global control; they must not be added to the earlier focused runs as unique coverage.

The operational Taskfile keeps all phases and assertions, runs files serially, and splits
the terminal and Ultracode files into their existing top-level groups to retire temporary
stores between groups. The canonical Taskfile is unchanged. The final six rebuilt artifacts,
28,958 extracted LSP entries and modes, overlay and group driver/plan were verified before
and after the gate. The source and mode manifests stayed unchanged. The outer standalone
decoy journal was descriptor-checked empty after the process scope settled.

Every full family reported zero violations among the observations it judged:

| Family | Generated lines | Runner `passed` count | Reported timeouts | Unjudged |
|---|---:|---:|---:|---:|
| options | 421,744 | 182,391 | 150 | 0 |
| pairs | 81,118 | 77,975 | 30 | 0 |
| spellings | 4,000 | 533 | 0 | 0 |
| globs | 6,480 | 2,211 | 0 | 0 |
| operators | 16,224 | 2,992 | 0 | 0 |
| pieces | 20,000 | 2,366 | 0 | 0 |
| files | 9,344 | 1,588 | 0 | 0 |
| copies | 22,848 | 13,914 | 0 | 0 |
| denied | 239,670 | 50,240 | 1 | 0 |
| git | 178,337 | 143,357 | 25 | 0 |
| discovery | 2,432 | 430 | 0 | 0 |
| started | 15,701 | 10,213 | 12 | 12 |
| keys | 20,956 | 17,839 | 0 | 0 |
| tools | 7,050 | 5,757 | 0 | 0 |

There are 218 reported timeout entries, including the 12 known unjudged `started` cases.
The runner's `passed` field is not uniformly a shell-execution count: `discovery` measures
engine/Git agreement, and `tools` counts tool calls. A timeout can leave a trace that the
runner judges; these counters do not establish normal termination or enumerate every
expiration/retry. The twelve unjudged observations remain unjudged under the unchanged
threshold. Parameterized configuration keys are instantiated under the synthetic `sample`
name; arbitrary names are not implied. The nine E2E skips remain the known standalone
exclusions, not additional successful scenarios.

The global gate retained its synthetic HOME/data, isolated network/PID namespace, read-only
host checkout mount and one owned writable test/build candidate and scratch. The candidate's
source bytes and modes were checked unchanged. The two-CPU quota, 4 GiB memory limit,
no swap, 512-task ceiling and nice 19 were unchanged. The gate's sampled disk peak was 8,187,768,832 bytes
(7.63 GiB), with at least 91,374,813,184 bytes free in its samples.
The monitored 12 GiB storage ceiling and 20 GiB free-space floor were unchanged; this is
not a hard filesystem quota or a claim about an unsampled transient peak. Memory-cap
pressure was recorded; sampled OOM and OOM-kill counters remained zero. The measured
memory peak was 4,294,983,680 bytes.

The source commit is signed `e8f4212`, with the preceding signed LSP fixes `8467991` and
`99c01ed`. `source-commit-binding.json` binds all 831 source blobs and Git executable bits;
full filesystem modes are bound separately. The global receipt and
`global-qualification.json` link the final runtime build, source manifests, exact gate
recipe, log hash, counters and stopped scope. No live provider call was made.

Sol independently recalculated the global evidence links and counts, then checked the
resource samples and the empty decoy through descriptors. No material discrepancy remained.
The first export stopped before requesting cleanup: it read the preparation template of
the group driver, whose bytes differ by one trailing newline from the qualified file.
The exporter now reads the exact driver and plan used by the gate, retaining the original
expected hashes. Sol reviewed that correction; the gate was not rerun or reinterpreted.
The failed export record and both script versions remain retained.

After compact export and an explicit finish request, the owner completed descriptor-based
cleanup. Its unit is inactive/dead with a successful exit. The candidate `run-oKNiWA` and
the admission lock are absent; `cleanup-safe.json`, `owner-cleanup.json` and
`cleanup-confirmed.json` link those observations separately from the tests. The last
recorded owned allocation was 4,243,849,216 bytes (about
3.95 GiB); that candidate is gone. Shared inputs and Claude's worktrees were preserved.
About 7.46 MiB of compact evidence remains, below 64 MiB. The largest raw control
output was 718,915 bytes, below 16 MiB. Receipts, compressed logs,
manifest hashes and the exact gate scripts are retained under
`/home/jo/.codex/sepia-recovery/integration-provider-global4-evidence`.

Release was signalled directly to Claude in the adopted mailbox and `COORDINATION.md`
at 14:38 on 13 December. The heavy lock was not probed after release. This is the end
of this owner's reservation, not an assertion that no peer can subsequently use the slot.
The integration checkout remains on `codex/integration-git1`, unmerged. Main and the
installed product remain unchanged; no push, automatic replay or R1 activation occurred.
GIT2 remains deferred. The report-only commit follows the tested source commit.
