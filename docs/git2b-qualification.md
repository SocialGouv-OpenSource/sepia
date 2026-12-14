# GIT2-B qualification

On `codex/git2b`, a strict session can launch a ready Ultracode task in a private
workspace, inspect its outcome, archive the workspace and explicitly delete the archive.
The [task contract](task-workspaces.md) describes the supported actions and limits.
The installed main revision `23646de` predates this feature.

## Result

The standalone checks completed in separate stages. A host reboot interrupted the
third attempt after two census corrections. A later interactive startup
check timed out and then passed unchanged in isolation. Both events remain in the
evidence. There was no uninterrupted global pass.

| Check | Result |
| --- | --- |
| Type checking and Go | Type checking passed, 18 carrier and nine desktop packages passed |
| Unit suite | 3,624 passed, one Devbox skip, 181 files |
| Sampled guarantees | 48 passed |
| Full guarantees | 14 families, no observed violation, 210 timeouts including 12 known unjudged cases |
| Standalone sessions | 421 passed, 9 skipped, 33 files across 70 separate scratch lifetimes |
| Selected mutations | 1,273 detections, each with its named failing test |
| Mutation catalogue | 6,818 distinct entries, one source occurrence per entry |

The nine E2E skips cover launcher conditions that the standalone runtime
cannot reproduce. Six require a second package or store, two assume a child
or session without bundled package behavior, and one needs the offline switch
to be absent. The skip count excludes the superseded run of index 1.

A task worker may read, edit and write the selected projection. The pool supports
one live worker and eight retained admissions within 2 GiB of memory, no swap,
256 processes or threads and two CPUs. The lead has its own budget. No shell,
search, LSP, nested delegation, task-to-task messaging or concurrent dispatch is
available inside an isolated worker yet. Files stay private. The next step is
review and explicit application with conflict detection. R1 remains off.

## Qualification method and retained evidence

The standalone checks start with a clean environment, synthetic home/data/tmp, read-only
host inputs, private PID and network namespaces with loopback only, and a
2-CPU / 4-GiB / no-swap / 512-task budget. An independent watchdog samples allocated
bytes on a five-second loop against a 12-GiB ceiling and 20-GiB free-space floor.
Sampling can miss transient peaks. Each active run holds the shared heavy lock
and uses the only disposable qualification copy. Raw logs are capped at 16 MiB per
control and retained lot evidence at 64 MiB.

Compact evidence is under `~/.codex/sepia-recovery/git2b1-evidence/`,
`git2b2-evidence/` and `git2b3-evidence/`. Each of the 1,273 selected mutations
has a verified source target and a named failing test. Failed attempts remain
visible in the evidence.

The final runtime build and two real native CLI/GUI tests passed with scripted
providers, including pending-approval cancellation, native cleanup, durable
publication/archive and a GUI-created transcript inspected by the strict task CLI.
Two public embedded-host mutations and two performance guards also passed.
Performance-sensitive controls required three recent quiet load samples first.
No live provider, paid account, Debian package or installation is qualified here.

The tested source manifest before final explanatory documentation is
`a7ac965b1604711a3861389a874ea8b4b1fb3096c8425bf83249f34ece261186` (877 files),
with modes manifest
`f4a94793e567e1a10b72c2841be1516c4005d62a3ed5c34e83070e9791c2bc2d`.
Only two census tests differ from the runtime build’s source manifest.
Production inputs, mutation targets, six runtime artifacts and the 28,971-entry
read-only LSP manifest remain identical.

## Failed and interrupted gate attempts

- Global v1 failed because the dialogue census omitted two internal task RPC
  transports. Human questions already passed through `ask`. Adding the two exact
  expressions made all 98 tests in that file pass.
- Global v2 failed on the launcher census. A tracked GIT2-A fixture builds a
  synthetic worker at `pkg/bin/pi` without launching Pi. Adding its exact entry
  brought the combined result to 138 passes and one expected Devbox skip.
  Neither correction changed production sources.
- Global v3 was interrupted by a host reboot around 11:40 Europe/Paris on
  December 14. Its complete prefix contains type checking, 18 carrier and nine
  desktop Go packages, 3,624 unit passes with one expected Devbox skip, and 48/48
  sampled guarantees. No complete full family or E2E is credited to it. The client
  printed a misleading success after the bus reset. We excluded this message.
- The first post-reboot remainder failed with status 201 after 10,638.869 seconds.
  All 14 full families completed without observed violations, retaining 210
  timeouts and the 12 known unjudged `started` cases. E2E index zero passed all
  seven tests. Index one passed 13 tests, skipped one expected standalone-only case
  and failed its 12-second interactive readiness check. The observer refused to
  report a network count because startup was incomplete. Its failed TAP, receipt
  and results remain available. The cause remains unknown.
- The entire unchanged index-one egress file passed alone after fresh quiet
  admission. It recorded 14 passes and the same expected skip in 159.173 seconds. Sources and
  runtime were unchanged and its scope stopped. No assertion or deadline changed.
  This successful replay does not establish the earlier failure's root cause.

## How the results fit together

After reboot, the new owner adopted the same candidate and checked the source
and mode manifests, runtime, LSP tree, task overlay and previous empty launcher
decoy. A separate artifact check passed before the first resumed suite.
That suite contributes 14 families and E2E index 0. Only the
isolated passing run contributes index 1. A coordinated pause let Claude run separate
mutation checks without another qualification copy. The previous owner exited at rest.
Its successor checked the same inputs and closed receipts, started an empty queue
and ran indices 2 through 69 with a fresh launcher decoy. These 68 segments
added 400 passes and eight skips in 1,724.819 seconds. The collector matched
the final two receipts to distinct systemd invocations and the reviewed
recipes for the E2E range and catalogue check.

Raw TAP matched the per-run records. Twelve terminal groups and 27 Ultracode
groups covered 50 expected tests. The two complete task policy and workspace
files each contributed one further required test, for a total of 52. Each
index counts once. The original readiness failure and
its diagnostic remain separate from the passing observations. Runtime artifacts
were checked before and after each resumed E2E range. The final catalogue check
was run after all session tests.

The compact proof is `git2b3-evidence/composite-qualification.json` under the
evidence root above. Its SHA-256 is `c43441e747d2fde6cb00b9233796a15beeb6afdb59b0a38b2f1897db56172511`.
Across the interrupted attempt and three resumed stages, sampled allocation
peaked at 9,721,249,792 bytes.
The minimum sampled free space was 101,923,463,168 bytes.
The final E2E run reached the 4 GiB memory limit. The retained cgroup samples
showed no out-of-memory events or kills.

Sol's source review led to changes in session and fork binding, maintenance
through the registry, durable attempt ordering, retained publication confirmation,
GUI transcript names in the task CLI and broker identity lifetime. Separate
reviews covered the recovery commands, proof collection and final evidence.

## Signed delivery and cleanup

The signed product commit `2af24ca` on `codex/git2b` contains 86 changed paths.
The 877 tested inputs were checked before the final documentation changes.
Only four existing Markdown files changed after qualification, and this report
was added. The commit signature and exact staged contents were verified.

The qualification owner then received an explicit finish bound to the signed
commit, the composite proof, the system boot and the original directory identity.
On 14 December at 21:11 Paris time, the owner and both final test units were
inactive. Their cgroups were absent. Descriptor-based cleanup removed the sole
temporary copy, its cleanup directory and the admission lock. The shared lock
was observed available before Claude was notified at 21:11:32. The compact
receipt `git2b3-evidence/settled-finish.json` has SHA-256
`97a968efa804ab5e6aa5df27885c46a2150e911baf15e73b7d13393dfdf9128b`.

The feature worktree and compact evidence remain available for integration.
Main and the installed build stayed at `23646de`. No push, automatic replay,
R1 activation or copying of task output to the host took place.
