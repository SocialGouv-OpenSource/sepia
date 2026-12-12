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
- `delivery-preinstall.json` records main's fast-forward and the validated export.
  The installed user strict entry has its own acceptance receipt. System-package
  acceptance and final cleanup receipts remain to be produced.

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

The system package still awaits the user's manual dpkg operation. Checks of the
actual `/usr/bin/sepia` and `/usr/bin/sepia-desktop` installation are not yet
credited; they follow that operation under synthetic HOME/data.

The final cleanup receipt remains to be produced. It must establish settled owned
scopes, descriptor-based scratch removal, lock release, preservation of shared
immutable inputs and retirement of completed owned worktrees. Claude's coordination
slot is still held; it is released only after those checks.

No paid-provider request or new host-bus `cgroup:auto` acceptance is claimed by
this wave. The existing dedicated systemd qualification is separate. EVAL,
automatic replay/R1 and a cross-platform isolation matrix remain outside scope.
