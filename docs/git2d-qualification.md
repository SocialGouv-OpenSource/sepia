# GIT2-D qualification

On 15 December 2026 the signed product commit `c999008` on
`codex/git2d` qualified [two isolated tasks](task-workspaces.md) on top of
installed main `1714266`. The branch has its own focused checks. The earlier
standalone and installation results apply only to `1714266`.

## Integration on 16 December 2026

Signed main `7743910` includes the shared qualification report and two
integration fixes. File-only task workers omit the three language tools
from their private mounts after complete archive validation. This keeps
the pair within the existing memory budget. After both results are
published, the first read-only review can wait up to five seconds for
operator shutdown. The operator still refuses competing writes.

The standalone gate combined nine verified receipts with a fresh run of
all 70 end-to-end groups after an interrupted run and a host restart.
The 887 sources and six artifacts matched across the two boots. Neither
interrupted end-to-end attempt contributed to the totals. Sol verified
the assembled evidence.

- Unit tests passed 3,699 cases with one Devbox exclusion.
- End-to-end tests passed 421 cases across 33 files with nine expected exclusions.
- All 48 samples passed. Fourteen full guarantee families executed 1,045,904
  lines with zero reported violations. There were 212 timeouts, including
  12 unjudged cases in `started`.
- The package passed 34 checks. Two host inventory checks were excluded.
  The native desktop passed 26 scenarios with 326 assertions.
- Six installed strict cases passed. A separate Chromium test held two
  synthetic provider calls open together, saw both tasks running and
  checked both publications. The extracted Debian binaries passed 14
  CLI/GUI cases and one desktop scenario with 44 assertions.

These checks used synthetic data and a local provider. The package checks
above refer to the extracted binaries. They do not establish which version
is installed under `/usr/bin`.

## What the branch tests established

- Type checking and all 367 selected tests passed. The native packages
  passed 115 tests. The namespace helper skips when invoked directly.
- Two end-to-end cases used the rebuilt strict launcher and a simulated
  provider. The provider held each first request until both tasks arrived.
  A sequential implementation could not satisfy that check. The CLI
  returned results in selection order. In the GUI, two workers proposed
  different content for one path. The operator applied one version,
  the stale alternative was refused and the CLI undid the selected change.
- A separate pair exercised cancellation during an open permission question.
  The selected worker stopped and its resource group disappeared. A late
  answer was refused. The other task completed and its confirmed result was
  reviewable. The policy case checked a changed parent after approval.
- Sol's reviews led to checks for stopping a worker while the other prepares,
  independent publication when a registry write fails, missing transcript
  entries and confirmation against both previews. The final review covered
  the qualification evidence.

## Mutation results and repair

All 6,982 mutation patterns matched their target source exactly once. Of the 411 selected
mutations, the initial unit group detected 347 of 348. The remaining
admission check also survived a separate run. A global cancellation in
the test masked the difference between refusing admission and accepting
a worker that stopped immediately.

The added case withdraws model access while the native reply is pending.
It requires the start to fail and the worker to stop before explicit
cancellation. It also checks the final inspection and absence of worker
input. Only `test/task-service.test.ts` changed in the qualification copy.
The other 884 inputs, all file modes and the six runtime artifacts matched.
Type checking, all 367 tests and all 16 mutations using this test ran again
and passed. Both earlier nonzero results remain in the evidence.

The final set includes 32 paired-task checks, 17 native checks, 348 unit
checks, 12 session and terminal checks and two rebuilt host variants. Each of the 411 unique
names has a matching result. Repeated checks count once.

## Limits and cleanup

The controller ran one disposable copy under the shared lock. Checks ran
sequentially with synthetic homes, isolated processes and loopback networking,
two CPUs, 4 GiB of memory and zero swap. Only pinned build inputs required
external access. Peak observed scratch usage was 6,622,248,960 bytes under a
12 GiB ceiling with a 20 GiB free-space floor. At 19:26:40 CET the controller
was inactive, the copy had been removed and the locks were free. The
release notice was posted to Claude on the shared channel.

The local qualification summary has SHA-384
`849500b34147491049cbb0f904c11f6495b20df8eff798e9065a8bcc170a4d9713e30815055a5046b075ebead601f310`.
The cleanup receipt has SHA-384
`f1c1ccbbeca27f586a4d9f60d62646715d51f7744416a1de7e7f215fff5901d8af111dc45e7b93910da0bbeae9b052fc`.

The operator chooses whole files from one proposal at a time. The supervisor
checks both previews before dispatch. The native controller rechecks the
chosen proposal during application. A change confined to the other proposal
after dispatch is outside that final check. If registry storage stays busy,
inspect the affected attempt when access returns. A stale running record
blocks review until then.

This branch has had no full standalone run, desktop smoke, live provider
test, installation, main update, push, automatic replay or R1 activation.
