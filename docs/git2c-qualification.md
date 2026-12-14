# GIT2-C qualification

On 14–15 December 2026, the feature branch `codex/git2c` qualified
[task review, selective application and undo](task-workspaces.md)
on top of GIT2-B `b041679`. Product commit `a868ecf` is signed.
Main and the local installation were left unchanged.

## Product checks

- TypeScript checking passed. All 343 targeted cases passed without skips.
  Coverage included the picker, literal diffs, file selection, confirmation,
  stale binding rejection, registry reads and the packaged policy module.
- 115 Go tests passed across the affected packages and resource handling.
  The namespace helper skips when invoked outside its owning subprocess.
  The session controller compiled. Its package has no separate tests.
- Two end-to-end cases passed with the rebuilt immutable launcher and synthetic
  provider. The GUI refused an unconfirmed action, hid a newly denied file,
  and preserved a conflicting local change. The confirmed action wrote the
  chosen file into the synthetic original project. While the GUI was still
  open, the CLI reviewed and undid that change without a provider turn. The
  separate policy test rechecked a changed parent after consent.
- All 492 affected mutations were detected. The groups comprised 26 new
  checks, 55 other native checks, 363 unit checks, 16 session and terminal
  checks, 30 browser checks and two rebuilt embedded host variants. The final
  name comparison found exactly the selected set. All 6,844 catalog entries
  had one matching source occurrence.

## Failures and corrections

The first real application succeeded, but CLI undo returned status 78. Its
nine arguments exceeded the bootstrap limit of eight. Combining the confirmed
IDs into one `--confirm=` argument preserved that limit. The corrected build
passed both end-to-end tests. A mutation that removed the policy comparison
left an unused Go index. Its first run proved nothing. Only the mutation
catalog changed for that repair. The entire group then passed.

Sol's source reviews led to an exclusive maintenance check with concurrent
registry reads, enforcement of current file restrictions, omission of restricted
metadata, explicit inclusion of the policy module, refusal of open writers,
private staging, checks before moving originals, and durable recovery and
undo receipts. The last review covered the CLI change and qualification evidence.

## Scope and cleanup

The qualification used a single disposable copy under the shared lock. Checks
ran sequentially in isolated process and network namespaces with synthetic
homes and a two-CPU, 4 GiB, no-swap limit per control. Only pinned build
inputs used external access. Peak observed scratch usage was 7,968,849,920 bytes.
The disk watchdog monitored a 12 GiB ceiling and a 20 GiB free-space floor.
All six artifact hashes and all 883 qualified source hashes and modes were
verified. The local evidence summary has SHA-256
`480bb1203964a528e5d3680c303b09a64a1e1c3fbaa8c30d24a72080d3498d40`.

At 00:16:58 CET on 15 December, verification confirmed that the controller
had stopped, removed its copy through the held descriptor and released both
locks. The shared channel recorded the notice to Claude at 00:17:07 CET.

This qualification covers the modified perimeter. It excludes the full
standalone wave, desktop smoke, external model and installation checks.
There was no push, automatic replay or R1 activation. Application is by
whole file with individual receipts. A batch can stop partway. Host programs
must leave the directory topology and private staging area stable.
