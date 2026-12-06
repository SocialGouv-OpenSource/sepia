# Sepia harness hardening plan

Date: 2026-12-04; current checkpoint 2026-12-05. R0, immutable runtime,
quotas, persistent workspace/transcripts, provider broker and prepared CLI/GUI
sessions are implemented in signed local increments. The opt-in strict carrier now
constructs its authenticated controller, and this increment adds automatic systemd
user-scope delegation. Six load repetitions passed. The cumulative GLM audit and
bounded correction review are documented in [the review](hardening-cumulative-review.md).
R1 stays inactive and its filtered review remains excluded. Default activation,
interactive/desktop qualification and the full release gate remain open; see
[the evidence](hardening-evidence.md) and [ADR 0003](adr/0003-linux-isolation-and-recovery.md).

The independent S1 transcript-binding lot now supplies a private data-directory lease and
real-pi namespace resume evidence; see [its contract](session-transcript-binding.md).
The internal owned lifecycle now adds namespace-init supervision and real CLI/GUI
synthetic-broker checks; see [its contract](session-lifecycle.md).
This closes component proofs only: fork mapping, production lifecycle integration, filesystem
qualification and product activation remain open. It does not unblock R1 review.

The 5 December increment adds a sealed static bootstrap, a fixed amd64 syscall
filter and `SEPIA_SANDBOX=required` refusal at real carrier, desktop and GUI entry
points. The native init is packaged outside PATH. These are preparation and
admission boundaries, not product activation; the exact remaining runtime,
projection, resource, broker and session-mapping gates are listed in
[the product sandbox contract](product-sandbox.md).

## Local integration decision — 5 December 2026

Historical decision: the cumulative review below has since been performed on six
surfaces, with R1 excluded; see the current checkpoint above.

The operator authorized merging the signed hardening components into local main
while deferring the independent ZAI GLM 5.4 review until its allowance returns,
expected this evening (Europe/Paris). A retrospective follows that review, using
the preserved failures, findings, fixes and test receipts. This is a pending action,
not a completed review or an automatic scheduled run.

The review covers the cumulative hardening changes since c03f478, including the
remaining journal/lifecycle integration risks and the distinctions between tested
components and product activation. The service-filtered R1 review is not credited
as passed. This decision permits local integration; it does not enable the journal,
strict sandbox admission, install a release or authorize a push. Required pre-merge
unit and affected-surface checks still apply. Keep the final merged commit and its
receipts in the handover so the deferred review has an exact target.

## Release objective and boundaries

Ship a qualified Linux harness whose system boundary covers all agent-controlled tools and whose accepted work survives failures without silently losing or duplicating actions. Then add safe workspace restoration and demonstrate task-level benefits. Keep the existing provider/profile UX, permission engine, EN/FR surfaces and standalone delivery.

Linux amd64 is the first supported target. macOS, native Windows, remote hosting and an extension marketplace are later work. Missing kernel facilities or sandbox dependencies must produce an actionable refusal in strict mode. “Bypass permissions” must never mean “bypass system isolation.” No default root daemon is proposed.

All timings and effort ranges below are **planning targets**, not measured results. Freeze hardware, supported filesystems and kernel prerequisites during H0 before adopting performance gates. Fault tests must use synthetic data inside the existing outer test confinement; they must never target real home files or other sessions.

## Proposed architecture

```mermaid
flowchart TD
  UI[Terminal / native / browser UI] --> Control[Trusted local session supervisor]
  Control --> Journal[Durable commands, ownership and recovery journal]
  Control --> Policy[Permission intent and capability policy]
  Control --> Runner[Linux namespace launcher and lifecycle owner]
  Runner --> Agent[Confined pi session and extensions]
  Agent --> Tools[File tools, shell, subagents, local MCP, hooks and browser]
  Agent --> Model[Restricted provider broker]
  Model --> Provider[Approved provider API]
  Tools --> Net[Policy-controlled network gateway]
  Tools --> Workspace[Private workspace view and captured effects]
  Workspace --> Apply[Trusted conflict-aware apply / restore]
```

This is a target boundary, not the current topology. Only packaged, explicitly trusted control-plane code runs outside it. Project extensions, hooks, MCP servers, browser workers and other agent-controlled programs run inside. Remote MCP endpoints have explicit network/data grants; their server-side execution cannot be confined by Sepia's local OS.

### System isolation contract

- One launcher contract for CLI, GUI and child agents. Use pinned `bubblewrap`/namespace primitives or a reviewed runtime adapter after H0; do not build a new general-purpose sandbox engine. Compare the existing test confinement and Anthropic's open-source runtime as candidates, without inheriting shell-only coverage or permissive fallback. Record dependency versions, licenses and maintenance ownership.
- Separate mount, PID, network and IPC namespaces; private home and temporary directories; minimal read-only runtime/toolchain mounts; filtered environment and inherited descriptors; `no_new_privs` and an appropriate seccomp policy. Test actual capability availability, including user-namespace/AppArmor restrictions, on supported distributions.
- Default-deny host files and IPC. Do not mount the whole home, session database, credentials, SSH-agent socket, Docker socket, D-Bus or arbitrary host devices. `.git` metadata, Git hooks and project configuration that can launch host code require an explicit design, not just a writable workspace bind mount.
- A direct writable bind of arbitrary workspace files is insufficient for the strongest policy: hard links and path races can cross intended boundaries. H0 must choose and validate a private staged copy or safe overlay plus descriptor-based apply. Overlay availability, linked worktrees, large repositories and live editor changes are compatibility gates. Never claim hard-link protection based solely on path normalization.
- Network is denied unless granted through the gateway. Cover raw sockets, direct IP, IPv6, DNS, redirects, rebinding, Unix sockets and host loopback services. A domain allowance is not a guarantee against exfiltration to an allowed domain. Provider traffic is a separately authorized data channel.
- The provider broker owns secrets and injects authentication only into fixed provider operations. Workers receive scoped handles, not reusable credentials or an arbitrary authenticated HTTP proxy. Bound request size, concurrency, model/profile use and spend; preserve user-approved provider selection. Preserve cancellable login outside the untrusted worker.
- Process lifetime is owned outside the JavaScript agent loop. Use a PID namespace/init and verified run identity; add cgroup v2 resource accounting where supported. Do not claim process groups alone contain daemonized descendants. Strict cleanup guarantees must be backed by the chosen facilities; unsupported configurations cannot silently advertise them.
- Expose the effective policy and each explicit exception in EN/FR. A future host-access mode must be a separate deliberate user action with an audit record, never an automatic retry or a persisted consequence of a classifier decision. Do not ship exceptions before the strict path is qualified.

### Session durability contract

Use a trusted session supervisor reachable from CLI and GUI, not the web page or pi event loop, as the owner of session identity and command execution. A bounded local Go component can reuse carrier/native lifecycle code; it need not be a root or always-running system service.

Proposed authoritative execution store: embedded SQLite, WAL with explicit durable transaction settings on qualified local filesystems. H0 validates dependency/package cost, locking, busy deadlines, disk-full behavior and crash recovery. Unsupported/network filesystems must be rejected or explicitly declared outside the durability guarantee. No automatic alternate storage format on failure.

The journal is distinct from pi's conversation JSONL. pi remains the sole transcript writer; fix or adapt that writer through a pinned, reproducible upstream change rather than editing installed dependencies or adding a competing writer. Record transcript generation/entry IDs in the journal and reconcile the two stores after failure. There is no cross-file atomicity merely because both use synchronous writes.

Command identity is `(session_id, command_id)` plus a canonical payload hash and execution generation. Reusing an ID with a different payload is rejected. Suggested states:

```text
received -> accepted_durable -> dispatch_intent -> completed_durable
                                           \-> interrupted_unknown
received -> refused
accepted_durable -> cancelled_before_dispatch
```

- Acknowledge durable acceptance only after the commit is on the supported storage boundary. Disk-full or failed persistence prevents dispatch; a user must never see “saved” when only RAM holds the command.
- Persist dispatch intent before writing to pi. A crash between intent and response is uncertain, even if it might have happened before the write. Never automatically repeat a potentially effectful command in that state.
- Persist completed responses before returning them. A lost HTTP response then returns the same saved result on retry. Expired dedup records become explicit expiry/refusal tombstones or require a new generation; old IDs must not silently become new executions.
- Separate transport acknowledgement from work completion: today's `answered` means pi answered the RPC, and a prompt can be answered before the agent finishes. Track command, turn and tool-call IDs separately. The durable UI must distinguish “accepted,” “running,” “waiting for approval,” “finished” and “interrupted / outcome unknown”; an RPC success cannot certify completed filesystem or remote effects.
- Claim **at-most-once automatic dispatch**, not exactly-once external effects. A tool/API can partially succeed before interruption. Resume offers inspection, reconciliation, or an explicitly new attempt. Provider requests with unknown completion may already be billable.
- One writer lease plus a fencing generation spans CLI/GUI/subagents. Stale owners cannot append or issue commands after takeover. Existing GUI socket holds remain useful; a database lease alone does not stop an old live process, so takeover must also revoke its capabilities and prove termination or quarantine.
- Approval state, revocation, chosen profile, tool outputs and context-summary provenance survive restart with bounded retention. Revalidate grants against current policy; a fork/restart cannot silently widen rights. Keep raw conversation and a versioned task ledger for context recovery; do not treat a model summary as authoritative permission state.
- Treat worker-supplied transcript/metadata as untrusted input. The supervisor owns authority, grants and execution generations outside the worker's writable mounts. A worker that corrupts its own transcript cannot mint a grant or modify another session's records. Authenticate local control clients and constrain the native bridge independently of namespace isolation.
- Persist drafts separately and privately with bounded size, retention and deletion controls. Do not place OAuth secrets in the draft/journal mechanism. `0700/0600` permissions and redaction are baseline; they are not encryption against the same user or root.

## Ordered implementation backlog

Each lot ends with code, named regression tests, an evidence receipt, user documentation where behavior changes, and a review. Estimates are engineering days for implementation plus focused validation, before uncertainty reserve; they are not elapsed dates or promises.

| Lot | Priority / dependency | Concrete deliverable and source surface | Exit gate | Estimate |
| --- | --- | --- | --- | --- |
| H0 — contracts and feasibility | P0, first | ADR for trust boundary, process ownership, storage and supported Linux matrix. Inventory every spawn/tool path, including pi/codemode/MCP/hooks. Prototype namespace launch, credential broker compatibility, private workspace and SQLite packaging in disposable fixtures. | All paths assigned to trusted control or confined worker; strict preflight demonstrably refuses missing facilities; auth and workspace strategy chosen from evidence. | 3–5 d |
| R0 — transcript crash safety | P0, H0 persistence contract | Pinned pi writer change: temporary file + flush + atomic replacement + directory sync for rewrite, explicit append durability boundary, corruption diagnostics and recovery copy. Integration in `scripts/payload.mjs` and dependency pins. No second writer of JSONL. | Crash at every rewrite step keeps old or complete new transcript; ENOSPC never reports success; truncated/corrupt tails are reported and salvage preserves original evidence. Test migration, first message, fork and compaction. | 4–7 d |
| S1 — strict session launcher | P0, H0 | Proposed `carrier/sandbox/`; integrate `carrier/run.go`, `gui/child.ts`, `extensions/subagents/runner.ts`. Private workspace, runtime mounts, policy/config validation, filtered env/FDs, PID ownership, default-deny network. | Same forbidden file/IPC/network corpus denied through CLI, GUI, child agents and every file/shell entry point. Hard-link, symlink and rename-race cases pass. A missing dependency refuses launch. | 6–10 d |
| R1 — durable dispatch and ownership | P0, H0 + R0 contract | Proposed `carrier/sessiond/` and `gui/session-client.ts`; journal, fencing, command protocol, persistent dedup/results and recovery UI. Adapt `gui/server.ts`, `gui/child.ts`, `gui/sessions.ts`, composer and thread state. | Crash before/after each persistence/dispatch/response boundary; retry after more than 64 sends and after restart; payload mismatch and stale owner rejected; no acknowledged command disappears. | 7–12 d |
| S2 — providers and all tool paths | P0, S1 | Restricted provider broker; integrate models/classifier, codemode, local MCP, Git hooks, browser and extension loading. Audited network gateway and grants. Preserve explicit credential imports and cancellation. | Local canary credentials unreadable from all workers; adversarial tool cannot use broker as authenticated arbitrary proxy; revocation blocks new use; network bypass corpus passes. Real auth/provider tests pass when account quota is available. | 7–12 d |
| R2 — lifecycle and recovery | P0, R1 + S1 | Independent supervisor deadlines, namespace/cgroup cleanup, run identity, explicit background lease, quota/retry state and restart reconciliation. Touch native `children/`, `supervisor/`, carrier instance control and subagent runner. | Wedged GUI/agent plus desktop SIGKILL leaves no owned worker beyond the deadline; daemonized grandchildren included; no other run is signalled; disk-full and 429/5xx/drop/cancel recover without replaying unknown effects. | 5–8 d |
| C1 — workspace restore and continuity | P1, S1 + R1 + R2 | Proposed checkpoint store/apply engine tied to command/turn IDs; capture edits from shell and subagents; three-way conflict-aware restore; task ledger with summary provenance; session draft recovery. | Edit/rename/delete/mode-change tests, concurrent human edits, fork/compact/restart and quota/retention tests; external effects visibly excluded. No divergent human content is silently overwritten. | 6–10 d |
| Q1 — qualification and release | P0 release gate, all preceding lots | Fault campaign, adversarial review, real-provider matrix, workload soak, comparative benchmark and updated EN/FR guides. Rebuild/package/install only the qualified tree. | All critical contracts pass; unresolved findings and provider blocks recorded; no “secure by default” or superiority claim from mocks alone. | 4–7 d plus observation time |

H0 then R0 and S1 are the first concrete work. R1 can develop against the H0 supervisor protocol while S1 proceeds; S2 and R2 integrate on that shared boundary. C1 must not force a second workspace design: establish capture/apply primitives in S1, add restoration UX in C1. Q1 prepares its scenarios during H0 and runs them as each lot lands.

Total for this scope: **42–71 engineering days**, plus roughly 25% contingency until H0 resolves integration risk. This is a staged release program, not a two-day wrapper. Coordination may shorten elapsed time but does not remove dependencies or review work. After H0, replace these ranges with estimates from working prototypes.

## Fault and attack matrix

Create proposed suites `test/sandbox-system/`, `test/session-recovery/`, and `test/checkpoints/`. Test observations at the boundary, not only helper return values. Fixtures use an outer supervisor so a wedged implementation cannot wedge the test harness.

| Family | Required cases | Oracle |
| --- | --- | --- |
| Files / isolation | Denied home/config canaries; `/proc` FD paths; symlink swaps; hard links; mount/path aliases; Git hooks; inherited FDs; malformed policy | Forbidden canary unread/unmodified; allowed work still succeeds; no secret value in logs |
| Network / IPC | Direct IPv4/IPv6, DNS/rebinding, redirects, proxy bypass, Unix sockets, D-Bus/Docker/SSH-agent, local services | Only approved endpoints reachable; policy denial is visible; no hidden retry outside sandbox |
| Lifecycle | SIGTERM/SIGKILL at desktop/server/pi/tool; blocked event loop; fork/setsid/double-fork; child retaining pipes; explicit background run | Owned processes are accounted for and terminated or intentionally retained under a visible lease; unrelated fixtures survive |
| Journal / transcript | Kill at every commit/write boundary; short write; ENOSPC/EIO; partial JSONL; checksum/sequence mismatch; schema upgrade/downgrade; fsync failure | No acknowledged command lost; old or complete new transcript; explicit corruption state; original evidence preserved |
| Duplicate / concurrency | Lost reply; retry old ID after 65+ sends; two tabs; simultaneous CLI/GUI resume; stale generation; fork during activity | Same command returns same result; mismatch refused; one authorized writer; no automatic redispatch of unknown effects |
| Model / long sessions | 429 quota versus transient throttling, 401, 5xx, stream reset, stalled response, cancellation during backoff/compaction, profile change, revoked grant | Bounded retry and cost; accurate pending/failed state; no silent provider switch; instructions and task ledger retained |
| Restoration | Shell-only/subagent changes; concurrent human edits; rename/delete/modes; linked files; huge/binary files; retention expiration | Captured effects restored safely or conflict shown; unsupported effects explicit; no silent partial “success” |

Seed special-character HOME/config paths into policy tests. Reproduce the unresolved U5 startup/profile flake with a deterministic scheduler/fault seam before calling it fixed. Keep load sensitivity separate from functional defects and report reruns.

## Proposed measurable acceptance criteria

- **Containment:** zero forbidden canary accesses in the declared corpus, across every registered execution path. A test pass is bounded evidence, not proof against all kernel exploits. CI checks the launch inventory so a newly added path cannot omit policy assignment.
- **Acknowledgement:** zero lost durable acknowledgements across all injected crash points. No automatic repeat of an effect with unknown outcome. Keep an exportable timeline showing command ID, policy revision, process ownership and recovery decision without secrets.
- **Cleanup:** target complete termination of a cancelled owned run within 5 seconds; parent-death cleanup within 5 seconds, even with a wedged agent. Specify exceptions for uninterruptible kernel I/O rather than claiming impossible kill guarantees. A survivor causes degraded/refused takeover, not a clean result.
- **Recovery:** on the pinned benchmark machine, target p95 local usable-session recovery under 10 seconds for a 10,000-event fixture, excluding model/network time. Test the supported large-session limit separately; do not extrapolate this target to every transcript size.
- **Durability model:** process crash and abrupt reboot/power-failure simulation have separate gates. Filesystem/hardware honoring flushes is a stated prerequisite; network filesystems and failing storage are not silently included.
- **Resource bounds:** configure per-run process, memory, output, disk and request budgets; test hitting each limit without harming the outer fixture. Measure sandbox startup and normal task overhead before freezing thresholds.
- **Soak:** at least a 24-hour deterministic, synthetic-provider session with reconnect/compaction/cancel/fault injection, followed by bounded live-account scenarios. Synthetic success cannot substitute for the live matrix.

## Demonstrating advantage over Claude Code

Prepare 30 representative tasks (bug fixes, refactors, tests, unfamiliar repositories, long-context continuation, parallel agents and recovery) with independently checkable outcomes. Run at least three repeats per configuration, randomized order on equivalent disposable workspaces. This is a pilot; expand samples where confidence intervals remain too wide.

Use two tracks: the same Claude model/version and comparable budgets where both harnesses support it, and each product's explicitly declared best-supported configuration. Record version, prompts, permissions, sandbox mode, model, tools, token/spend limits, machine and cache conditions. Separate harness effects from model choice. Do not compare Sepia's easiest mode with an artificially restricted competitor.

Measure task success after independent tests/review, human interventions, unsafe actions, recovery completeness, wall time, token use and actual cost. Include security and crash scenarios separately from ordinary coding tasks. Publish failures, skips, quota blocks, distributions and uncertainty. Never fold a blocked provider run into a pass.

Release claims should be narrow: “all registered execution paths confined under policy X,” “Y/Z crash cases recovered,” or “fewer interventions on corpus V.” A blanket “better than Claude Code” claim requires broader and repeated evidence than this pilot.

## Broader gaps after the safety/recovery release

| Priority | Deliverable | Definition of done |
| --- | --- | --- |
| P1 | Budget/usage dashboard and trustworthy long-task memory | Cost per session/agent/provider, user-set spend ceilings, memory provenance/edit/delete, source-linked task ledger; no hidden telemetry |
| P2 | One supported editor adapter plus language intelligence | Selection/context handoff, diagnostics, symbol references, reviewable diffs, reconnect to the same owned session; all helpers use the system boundary |
| P2 | Stable headless/automation interface | Versioned JSON/events, exit codes, cancellation, grants, CI examples and compatibility tests; reuse the supervisor instead of launching a second unchecked path |
| P2 | Curated extension lifecycle | Explicit trust/capabilities, pinned packages, update/rollback, isolated hooks/MCP, compatibility matrix for inherited pi behavior |
| P3 | Authenticated remote attachment and additional OS targets | Threat model, device/session auth and revocation, transport isolation, per-platform confinement/recovery qualification; no unauthenticated exposure of the local GUI |

## Delivery discipline

Land in the integration checkout first, following the repository's existing review, signing and perimeter-test rules. Keep the permission engine independent from sandbox enforcement; do not discard its tests when the kernel boundary arrives. Run the required full gate once per applicable wave, alongside focused failure and mutation checks. Review the boundary independently before enabling strict mode by default; a model review supplements, not replaces, runtime attack tests and expert security review.

Migration is additive and versioned, with backups/receipts before state changes. Old transcripts remain readable. A rollback must not let an old binary append to a new unsupported journal schema; detect the version and refuse or use a reviewed export path. Disabling a feature flag must not silently disable confinement. Existing sessions retain an explicit policy state until restarted under the new supervisor.

The current real-provider quota block is a recorded prerequisite for live qualification, not a reason to block static implementation or synthetic fault tests. Do not spend or switch accounts without authorization. Implementation was authorized on 2026-12-04. H0 and R0 are in progress; no new release has been installed and production sessions remain untouched. No push.


## Product activation progress — 2026-12-05

The transcript service now enforces persistent content/file budgets behind a
read-only worker mount. CLI/GUI host-to-guest bindings preserve session identity
through real resume and fork. Generated public model configuration and a pinned
SDK subprocess connect the immutable capsule to a local synthetic HTTP provider.
Native provider close establishes local settlement; owner death, suspension and
cancellation have explicit tests. These are qualified components, not completed
S1/S2/R1/R2 exit gates or enabled product startup.

Global content/entry reservations, private workspace generations and the shared
native controller are now implemented; see `product-provisioning.md`. Real CLI/GUI
capsule scenarios exercise this controller, including kernel ENOSPC and refused
workspace publication. These tests do not activate the public startup selector.

Continue in this order:

1. Package/authenticate the product runtime and controller; route actual public
   CLI/GUI startup through separate strict dispatch before historical side effects.
   Bind the GUI catalog to provisioned slots, including concurrent sessions, fork
   workspace identity and explicit dirty-state reconciliation. Keep admission
   closed until the complete path is qualified.
2. Add authorized workspace apply/conflict handling and the permission-rule
   projection compiler. Persisted snapshot budgets are logical content/entry
   limits, not host filesystem block reservations. Qualify persistent-disk ENOSPC
   and crash/power-loss points separately from the demonstrated tmpfs ENOSPC.
3. Bind provider work to native OS budgets and trusted credential resolution/
   refresh. Carry profile, reasoning, classifier and granted-child changes through
   scope regeneration/revocation. The current model wire protocol has only model,
   messages and maxTokens; its static host reasoning preset is not dynamic profile
   support. The SDK helper reads no personal credential store.
4. Qualify actual provider/auth behavior when account allowance returns, supported
   terminal/platform behavior, full release gate and the deferred GLM 5.4 review
   with a retrospective of the accumulated fixes. R1 remains inactive and its
   earlier filtered review is not rerouted or retried here.


### Prepared startup integration (2026-12-05)

The product controller is now used by `startGui({controller})` and the bounded
`startControllerCLI` entry, through a packaged native helper with private control
and owner-lifetime descriptors. The prepared catalog populates the GUI at startup
and maps CLI/GUI transcripts through the same persistent slots. This is host API
integration at commit `1396b06`; automatic stock-carrier activation was still
closed at that point. The subsequent public-bootstrap increment below supersedes
that startup limit. Capacity/busy/recovery UX, provider OS budgets, profile/auth/
grant lifecycle, interactive CLI and the full release gate remain open; the scoped
GLM review below does not constitute a cumulative hardening audit or an R1 result.


### Opt-in automatic public bootstrap (2026-12-05)

`task standalone:strict` embeds the runtime, static bootstrap and receipt. With
`SEPIA_SANDBOX=required`, that binary automatically enters the authenticated host
runtime and prepares the controller for bounded print/JSON CLI or `self gui`.
Private `sandbox.json` selects `cgroup: "auto"` or an existing delegation, finite projects and
one API credential from Sepia's own store. See [public-sandbox.md](public-sandbox.md)
for the deployment contract. The ordinary binary and desktop shortcut remain
outside this opt-in activation; no user installation or service was changed.

GLM 5.4 was actually served through Claude Code/Z.ai for a bootstrap review and bounded
library-closure rereads. Its confirmed loader fallback findings were fixed
and the two conditional CLI/symlink claims were checked against their producers.
That first scoped review is now followed by a cumulative six-surface audit of the
hardening since `c03f478` (excluding R1), plus a bounded correction/contract review.
See [the cumulative disposition and retrospective](hardening-cumulative-review.md).
The dedicated public `cgroup:auto` E2E now uses the real user manager: CLI,
resume, GUI, busy, recovery and capacity refusal pass, with seven fresh scopes,
finite kernel budgets and verified collection. This uses the explicitly authorized
exception for the pinned carrier before its own native bootstrap; the test runner
retains its outer confinement. Fixed private admission diagnostics now reach the
public CLI (79/80/81) and GUI (507/409/409), with EN/FR messages and unchanged data
on refusal. Recovery and capacity remain distinct from automatic reconciliation.

Next: explicit reconciliation and reservation management; provider OS budgets and
the profile/auth/grant lifecycle; then interactive CLI/desktop and the full release
matrix. Main, the installed application and default admission are not moved by
this increment.
Before making strict mode the default, reproduce and diagnose the preserved
high-load no-model/no-key transient on a wider reliability matrix. Six successful
bounded stress repetitions did not reproduce it and do not establish its cause.

### Explicit reconciliation and provider resource budgets (2026-12-06)

Strict public `self sessions` now exposes metadata inspection, revision-fenced
release into an evidence-preserving archive, committed-state restoration and
confirmed archive deletion. Slots and archives share peak byte/entry accounting;
restoring requires space for both copies. Execution/admission locks serialize
maintenance. Native resource receipts admit only exact empty/absent-leaf cleanup,
without signalling stored PIDs or replaying R1. Legacy uncertain markers refuse.
Maintenance works without provider credentials; the CLI adds CHANGED/82.

The strict broker now uses a fixed native provider owner, with per-request cgroup
memory/swap/task/CPU limits and a Go deadline. PID1 lifetime, recursive read-only
cgroup mounts, capability removal and an inherited namespace syscall fence
prevent descendants escaping those resource
and lifetime limits. The SDK remains trusted for filesystem/network access.

The rebuilt real public scenario covers recovery and resumed execution. The auto
scenario observes fifteen collected public scopes and four actual SDK cgroup
budgets. GLM source review accepted the fixes to three medium and two low findings;
its bounded closure substantiated no new medium/high/critical. Exact test/mutation
receipts are in the evidence log. This is completion of these specific increments,
not completion of every R2 or S1 acceptance criterion.

Next: profile/auth/grant lifecycle in strict sessions, interactive CLI/desktop,
apply/conflict UX and the full release/reliability matrix. Main, installation and
default admission remain unchanged. The known NoModel/NoAPI transient recurred in this increment’s GUI E2E; preserve
that evidence, establish its cause before default rollout, and retain R1’s scoped
review exclusion.
