# Coordinated UDM/NAV integration

The integrated product is signed commit `4782c78`, fast-forwarded from main
`3e309df`. The nine product/harness commits through that revision have valid
signatures by devthejo; delivery explanations follow separately. This wave
combines durable team messages, branch-navigation recovery, provider fault
qualification (C), strict CLI diagnostics and headless results (A), and bounded
TypeScript aliases with reviewable LSP edits (B). Claude's EVAL work is excluded
from this wave. Nothing was pushed and R1 remains inactive.

## Qualification

The standalone gate used one disposable candidate, synthetic HOME/data, an empty
initial environment, read-only host inputs, private process/network namespaces
and loopback-only test services. The child limits remained 4 GiB, no swap,
two CPUs and 512 tasks; the owner had 512 MiB and 128 tasks. A watchdog monitored
12 GiB of allocated scratch and a 20 GiB free-space floor. The successful gate
peaked at 10.761 GiB of scratch with at least 89.712 GiB free. No root-cgroup OOM
event was observed in that control. Sampling is not a filesystem quota.

| Control | Result |
| --- | --- |
| Types, carrier Go, desktop core | Passed |
| Unit suite | 3,446 passed; one launcher-inapplicable skip; 165 files |
| Sampled guarantees | 48 passed |
| Complete guarantees | All 14 families passed, no observed violation |
| End-to-end suite | 414 passed; nine launcher-inapplicable skips; all 31 files |
| Native integration | 21 passes, including 14 real TypeScript/Python/Go cases with no skip |
| Affected mutations | 481 distinct guards: 330 unit, 135 Go, 16 runtime |
| Added lifetime guards | Five distinct guards killed; repeated tools runs count once |
| Debian package | 34 selected tests passed |
| Native desktop | 26 scenarios, 326 facts passed |
| Installed CLI/GUI/strict/LSP acceptance | 47 passed; no failure, skip, cancellation or todo |
| Installed desktop startup | Scenario 1, 44 facts passed using an exact copy of the installed binary |

The full standalone gate `standalone-global-v7` completed in 16,037.631 seconds.
Its unit and E2E skips cover behavior that cannot occur when the launcher carries
the package; they are not credited as passes. The full families recorded 210
initial timeouts. Twelve known nonterminating `started` cases remained unjudged,
within the pre-existing explicit allowance. No claim is made about those cases.
The two package tests that inventory host-installed packages were excluded under
the host-inventory restriction; their absence is distinct from a passing test.

The pinned Pi executable entries were replaced by decoys during standalone
qualification. All six runtime digests and 28,956 entries of the read-only LSP
runtime were verified before and after the gate. The operational Taskfile overlay
kept every phase, test file, generated case and threshold; unit/sample/E2E files
ran serially with one existing scratch lifetime per file. The separately built
runtime was verified instead of rebuilt for each gate attempt.

## Provenance and review

Compact local receipts are under
`/home/jo/.codex/sepia-recovery/integration-udm-wave-resume1-evidence`.
The earlier C/A prefix evidence remains in `integration-udm-wave-evidence`.

- `standalone-global-v7-receipt.json` and `standalone-global-v7-summary.json`
  establish the completed gate, stopped scope and unchanged sources.
- `build-binding.json`, `runtime-hashes.txt` and
  `lifetime-build-source-disposition-v6.json` describe the frozen build and its
  source differences. The v6 disposition is historical, not proof of a passed gate.
- `mutation-qualification.json` establishes the 481 distinct affected guards;
  its earlier pending-gate field is historical. The final gate is established by
  the v7 receipt, not by that field.
- `guarantee-lifetime-sol-review.json`, `tools-census-fix-disposition.json` and
  `integration-gate-package-sol-review.json` separate Sol's source/evidence reviews
  from the owner's executed controls.
- `desktop-package-build-v1`, `package-validation-v1` and `native-desktop-v1`
  have separate successful receipts with unchanged sources and stopped scopes.
- `delivery-preinstall.json` records main's fast-forward and the validated export;
  its pending-installation fields are historical. The installed user strict entry
  also has its earlier separate acceptance receipt.
- `installed-integration-v1-receipt.json` and its summary establish the completed
  system-package acceptance, stopped scope and unchanged sources. The three
  installed binary hashes match the qualified artifacts before and after the run.
  `cleanup-final.json` and `worktree-export-cleanup.json` establish the later
  cleanup separately from this acceptance.

The runtime build source manifest is
`8d1509418f5a1cb51fadcde012d96104ea434acfdd5d24ba8ed2e3e1861fc370`;
the gate source manifest is
`3adcd34e1b7ebce91c63b3eb2b23bc96f6533882713e41a66aadc29cbd3e18f5`.
Their eight differing files are documentation and test harness/fixture files.
Product bytes did not change after the runtime build. Subsequent delivery
explanations in Markdown are not part of the carried runtime.

Sol reported no high or critical issue in the bounded final gate/package proof
review. It independently checked small manifests, receipt/log digests, counts,
skip reasons and provenance; it ran no tests and did not hash the large binaries.
Product and cross-lot source reviews, including the headless correction, are
recorded separately. This is not a review of every repository file or platform.

## Retained failures and corrections

Every failed receipt is retained:

- v1 exceeded the existing grep CPU threshold; unchanged isolated and full-file
  rechecks passed. The cause of the variation is not established.
- v2 exposed a fast-reader synchronization problem in the GUI saturation fixture.
  The corrected fixture retains all 100,000 cycles, the paused slow reader and
  the product's 16 MB threshold; its 160 MB mutant is killed.
- v3 exposed a store fixture missing the session API's `getLeafId`; an empty
  branch now returns null. Store tests and the existing shutdown guard pass.
- v4 reached the 4 GiB cap while the guarantee observer retained every trace in
  tmpfs. Traces are now released after analysis, and each unchanged tools batch
  releases its private temporary world after its oracle exits. Error and timeout
  paths are tested. No trace is truncated and no quota was increased.
- v5 caught the new fixture's default process-module import. Named imports and
  isolated module mocks preserve the existing launch census and real witness.
- v6 retained a native LSP snapshot after a deadline. One unchanged isolated
  recheck passed; the cause remains unestablished. Load declined before v7, whose
  native checks passed. This is not credited as a product defect fixed.

## Local installation

The validated package is `sepia-code_0.1.0-5_amd64.deb`, SHA-256
`f3833af2cc3ce49a45294f01e49e58df4a6be4ed530f60333d71cb4ae03081d5`.
The regular entry remains `/usr/bin/sepia`; strict mode has the separate
`~/.local/bin/sepia-strict` entry. Strict mode still needs explicit configuration.

The installed strict entry matches the qualified binary byte for byte. Its four
public-launcher acceptance tests pass: CLI/GUI and session resume, semantic
catalogue resume, pre-bootstrap diagnostics, and headless status. The separate
`installed-strict-v1` receipt records those checks.

The user completed the manual dpkg installation. Acceptance of the installed
binaries completed in 599.91 seconds under synthetic HOME/data and the existing
confinement: 25 Ultracode tests, six selected terminal tests, 11 GUI tests,
four strict public-launcher tests and one strict LSP alias test passed. The
terminal selection was `Ultracode|Scheduler|Recovery|Durable|Navigation`; this is
not a claim that the full terminal suite was repeated after installation.

The CLI/GUI checks use `/usr/bin/sepia`; the strict checks use the installed
`~/.local/bin/sepia-strict`. The desktop smoke test executes an exact copy of
`/usr/bin/sepia-desktop` in its private display environment, with the smoke
wrapper delegating to `/usr/bin/sepia`. Only scenario 1 (44 facts) was repeated
after installation; the earlier 26-scenario qualification remains separate.
All three installed binary hashes were checked again after acceptance and
still match the qualified artifacts. No user session or personal data store
was used for these tests.

Cleanup is complete. `cleanup-final.json` records settled owned scopes, the
successful inactive owner unit, descriptor-based removal of the candidate and
its admission lock, and preservation of the shared Node/bubblewrap inputs.
`worktree-export-cleanup.json` records removal of the three clean, integrated
UDM/NAV/integration worktrees and this delivery's disposable package export;
branch references, Claude's worktrees and user files were retained. The owner's
heavy lock was released and the coordination file explicitly notified Claude.
The retained evidence for this resumed integration occupies about 6.72 MiB;
no disposable source/build/test candidate remains.

No paid-provider request or new host-bus `cgroup:auto` acceptance is claimed by
this wave. The existing dedicated systemd qualification is separate. EVAL,
automatic replay/R1 and a cross-platform isolation matrix remain outside scope.
