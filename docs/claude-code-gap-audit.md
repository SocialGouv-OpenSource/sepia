# Sepia / Claude Code gap audit

## Current parity backlog — 2026-12-15

Jo requests that all identified gaps be retained here and revisited after the current
Ultracode scheduler lot. The target is the best practical behavior of Claude Code and
Codex, with measurable advantages where possible. This is the known backlog, not a
claim to exhaust their changing product surfaces. The December 4 audit below is
historical; its missing-sandbox/LSP statements must not be read as current status.

After [UDM/NAV](integration-udm-wave.md), [GIT1 and the provider and LSP
corrections](integration-git1.md) reached signed main `23646de`. The linked
GIT1 report describes the pre-installation checks. Subsequent local acceptance
passed 14 installed CLI/GUI checks, five strict checks and an installed desktop
scenario. The local update to signed main `1714266` added GIT2-A/B/C and the
LSP omission fixes. It passed 14 installed CLI/GUI checks, six strict checks and
one desktop scenario covering 44 assertions. GIT2-D reached signed main `7743910`. The updated strict launcher's CLI
and browser checks demonstrated concurrent execution and two publications. Sepia now has a separate strict
Linux launcher with immutable runtime, OS quotas and a provider broker; persistent
sessions and explicit workflow continuation; confined TS/JS, Python and Go navigation,
a persistent authorized catalog and call graph; nested agents, messaging, codemode,
team-wide tool/delegation/time budgets and bounded durable agent observations.
See [team contract](ultracode-team.md), [navigation contract](confined-lsp.md) and
[hardening evidence](hardening-evidence.md). These features are not all complete
product-parity guarantees, and synthetic test counts do not establish superiority.

| ID / priority | Remaining delivery | Acceptance criterion and boundary |
| --- | --- | --- |
| UDS / installed | Shared tasks, dependencies, exclusive claims | Persist before positive acknowledgement; concurrent claim has one winner; dependencies gate eligibility; stale owners cannot complete reassigned work; restore never launches effects. Integrated and locally installed at `3e309df`; installed CLI/GUI checks passed. |
| UDR / installed | Delegate-context recovery and shared results | Preserve useful bounded results/checkpoints; explicit recovery reconstitutes approved context and accounts for spent budgets; uncertain effects are reconciled, never blindly retried. Completed labels are not exactly-once proof. Integrated and locally installed at `3e309df`; bounded results, current grants and explicit recovery pass installed CLI/GUI tests. |
| UDM / installed | Durable inter-agent delivery | Message identity, bounded mailbox retention, durable delivery/acknowledgement state, duplicate handling, cancellation and clear unknown outcomes across restart. Integrated and locally installed in the UDM/NAV wave; installed CLI/GUI acceptance passed. |
| UDM-NAV / installed | Recover availability after branch detachment | The outgoing attempt drains before current-branch tools recover; real recording/shutdown failures remain blocking. Concurrent text prompts are explicitly refused before persistence. Integrated and locally installed after the full standalone gate and installed acceptance; no replay/R1. [Contract and boundaries](ultracode-navigation.md). |
| GIT / P1 | Review and apply isolated task results | GIT1 directory attachment and inspection are installed. The local installation includes [GIT2-A/B](git2b-qualification.md) for a single isolated task with quotas, inspection and cleanup, and [GIT2-C](git2c-qualification.md) for per-task diffs, conflict detection and confirmed file application and undo. [GIT2-D](git2d-qualification.md) on signed main `7743910` runs two explicitly selected tasks with a shared budget, independent workspaces and result tracking, and file overlap warnings. The [GIT2-E1/E2 operator views](task-workspaces.md#git2-e1--reading-individual-changes) add paged block diffs and read-only three-way comparisons with the original project and a confirmed sibling. [GIT2-E3](task-workspaces.md#git2-e3--applying-and-undoing-selected-blocks) adds confirmed block application and selective undo on the strict CLI and authenticated GUI endpoint, including combined proposals and disjoint local edits. [GIT2-E4](task-workspaces.md#git2-e4--choosing-blocks-in-the-gui) brings selection across pages, merge attribution, explicit plan review and selective undo to the strict GUI. Larger batches across files remain open. |
| UNDO / P1 | File checkpoints and conflict-aware restoration | GIT2-C covers selected files applied from isolated tasks. [UNDO-A/B/C](workspace-checkpoints.md) adds an opt-in checkpoint shared by strict project sessions. CLI and GUI support permission-filtered previews, explicit selection and confirmation, conflict handling and deactivation. Launcher tests cover approved shell and delegated edits, selective restoration from both interfaces and unattended CLI refusal. Native desktop qualification is separate. |
| COST / P1 | Team token and spend budgets | [COST-A](provider-accounting.md) measures strict broker admissions, attributes tasks and agents and preserves unknown usage. [COST-B](provider-budgets.md) adds durable pre-dispatch reservations, shared session ceilings and conservative settlement. [COST-C](provider-budgets.md) adds live operator reports, primary-call forecasts, alerts and confirmed reductions in the strict CLI and GUI. Existing tool and time budgets stay distinct. |
| MEM / P1 | Reliable long-task memory | [MEM-A/B](task-memory.md) records bounded, branch-local citations. The CLI and GUI support inspection, source selection, confirmed replacement and deletion. MEM-C adds confirmed, budgeted recall for one interactive request. MEM-D adds opt-in project links with publication provenance, explicit comparison and withdrawal. Semantic contradiction detection and long-task outcome measurements remain open. |
| SAFE / P1 | Everyday strict product workflow | CLI pre-bootstrap checks and typed refusals are available; automatic cgroup probing, full setup assistance and GUI diagnostics remain to extend; qualify supported tool, browser, MCP, hook, Git and dependency layouts under the declared boundary, plus real OAuth/profile flows. Keep unsupported routes explicit; no silent fallback. |
| NAV / P1-P2 | Production monorepo understanding | Bounded TypeScript paths/baseUrl and relative extends are supported; external dependency/type resolution and fuller workspace/build configuration remain; report actual graph coverage. Measure real large repositories, permission costs and cache freshness, not only synthetic name counts. |
| EDIT / P1-P2 | Safer semantic edits | Read-only proposal previews now revalidate each file and report bounded diffs; apply reports partial reasons. Conflict-aware rollback and atomic multi-file edits remain; extend the currently bounded rename/format/code-action surface without executing arbitrary server commands. |
| LANG / P2 | Broader language coverage | Add languages required by target repositories through a pinned, confined server registry; run native navigation/editing acceptance for each (candidate priorities: Rust, Java, C/C++, C#). Not every advertised upstream LSP capability counts as delivered. |
| UI / P2 | Operable team dashboard | Show dependency graph, owner, blocked reason, spent budget, results and recoverable interruptions; direct steering, keyboard accessibility and large-session performance. Existing CLI/GUI status is not a full scheduler dashboard. |
| IDE / P2 | Supported editor adapter | Selection/context handoff, diagnostics, reviewable edits and reconnect to the same owned session; qualify one editor end to end before expanding. |
| AUTO / P2 | Stable headless API and automation | Strict print sessions now append a versioned result and distinguish completion, provider errors, unavailable approvals and incomplete streams. SAFE/AUTO-2 (below) lets `--session` take back a GUI-created transcript by its name, and refuses one that is not there instead of making a session. Open: a strict command that lists a project's transcripts by name (the GUI shows none; a session's own name is read in its Project memory). Broader automation APIs, CI examples and scheduled/event-driven jobs using the same supervisor; durable result inbox and storage cleanup. Separate available pi/RPC primitives from a supported product contract. |
| EXT / P2 | Extension lifecycle and interoperability | Document supported skills/plugins/hooks/MCP compatibility; explicit trust/capabilities, pinned installation, update/rollback, isolated execution and revocation tests. Inventory inherited features instead of claiming compatibility from their presence. |
| REMOTE / P3 | Remote/cloud and platform reach | Authenticated reconnect/control and review on a remote environment, bounded data transfer and cancellation; qualify platform support separately from the current strict Linux amd64 product. Avoid pretending local sandbox guarantees cover remote services. |
| MODEL / continuous | Real provider/model qualification | Synthetic auth/quota/server/stream/tool-argument faults now cover OpenAI completions, OpenAI responses and Anthropic messages; live receipts distinguish held/failed/blocked, never counting a block as a pass. Still required: current paid-account/API/OAuth/model matrix, long-stream pacing, compaction and model capability qualification. Synthetic success does not qualify a live model. |
| EVAL / start alongside P1 | Comparative outcomes and operational endurance | [EVAL](eval.md) has three local fixtures, a seeded runner, confined checkers, an outcome classifier and strict broker metering. Product accounts remain disabled. Extend to the 30-task pilot in the hardening plan, comparing both common-model configurations and each product's declared best setup; report success, cost, latency, interventions and uncertainty. Add long-duration crash/reconnect/disk-pressure/reboot qualification. |

Execution order after UDS: reconcile the inventory against the then-current code;
prioritize UDR/UDM with GIT/UNDO, introduce COST/MEM and practical strict workflows,
and run EVAL early enough to change priorities. Then expand navigation/editor,
automation/extensions and remote/platform surfaces according to observed needs.
Each lot needs a concrete contract, scoped tests, independent review and signed
commits. The completed scheduler and bounded-context lots do not start the remaining work automatically.
R1 stays inactive: no automatic effect replay is authorized by this roadmap.
No push is authorized. User-requested sudo operations remain manual in desktop.

The cross-surface gap identified on December 13 is closed by SAFE/AUTO-2 (Claude,
19 December, `claude/safe-auto-2`): strict print/JSON `--session` and its result
record read the mapped-session grammar, as the GIT2-B task controls already did,
so a transcript the GUI created is resumed under its own name, with the session's
model and profile kept and one turn appended to the bytes it held. Two strict
scenarios hold it: `test/e2e/public-start.e2e.ts` (the record names the file, no
second file, one turn appended) and `test/e2e/memory.e2e.ts` (a shared topic
survives the resume: same header, same memory records, no recall, no new link).

Reference facts checked on December 10: Claude Code teams have shared tasks and
dependencies, but remain experimental and do not restore in-process teammates on
resume; its file checkpoints have documented shell/subagent coverage limits.
Codex offers integrated worktrees, scheduled workflows, development integrations
and remote/cloud surfaces. These are documented capabilities, not results from a
comparative execution benchmark.
Sources: [Claude teams](https://code.claude.com/docs/en/agent-teams),
[Claude checkpoints](https://code.claude.com/docs/en/checkpointing),
[Codex worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees),
[scheduled tasks](https://learn.chatgpt.com/docs/automations?surface=app),
[Codex developer workflows](https://learn.chatgpt.com/docs/developers).

## Historical audit — 4 December 2026

Date: 2026-12-04. Status: source audit and proposed roadmap, not a security certification or a completed implementation.

Sepia's delivered UX wave is complete, but Sepia does not yet justify a general claim of Claude Code parity, let alone superiority. The most consequential gaps are system isolation, durable execution state, transcript crash safety, and ownership of descendant processes. More interface features would not close those gaps.

The recommended next release is a **Linux safety and recovery release**. Its differentiators should be a consistent boundary around every agent-controlled execution path, explicit recovery semantics, and conflict-aware restoration. See [the implementation plan](harness-hardening-plan.md).

## Scope and evidence

- Sepia baseline: `c03f478c1dbba63c75cb999a45e88a03034551a2`, tree `4f193ff581ab3d3e950633d6840fdf6a75502e05`, main and integration aligned. Local package installed previously: `sepia-code 0.1.0-4`, Linux amd64.
- pi is pinned to 1.5.2 in `package.json` and `package-lock.json`. Reference checkout: `.repos/pi`, commit `b4afdddf44e059c67ccf5097e5317d913521b470`. The session persistence observations below were also checked against the installed integration dependency's `dist/core/session-manager.js`, version 1.5.2. A reference checkout alone is not proof of the packaged bundle's identity; retain the delivery manifest for that.
- Claude Code baseline: official documentation accessed on 2026-12-04, cited beside each comparison. No Claude binary or benchmark was run for this audit. Its undocumented failure behavior is **unknown**, not presumed better or worse.
- Method: targeted source and test inspection; existing delivery evidence; official documentation. No production session, credential store, or personal configuration was read. No adversarial runtime probe or new test campaign was executed.
- “Confirmed” means established by source or existing documented evidence. “Candidate” means a source-supported failure scenario still needing reproduction. “Unqualified” means no product-level guarantee established here, including capabilities potentially inherited from pi or third-party packages.

## Capability comparison

| Area | Sepia baseline | Claude Code documented baseline | Assessment / action |
| --- | --- | --- | --- |
| OS confinement | Permission analysis and approvals; production launches use ordinary process execution | Optional OS-enforced shell sandbox; file tools, MCP and hooks outside that boundary | **P0 confirmed gap.** Implement a whole-session boundary. [Sandbox documentation](https://code.claude.com/docs/en/sandboxing) |
| Permission intent | Modes, deny rules, classifier, per-profile grants and revocation | Permission modes and configurable sandbox policy | Existing strength to preserve; a classifier is not a kernel boundary. No accuracy ranking established. [Sandbox documentation](https://code.claude.com/docs/en/sandboxing) |
| Conversation continuity | Saved pi transcripts, resume/fork/compact, session profile snapshots, bounded reconnect snapshots | Saved conversations, resume, branching, context management | Present, but crash durability and execution recovery require separate work. [Sessions](https://code.claude.com/docs/en/sessions) |
| Concurrent ownership | GUI session holds use Unix sockets; no universal CLI/GUI/subagent ownership protocol established | Documentation warns simultaneous terminal resumes can write one transcript and lose visible messages | Preserve GUI holds and extend across all entry points; a concrete opportunity to exceed the documented behavior. [Sessions](https://code.claude.com/docs/en/sessions) |
| Rewind files | No user-facing file-checkpoint/restore implementation found in audited Sepia runtime; conversation forks are different | Persistent checkpoints; incomplete coverage of shell-only and many subagent edits; external changes can be discarded | **P1 gap.** Restore all captured workspace effects without overwriting human edits. [Checkpointing](https://code.claude.com/docs/en/checkpointing) |
| Models / subscriptions | Multi-provider wizard, explicit imports, cancellable OAuth, per-session models/classifier, authorized cross-profile subagents | Claude model selection and supported provider integrations | Sepia differentiates through multi-vendor orchestration; this does not prove equivalent quality or reliability. Claude is not limited to one hosting endpoint. [How it works](https://code.claude.com/docs/en/how-claude-code-works), [VS Code provider integrations](https://code.claude.com/docs/en/vs-code) |
| Tools / extensibility | File/search/web tools, skills, prompts, MCP browser, subagents, messaging, codemode through pi | Skills, hooks, MCP, plugins, language intelligence, subagents and messaging | Broad base exists. Full compatibility, lifecycle semantics and isolation of inherited extensions are unqualified. [Extensions](https://code.claude.com/docs/en/features-overview) |
| IDE / code intelligence | Native and browser UI, terminal; no shipped Sepia IDE/LSP integration identified in audited product paths | VS Code/JetBrains interfaces and language-server integration | P2: one supported editor adapter and LSP diagnostics before a marketplace. Upstream examples do not count as shipped integration. [VS Code](https://code.claude.com/docs/en/vs-code), [Extensions](https://code.claude.com/docs/en/features-overview) |
| Remote / team operation | Local-first delivery; no qualified authenticated remote-session product established | Local, cloud and Remote Control environments | P3: defer remote execution until local isolation and recovery pass their gates. [How it works](https://code.claude.com/docs/en/how-claude-code-works) |
| Memory / long tasks | Project instructions, skills and pi compaction; no measured long-task retention contract established | Persistent instructions, auto memory and compaction | P1: explicit task ledger and provenance, evaluated across compaction/restart. Presence of memory is not proof of correctness. [How it works](https://code.claude.com/docs/en/how-claude-code-works) |
| Quality / operations | Extensive automated tests, standalone distribution, EN/FR surfaces; real-provider gate blocked by quota | Broad documented product surface; no comparative reliability measurement obtained | P0/P1 qualification gap: failure injection, real accounts, task outcomes, intervention count, cost and latency. Test counts cannot rank products. |

## Findings and consequences

### A1 — P0: permissions do not enforce system isolation (confirmed)

`README.md:126` already states this limit. `carrier/run.go:46` executes pi with `syscall.Exec`; `gui/child.ts:132` and `extensions/subagents/runner.ts:279` use ordinary `spawn`. The native supervisor sets a process group and a parent-death signal (`desktop/internal/children/children.go:166`), not filesystem or network namespaces. No production sandbox launcher was found in the audited `carrier/`, `desktop/`, `gui/`, and `extensions/` paths.

Once an approved program executes, permission parsing is not a boundary around its syscalls, dynamically loaded code, descendants, or network activity. Test wrappers using namespaces do not protect actual user sessions. A malicious dependency running during an approved build is therefore an important threat case. This is an architectural limitation, not a newly reproduced exploit.

Claude's integrated sandbox is optional and shell-scoped; its default reads remain broad, and unavailable sandbox support can fall back unless configured to fail. Sepia should instead make a strict, visible, fail-closed session policy the supported default on qualified Linux installations. This target is deliberately broader than shell-only isolation. [Claude sandbox scope and defaults](https://code.claude.com/docs/en/sandboxing)

### A2 — P0: credential and control-plane separation is incomplete as an OS boundary (confirmed architecture gap)

Protecting other tools' credential/config files through rules and storing OAuth data in Sepia's own store are useful existing protections. They do not prevent arbitrary authorized process code from exercising the user's OS rights. GUI threads receive an environment derived from `options.env`; the carrier derives its environment from `os.Environ()` (`carrier/run.go:24`). These observations do not establish that a particular secret was exposed.

The target needs explicit environment allowlists, inaccessible host credential stores, and a narrow provider broker. A worker must not receive the real home, SSH agent, Docker socket, desktop bus, control-plane tokens, or unrestricted provider credentials by accident. Remote MCP services remain an external trust boundary even when their local clients are confined.

### A3 — P0: named-send deduplication is bounded and volatile (confirmed)

`gui/server.ts:205–216` defines an in-memory map with `MAX_SENDS = 64`; `:1062–1076` caches command promises and evicts old names. New threads create fresh maps (`:917`). A server restart removes this identity/result history. An old identifier that has been evicted can also be executed again; the source explicitly documents this behavior.

The existing `refused / answered / unknown` delivery distinction is valuable and must remain. The gap is a durable command identity and recovery protocol. Retrying an uncertain operation must not silently become a second side effect. A normal page retry within a live map is already protected; this finding must not be described as “all retries duplicate.”

### A4 — P0: transcript persistence has crash windows (confirmed source; runtime consequence not reproduced here)

pi's `session-manager.ts:1125` opens an existing transcript with `"w"` before writing all entries. `_persist` at `:1173` writes initial contents and later appends synchronously, without an explicit fsync in these routines. Equivalent installed JS is at `dist/core/session-manager.js:755` and `:795`. Migration/session operations can call the rewrite path; this is not a claim that every ordinary message rewrites the file.

A process failure during rewriting can leave a truncated transcript; a power/storage failure has a different durability contract from a process crash. The loader tolerates malformed lines and repairs a missing final newline (`session-manager.ts:630–669`; GUI parser `gui/sessions.ts:334`). Salvaging parseable lines does not prove a complete conversation or intact parent links. Atomic replacement, durable acknowledgement semantics and explicit recovery reports are required. No historical data loss is alleged.

### A5 — P0: stopping a parent is not guaranteed cleanup of every descendant (confirmed limitation)

`gui/child.ts:399–409` signals its direct child. Subagent `stop()` (`extensions/subagents/runner.ts:442`) similarly escalates signals to the direct process. pi's Bash tool creates a separate process group and has its own abort cleanup (`.repos/pi/packages/coding-agent/src/core/tools/bash.ts:125`), which helps while the agent can execute cleanup, but does not establish a unified lifecycle after abrupt ancestor death.

The native supervisor already has group-based escalation (`desktop/internal/children/children.go:316`), so “no process cleanup” would be false. The specific documented limit is stronger evidence: `CLAUDE.md:3053` records that a wedged server can survive desktop SIGKILL with its threads, with no watchdog. Group escape via descendants and server exit before cleanup are additional scenarios to reproduce, not additional confirmed incidents.

### A6 — P1: UI recovery is stronger than durable execution recovery (confirmed scope)

`gui/server.ts:308` rebuilds a bounded snapshot including thread state, active preview and questions; `:975` limits retained events to 1,000 / 8 MB. `gui/sessions.ts` uses private directories, bounded reads, authenticated handles and GUI session holds (`:202`). `extensions/shared/session-profile.ts` preserves profile selection and pending transitions. These mechanisms should be reused.

They do not constitute a durable ledger of accepted commands, process ownership, unresolved approvals and completed external effects. Browser reload, GUI-server restart, pi restart and machine reboot need distinct recovery contracts. Draft/suspended-send state is held in page memory (`gui/page/composer.js:89–99`); no persistent draft store was found in that page's implementation. Bound and protect any future draft persistence rather than indiscriminately logging input.

### A7 — P1: no complete workspace undo contract (confirmed product gap within scope)

Conversation branching/compaction and the disposable assistant-preview “checkpoint” are not file restoration. No comparable workspace restore feature was located in the audited Sepia runtime. The target should capture ordinary edits, shell-generated changes and child-agent changes within an isolated workspace; deletion, rename, permissions, symlink/hard-link handling and conflicts must be explicit.

Claude documents limitations around shell-only edits, many subagent edits and preservation of external changes. This makes coverage plus conflict-aware restoration a defensible differentiation target, subject to tests. Neither product can promise to rewind an email, remote API side effect or database transaction through a file snapshot. [Checkpoint limitations](https://code.claude.com/docs/en/checkpointing)

### A8 — P0 qualification / P1 product: evidence is substantial but incomplete

Existing delivery evidence records 2,880 standalone unit tests, 322 passing E2E cases with 9 launcher-inapplicable skips, 14 full guarantee families with 511,806 executed lines and no findings, plus native/package checks. These are historical delivery results, not tests rerun for this audit. They include 210 timeouts, including 12 known unjudged tail/rev cases; the full gate used a supervised continuation after interruption.

The live-provider check remains blocked by OpenCode Go quota (429). An earlier U5 startup/profile flake passed a later isolated 20/20 run without an established cause or production fix. Permission-path glob behavior for special characters in HOME/config paths remains a documented older issue. These stay open; neither the signed release nor this plan erases them. Evidence: `CLAUDE.md`, “UX wave delivery”, and integration `.scratch/ux-continuation/gate-final-evidence.json`.

## What “better” can responsibly mean

1. A measured boundary covering all agent-controlled execution paths, with no silent downgrade, rather than a shell-only claim.
2. No lost **durably acknowledged** command in the supported failure model; uncertain effects are visible and never automatically repeated.
3. Ownership and recovery across CLI, GUI and subagents, including abrupt termination and concurrent attachment.
4. Workspace restoration that includes shell/subagent changes and refuses to overwrite a human's divergent edits without resolution.
5. Better independently checked task outcomes and fewer interventions at comparable cost and latency, with the same model where possible.

The first four are engineering contracts Sepia can establish. The fifth needs comparative runs; it cannot be inferred from architecture, model choice, or the number of tests. Broad ecosystem parity remains a longer roadmap, not a release claim.
