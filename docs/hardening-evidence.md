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
  The full standalone gate and live-provider qualification have not run on this
  wave yet. The earlier failed runs remain documented, not replaced by this result.

The writer is synchronous and assumes one logical owner. R1 still owns durable
command acceptance, fencing and reconciliation. These tests are process-crash
and injected-I/O evidence, not hardware power-loss tests or complete semantic
validation of arbitrary conversation records.

## Profile availability regression exposed during qualification

The intermittent startup refusal was observed with a known `fake/main` model but
a profile marked `unavailable`. In pi 1.5.2, `ModelRegistry.getAvailable()` returns
a synchronous compatibility snapshot while authentication refreshes asynchronously.
Awaiting that array does not await authentication. A deterministic real-runtime
fixture holding that snapshot empty fails before the fix and passes after using
`getAvailableOfType("chat")`, with a ten-second cancellation deadline.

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

Symlinked dependency trees, Git linked-worktree translation, conflict-aware apply,
provider authority, namespace launch, seccomp and lifecycle qualification remain
open. Do not mount this component as a production boundary before those gates.

## Review and execution constraints

Sol was requested for independent review. The exact served model identifier was
not exposed. Its final R0 bounded review reported no High/Critical in the graph,
UTF-8 and private-ancestor fixes. Subsequent delegated reviews were interrupted by
the service's content filter; the S1 corrective review and profile API delta have
not received a completed independent verdict. No merge qualification is claimed.

All executable probes ran inside the plan's outer user/network confinement plus
read-only mounts, hidden home, private temporary/runtime directories and a PID
namespace. Mutation runs use disposable source copies with restoration hashes.
No installed dependency, real transcript or credential was used as a fixture.
Local logs and scripts are retained under `.scratch/hardening/`.
