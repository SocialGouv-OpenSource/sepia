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
