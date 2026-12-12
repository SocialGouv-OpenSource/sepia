# GIT1 integration qualification

Status: targeted qualification complete, 12 December 2026; global gate blocked by new GLM findings.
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

## Composed native acceptance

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

## Remaining global acceptance

The standalone gate is prepared with hashes from the attested build and the bounded
operational Taskfile overlay. Sol's read-only preparation review found no high or critical
issue: all test selections, phases, guarantee families and launcher guards remain, with
serial per-file scratch lifetimes. The build source manifest is `a9946637…`; the prepared
execution manifest is `9a236096…`. Only this report changed between them, with identical
source modes. Runtime artifact verification before and after the global gate is still due.

Claude confirmed the bounded GLM review ended at 18:30; the known unit was independently
observed inactive. Its report raises seven further findings against the LSP/provider fixes:

| Finding | Reported severity | Required disposition |
|---|---|---|
| F1: preview/apply path identity | High | Preserve the exact admitted file when delegating to the ordinary edit tool; verify the result against the same target |
| F2: semantic indexing cost | High | Bound repeated dependency resolution and avoid rebuilding unchanged policy views, while retaining live-policy invalidation |
| F3: linked dependency ancestry | Medium | Skip unsupported linked descendants consistently without aborting unrelated projections |
| F4: provider refusal classification | Medium | Recognize supported producer shapes without classifying unrelated errors as quota refusals |
| F5: interrupted final answers | Medium | Treat aborted or malformed error outcomes as stopped, never successful partial answers |
| F6: transient config read failure | Low | Ensure a transiently unavailable configuration cannot remain reusable indefinitely |
| F7: synthetic provider request terms | Low | Validate each protocol family's required fields and output budget independently |

These are reviewer findings, not new reproductions by Codex. The source review confirms
that apply passes a relative path to the edit tool and that dependency candidates and
policy views are repeatedly evaluated; Sol independently confirmed both mechanisms by
source inspection. A policy-revision cache must preserve live authority revalidation at
attestation, not merely compare the revision of configured rules. No new exploitation probe was run. The fixes belong
to Claude's reserved LSP/provider scopes; disposition and corrected commits were requested
directly in `COORDINATION.md` and the local agent mailbox. They remain open.
The global gate has **not run** and must not be reported as passed. Existing targeted green
receipts establish only their recorded assertions; they do not discharge these findings.

## Cleanup and continuation

The qualification owner is inactive with a successful exit. Its explicit finish produced
a descriptor-cleanup receipt; the disposable candidate and admission lock are absent.
The shared heavy lock was acquired and immediately released non-blockingly to verify
availability. No qual1 workload or disposable candidate remains. Claude was notified directly
in the shared coordination journal and mailbox; mailbox adoption is still unacknowledged.
The mailbox is deferred local messaging, not an automatic wake-up mechanism for another
application's stopped agent session.

The temporary peak was 7.04 GiB, below the monitored 12 GiB limit and with more than
20 GiB free. Redundant build trees were removed during qualification; final cleanup
removed the remaining roughly 4 GiB source/build/cache copy. Compact evidence was below
0.5 MiB at cleanup and remains subject to the 64 MiB retention limit. Individual raw
control output stayed within the 16 MiB ceiling. See `cleanup-confirmed.json` and the
matching control directory's `owner-cleanup.json`; the removed candidate paths are
historical provenance, not live files.

Next: receive and assess the owner's corrections, qualify affected cases and mutations,
rebuild the composed immutable runtime in one new owned candidate, then run the global
standalone gate after coordinated admission. Do not restart the retired `qual1` controller
or reuse its removed runtime artifacts. The completed clean GIT1 development worktree was removed after verifying its HEAD
is an ancestor of the integration branch; its branch and signed commits are retained.
The integration checkout remains available; no merge or installation is authorized by this report.

No live-provider test or credential access is part of these synthetic controls. Do not
advance main or update the installation on the basis of targeted qualification alone.
GIT2 remains deferred until the current integration work is finished.
