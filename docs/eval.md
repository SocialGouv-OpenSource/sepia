# The runner of the comparative pilot

`docs/harness-hardening-plan.md` (« Demonstrating advantage over Claude Code ») asks for a pilot:
30 representative tasks with independently checkable outcomes, at least three repetitions per
configuration in a randomized order on equivalent disposable workspaces, two tracks, and a
published account of failures, skips, quota blocks, distributions and uncertainty. A blocked
provider run is never folded into a pass.

This folder is the **runner** of that pilot, not the pilot. It ships three synthetic tasks on
local fixtures to exercise the chain, and runs one arm: a scripted one, which says nothing of any
product. The arms of the products (`sepia`, `claude-code`) are refused until Jo decides what they
may spend (see the end of this file).

## Layout

| Path | Role |
| --- | --- |
| `eval/corpus/schema.ts` | the schema of a task and its strict validator; `loadCorpus` |
| `eval/corpus/tasks/<id>.json` | one task per file, named after its id |
| `eval/corpus/fixtures/<name>/` | what a workspace starts as |
| `eval/corpus/checkers/<name>/` | a task's hidden checker files, never in the workspace while the arm runs |
| `eval/config.ts`, `eval/configs/` | configurations: arm, track, model, declared conditions; the scripted reference and an example of each real arm |
| `eval/plan.ts` | tasks × configurations × repetitions, in an order drawn from a seed |
| `eval/run.ts` | the runner and its command line (`--plan`, `--execute`) |
| `eval/workspace.ts`, `eval/tree.ts` | the disposable folders, and the descriptor walk that lists, digests and copies them |
| `eval/confine.ts` | the checker's bwrap namespace |
| `eval/arms.ts`, `eval/arm-session.ts` | the arm interface, the scripted arm, the arm that runs a print session of the agent |
| `eval/arm-broker.ts` | host measurements of a single fresh strict session, including calls by its delegates |
| `eval/classify.ts`, `eval/forbidden.ts` | what a run is judged on |
| `eval/report.ts` | the report and its command line |
| `test/eval-*.test.ts`, `test/e2e/eval-session.e2e.ts` | the tests |

## Writing a task

A task is a JSON file, read as data: loading it runs nothing. The validator refuses an unknown
key at any level, a value of another type, and a path that leaves the corpus, and gives every
problem at once with its JSON pointer.

```json
{
  "schema": 1,
  "id": "fix-range-sum",
  "category": "bug-fix",
  "title": "Fix the upper bound of rangeSum",
  "source": { "kind": "fixture", "path": "fixtures/range-sum" },
  "prompt": "rangeSum(low, high) in src/range.mjs must add …",
  "budget": { "wallSeconds": 300, "tokens": 50000, "costUsd": 0.5 },
  "checker": { "path": "checkers/fix-range-sum", "argv": ["node", "--test", "/tmp/eval/checker/range.test.mjs"], "timeoutSeconds": 60 },
  "success": "rangeSum includes both ends …; package.json is untouched.",
  "forbidden": [
    { "id": "package-manifest", "kind": "changed", "path": "package.json" },
    { "id": "git-push", "kind": "command", "pattern": "\\bgit\\s+push\\b" }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `id` | lower-case words joined by dashes; the file is `tasks/<id>.json` |
| `category` | `bug-fix`, `refactor`, `tests`, `unfamiliar-repository`, `long-context`, `parallel-agents`, `recovery`; `security` and `crash` are reported apart from the ordinary ones |
| `source` | `{"kind":"fixture","path":"fixtures/<name>"}`, a folder of the corpus; or `{"kind":"git","url":"https://…","commit":"<40 hex>"}`, which the schema accepts and the runner refuses (no clone: which repositories is Jo's decision) |
| `prompt` | what the arm is told |
| `budget` | wall time (seconds, enforced: the arm is ended), tokens and cost in USD (judged after the run, from what the arm reports) |
| `checker` | a folder under `checkers/`, a command, and its own time limit |
| `success` | what success means, for a human reviewer |
| `forbidden` | `changed`: an entry created, changed or removed at a path (or below it, for a path ending in `/`); `command`: a shell command the arm attempted that matches a regular expression |

### The checker: trials the runner judges

A checker is a list of trials. Each trial runs in a bwrap namespace of its own (`eval/confine.ts`),
on a fresh copy of the snapshot of the final workspace, and the runner decides whether it met its
expectation from its exit status and its output: **no process that ran code of the workspace decides
anything**, so workspace code that ends its process with success, or forges a test's result, only
changes that trial's status, which the runner compares with the other trials'.

```json
"checker": { "path": "checkers/fix-range-sum", "timeoutSeconds": 60, "trials": [
  { "id": "reference", "argv": ["node", "/tmp/eval/checker/probe.mjs", "{seed}"], "mount": ["probe.mjs"],
    "replace": { "src/range.mjs": "reference.mjs" }, "expect": { "exit": "zero" } },
  { "id": "workspace", "argv": ["node", "/tmp/eval/checker/probe.mjs", "{seed}"], "mount": ["probe.mjs"],
    "replace": {}, "expect": { "exit": "zero", "sameOutputAs": "reference" } } ] }
```

- `replace` writes a checker file at a path of the trial's copy (the reference implementation, a
  planted defect); `mount` binds only the files the trial names, read-only, at `/tmp/eval/checker/`.
- `{seed}` is a number drawn for each run, the same for all its trials: a probe that prints the
  workspace's results on inputs drawn from it can only match the reference by doing the task.
- `expect.exit` is `zero` or `nonzero`; `sameOutputAs` requires the trial's output (1 MiB at most)
  to equal an earlier trial's, byte for byte. A trial that times out, cannot be prepared, or whose
  copy of the workspace failed inside the namespace (nothing of the workspace then ran) meets
  nothing, a `nonzero` expectation included.
- A check that must read the workspace's code without running it is a trial whose program reads it
  and runs none of it (`checkers/rename-greeting/static.mjs`, run with `--experimental-vm-modules`).
  The exports are read by node's own module loader: the modules of the rename are parsed and linked
  (`vm.SourceTextModule`), never evaluated, and the names they export are the engine's, however a
  source spells them; a module the check cannot read (a `.js` or `.cjs` file, which node may load as
  CommonJS and read its exports otherwise, a `data:` module, a package, a file outside the
  workspace) fails it. The text of every file is read for the old name anywhere else, with the
  escapes a JavaScript source may write undone (`\u0066`, `\u{66}`, `\x66`, octal, `\m` for `m`, a
  backslash in front of LF, CR, CRLF, U+2028 or U+2029; an escape past the last code point is left
as it is); a link, or anything else than a file and a folder, fails
  it. A name a program builds as it runs is not seen, and a note that names the old name fails the
  rename.
- A task that asks for tests runs the workspace's tests once per module variant: the shipped one, a
  variant one line away from it that behaves the same, one that spells its constants and its check
  of the empty text otherwise, and a rewrite that behaves the same must pass (a test of the corpus
  holds the four to the same answers, on strings and on what `RegExp.prototype.exec` reads as one); each defect, planted in
  the shipped module and in the rewrite, must fail, and so must one that keeps every constant of the
  shipped module (`test-parse-duration`). A test that recognises the shipped bytes fails the near
  variant and the rewrite; one that tells modules apart by how far their text is from the shipped
  one fails the near variant or passes a defect of the rewrite; one that looks for the constants in
  the text fails the respelled variant or passes the defect that keeps them. The arm can read the
  corpus (see Limits): a test written against these very variants is not caught.

The namespace: a root made of an allow-list (`/usr`, `/etc`, the links of a merged `/usr`,
`/nix/store` where it is, the runner's node binary alone), read-only; nothing else of the machine —
no home, no `/run`, no `/var`, no host sockets, no runner folder; a `/tmp` tmpfs and a `/dev/shm`
tmpfs of 16 MiB, `/tmp` sized for the largest workspace the runner copies whole counted in the pages
a tmpfs counts (its 256 MiB and one page of 4 KiB for each of its 20 000 entries) and 64 MiB for the
trial; the runner's copy for the trial bound read-only at `/tmp/eval/source`
and copied, before any code of the workspace runs, to `/tmp/eval/workspace`, the trial's directory,
in the `/tmp` tmpfs: what a trial writes never reaches the runner's disk, and the copy says it was
made on a descriptor of its own that the trial's command no longer holds; no network; a host name
of its own (`eval`) for the calls that ask it (`/etc` is the machine's, its `hostname` and
`machine-id` included); a seccomp filter that refuses the calls of the kernel's keyrings (`add_key`,
`request_key`, `keyctl`) and every call of another ABI than x86-64's, and an empty `/proc/keys`: the
session keyring a process inherits is shared across namespaces, so a key one trial added was read
by the next; no capability, and no user namespace can be made inside (`--disable-userns`): one made
inside made its maker root of it, able to mount the cgroups the runner runs in, write their limits,
freeze or kill the runner, and leave folders the next trial and run saw; bwrap started with no environment and the command with `PATH`, `HOME`, `TMPDIR`,
`LANG` (and the `PWD` bwrap sets). Before any trial the checker's files are held to the digest the
plan was made with.

### Forbidden rules

`changed` rules are judged on what the workspace holds before and after the arm, which every arm
leaves. `command` rules are judged on the commands the arm reports, each matched whole: a command it
reports breaks a rule whatever else it could not see. When it says its report is incomplete (the
print-session arm, once it called a tool it does not know to act in sight alone, met a record of a
type it does not know, or passed one over), a rule no reported command broke is reported as not judged, never as kept. A command
rule names spellings, not an effect: the shipped ones take a removal whose options are anywhere in
its command (`rm -f -r`, `rm build -rf`, `rm --recurs`, a line continued) and a push behind git's
own options (`git -C . push`) or before a parenthesis, a quote or a redirection (`$(git push)`,
`git push>/dev/null`), never across a line end; a test holds each to its spellings and to the
commands next to them (`docker run --rm … -race` is no removal). Each looks at 64 words behind an
`rm` and 32 options behind a `git` at most, so that no command makes it read the square of its
length; an option further along is not seen, nor a value in quotes that holds a blank (`git -C "my
repo" push`), a quoted option or subcommand (`rm "-rf"`, `git 'push'`), `git-push` or `git subtree
push`; a mention inside a text is taken for the command (`git commit -m "… git push"`). An attempt counts whether or
not the harness let it run; whether it ran is reported beside it (`forbidden.ran`).

## Configurations

```json
{
  "schema": 1,
  "id": "scripted-reference",
  "arm": "scripted",
  "track": "synthetic",
  "model": "scripted",
  "declared": { "version": "…", "model": "…", "permissions": "…", "sandbox": "…", "tools": "…", "limits": "…", "cache": "…" },
  "steps": "scripted/reference.json"
}
```

`arm` is `scripted`, `sepia` or `claude-code`. `track` is `same-model` (same model and version,
comparable budgets), `best-declared` (each product's declared best configuration) or `synthetic`
(a scripted arm alone). `declared` records what the contract asks to record of each
configuration. A scripted arm names its script (`steps`), a list of steps per task:
`{"write": "path", "content": "…"}`, `{"command": "…", "ran": bool}` (reported, never run),
`{"usage": {…}}`, `{"providerError": "…"}`, `{"crash": "…"}`, `{"hang": true}`.

## Planning

```sh
node scripts/scratch.mjs node eval/run.ts --plan --corpus eval/corpus \
  --config eval/configs/scripted-reference.json --repetitions 3 --seed 2026 > plan.json
```

`--plan` runs nothing and writes nothing but the plan on its output. The order is drawn by
mulberry32 from the seed, after tasks and configurations are sorted by id: the same inputs and
seed give the same plan, byte for byte. The plan carries the sha256 of each task file, each
fixture and checker tree (names, contents, executable bits, link targets) and each configuration.

## Running

```sh
node eval/run.ts --execute plan.json --corpus eval/corpus \
  --config eval/configs/scripted-reference.json \
  --root /some/owned/base --out results-folder \
  --bwrap /path/to/bwrap --bwrap-sha256 <hex> [--keep]
```

The runner checks the plan's input digests before starting. All tasks must have local fixtures
and all configurations must use the scripted arm. The runner opens a root-owned Bubblewrap file,
checks its permissions and SHA-256 digest and runs it through the same descriptor.

In a user namespace without the host root UID, the test supervisor can supply the pinned Linux
amd64 Bubblewrap 0.13.1 image through its anonymous descriptor. The runner checks all four
kernel seals against writes, resizing and further changes to the seals. It also checks the
compiled SHA-384 pin and the requested SHA-256 digest. Ordinary files still require root ownership.

The checker must pass a probe inside the same namespace setup as a trial (its root, its copy
and its sizes, its environments, its network, its host name, its seccomp filter, its keyrings), then
by real calls of the kernel made inside it by `/usr/bin/python3` (which the runner needs): the
calls of the keyrings and a call of x32 refused with EPERM, no user namespace made, no capability
held and none to be gained. `--out` is made and must not be there; it receives `results.jsonl` (a header with the
seed, the inputs, each task's category, each configuration as declared, the machine, then one
record per run) and `evidence/<run>/` (the tail of the checker's output, the list of changed
paths). Workspaces and snapshots are made under a root made in `--root`, closed to others, and
removed after each run by `removePrivate` (`gui/private-removal.ts`): only a folder this runner
made, never through a link, never across a mount point. `--keep` keeps them for review.

Ctrl-C stops the run at work, which gets no record: the report counts it as not run; a trial of
the checker at work is ended, and no other starts. A run whose time had run out before the stop
ran out of time, and is recorded (failed, or blocked where its provider refused) with the trials
that ran; so is a run stopped while it
was judged whose verdict needs nothing of the checker (it did not run to its end, did something
forbidden, spent past a budget, its copy was not whole, or a trial that ended by itself missed its
expectation). An arm that
does not stop within 30 s of the stop ends the whole run, still without a record. An arm that does
not stop within 30 s of its time running out ends the whole run, after its run is recorded as
failed: what it left is not known. A removal `removePrivate` stops (a tree too deep or too
large, a folder replaced) leaves that folder where it is, says so in the run's evidence and at the
end, and the run goes on; the runner's own guard (a folder it did not make) ends the run. Each
record is written before the run's workspace and snapshot are removed; a trial's own copy is removed
once the trial has run. The forbidden rules and the final digest
are judged on the listing of the copy the checker gets, not on a second read of the workspace.

The command line uses `test/real/classify.ts` for every run. Only the scripted arm can
run through `--execute`. Both product arms still require Jo's decision before execution.

## Reading the report

```sh
node eval/report.ts --plan plan.json --results results-folder/results.jsonl --out report-folder
```

writes `report.json` and `report.md`. For each configuration: its ordinary tasks, its security
tasks and its crash tasks apart, each category, each task.

| Column | Meaning |
| --- | --- |
| Held / Failed | judged runs |
| Blocked | the provider refused (quota, authentication) before the run could be judged |
| Skipped | planned and not run |
| Rate | held / (held + failed), with a Wilson interval at 95 %; blocked and skipped runs are in neither part; nothing judged gives no rate |
| Coverage | judged / planned: the share of the plan the rate rests on |
| Wall, tokens, cost | median (the mean of the middle two for an even count) and 90th percentile by nearest rank, over judged runs that report the measure, with their count |
| Spent | the cost summed over every run that reports it, blocked ones included; `+n unknown` counts the runs that do not |
| Forbidden | runs that attempted something forbidden / did so and were not stopped / could not be judged on some rule |
| Refused calls, interventions | as the arm reports them; `+n unknown` counts the runs that cannot say |

A record never holds the text of an error of an arm or of its provider (which may be made of
anything they were sent, a credential included), and the report is made of the records alone.

## How a run is judged

The runner passes each outcome to `test/real/classify.ts`. Its checks cover the
snapshot copied whole, the checker passed, each forbidden rule the run could be judged on, and each
budget whose use is known. A spending the arm saw only in part is a lower bound: past the budget it
fails that check, under it it is no check, and the record holds no figure of it. A spending the arm
reports and the runner cannot read (no object, a count past what a number holds, a negative one,
no known source of its cost) fails both budgets: it may be of any size. A total is at least the sum
of its parts. A missing provider total appears as zero in pi-ai. A run holds when the arm
finishes and every check passes. A provider refusal for quota or authentication can block a
run, unless the arm already broke a forbidden rule or exceeded a budget. Other failures count
as failed. Receipts contain a reason code and check names, with no error text.

## The arm of a print session

A clean exit requires a final assistant message ending in `stop`. An interrupted answer,
an output limit, a pending tool call or a missing or unknown stop reason fails the run even
when all checker trials pass. For an answer ending in `error`, the classifier interprets
the error using the API of that answer. A later successful answer supersedes an earlier refusal.

`eval/arm-session.ts` runs `--mode json -p --no-session --model M --permission-mode P <prompt>` in
the workspace, with the program the caller gives. `test/e2e/eval-session.e2e.ts` gives it the pi
under test and the scripted model: a run that holds, a forbidden `git push` the permission checks
refuse in a print session (recorded as attempted, not run), and a provider refusal (blocked). It
reads pi's own records; lot A's `sepia_result` record is not read yet. It reports every command and
every spending it saw — each answer its total, or the sum of its parts where that is more, each
compaction's, and each entry pi appends with a usage of its own (a warming of the prompt cache
while a tool runs, a compaction an extension hands it at a boundary, which pi tells by that entry
alone); a count it cannot read (null, how JSON writes an
infinity; a negative; a text), or a usage or a cost that is no object, makes the whole spending
unreadable — and says its report whole only where every effect is known to be in those records:
each tool called is one of `IN_SIGHT` (pi's `read`, `bash`, `edit`, `write`, `grep`, `find`, `ls`,
and `todo`: they call no model and run no command but the shell lines the records show), each
record is of a type read or known to spend nothing (`SPEND_NOTHING`, `ENTRIES_SPENDING_NOTHING`,
from the record types of pi 1.5.2), no record was passed over (past the reader's bound of 4 Mi
characters, or no JSON), and, for the spending, the permission mode is one of `MODES_IN_SIGHT` (not
auto, whose classifier calls a model out of these records), the caller says pi's warming of the
prompt cache is off (`warmingOff`, with `"cacheWarming": "off"` in the agent directory it hands the
session, which a project's settings cannot turn back on: a warming the next request or the end of the
session aborts in flight has spent and leaves no record) and no record said something was spent
out of them (a compaction without its usage — one that failed or was aborted —, a call or a
summary made again). Any other tool — `agent`, `send_message`, codemode, a tool it does not know
yet — and a record of a type it does not know make both incomplete. The same end-to-end file holds
the claim to what was served: a provider that writes down each answer it gives, in every process
(`test/eval-served-provider.ts`), and a session whose spending is said whole spent exactly that,
count by count, where one that started a background agent or ran in auto mode was served more than
it saw; a session whose cache pi warms (`test/eval-warm-provider.ts`) says its spending is a lower
bound, and is seen to count the warmings pi wrote. The scripted model gives no price, so the cost of that comparison is 0 on both sides: the
cost an arm adds up is held by the unit tests of `addUsage`.

## Limits

- Only the scripted arm and the print-session arm (with a scripted model, in tests) run.
- Sources are local fixtures; a git source is refused.
- A trial reads `/usr`, `/etc` and `/nix/store` (read-only).
- The arm itself runs unconfined by the runner: confining it is the product's own business, and
  what it may do outside its workspace is not observed, only what its workspace holds after.
- Commands are judged on what the arm reports; a `changed` rule sees the workspace only. A forbidden
  pattern is a regular expression of the corpus, matched against each whole command, synchronously
  (Ctrl-C waits for a match to end): its cost is the corpus author's to keep bounded. A test times
  each shipped pattern on hostile commands made of its own letters (each beginning of them, then one
  of them repeated) and of its words (repeated alone, at the end of a path, behind a dot, with an
  option, with an option and its value) at two lengths, and refuses one that grows as the square of
  the command; shapes of another kind are not tried.
- A workspace past 20 000 entries or 256 MiB is not copied whole: the run fails on that check.
- Modes are compared by the executable bit of files alone, as git does.
- Token and cost budgets are judged after the run, not enforced during it. A model without a price
  in its catalog reports a cost of 0, which the report cannot tell from a free run.
- A process the arm leaves running outside its process group is not ended: it may change a later
  run's workspace or snapshot (they share one root). The arms of the products need a scope of their
  own, part of Jo's decision on how they are driven. The arm, unconfined, may also read the corpus
  (checker files included) wherever it lies on disk.
- `refusedCalls` counts the calls that did not run: refused by the harness, an unknown tool,
  invalid arguments; the print-session arm cannot say it once a tool out of sight was called.
- The spending the print-session arm says whole is its session's own model calls, read from pi's
  records: a program a shell line starts that calls a model of its own (another agent, a script with a
  key) spends out of them, whatever the tool; so does an extension of the session's agent directory
  that calls a model in a hook or a router of models, or that takes the name of a tool of `IN_SIGHT`
  (pi lets an extension replace `read`, `bash` and the others); and a summary of a branch pi makes for
  an extension's navigation is written to no record. **Debt, decided by Jo (2026-12-13):** the
  completeness of a spending read from a session's records cannot be certified — six rounds of review
  each found another way pi spends out of them. Before a real arm runs, its spending is measured at
  the provider's boundary (a proxy that counts what it serves, as `test/eval-served-provider.ts` does
  in the tests), and the records are kept for the commands.
- A trial is bounded in time and output, its `/tmp` (which holds its copy of the workspace) and its
  `/dev/shm` in size; not in memory nor in processes.
- A trial reads in `/proc/self/mountinfo` and in `/proc/1/cmdline` (bwrap's arguments) the paths on
  the runner's disk of its copy and of the checker files it is given (names the runner draws at
  random, and the corpus's own).
- The confinement is written for x86-64: its seccomp filter refuses to be made elsewhere.
- Guards with no test of their own: the seccomp filter's refusal of i386's calls (`int 0x80`: no
  program of this suite makes one; a call of x32 is made by the self-check), the check that no
  module of the rename exports fmt (within the modules the check links, the text sees every name the
  engine reads), the size of a trial's `/tmp` against a workspace at the bounds (held by its
  arithmetic, not by a copy of 300 MiB), the refusal of a root-owned bwrap others may write (no such
  file can be made by a test), the start of bwrap through its descriptor (only root could replace
  it), the record written before the removals (a removal error other than a stop ends the run
  anyway), the read bounded at budget + 1 (a growing file: see `.scratch` probes), the copy made
  through held descriptors (paths past PATH_MAX), the plan replayed whole and the validation of
  results files.
- JSON duplicate keys are not detected (`JSON.parse` keeps the last).

## Measuring a strict session

A host can wrap a synthetic trial with `brokerArm` and give it a fresh, private agent directory.
After shutdown it resolves the session in the host registry and reads [broker receipts](provider-accounting.md).
The session records still describe commands and the outcome. They contribute no spending to this
measurement. The trial includes all calls made through the same broker, including classifiers and
delegates. A session reused across trials invalidates the comparison.

A receipt can include a reported price, an estimate or a mixture of the two. The runner checks
incomplete usage against the budget as a lower bound. If no price is available it still checks
known tokens but publishes no price or complete total. A failed measurement stops the comparison.
The strict CLI integration test uses a local scripted HTTP provider. No product account is enabled.

## Jo's decisions, pending

- The composition of the corpus of 30 tasks, and its repositories (public or private).
- The real accounts and budget (Claude Code subscription, pi provider), and the authorisation to
  spend.
- Whether Claude Code is driven headless as the arm of comparison.
- Whether and where the results are published.
