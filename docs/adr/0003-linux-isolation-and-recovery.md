# ADR 0003: Linux isolation and recoverable execution

Date: 2026-12-04. Status: accepted design for incremental implementation; qualification gates below remain open. This ADR does not enable a production sandbox.

## Decision

Keep the permission engine as intent authorization. Add a separate system boundary around pi and all agent-controlled code. A trusted Go supervisor owns processes, launch records and deadlines. A dedicated trusted Node 24 process owns the provider transport and durable execution store; it is independently supervised so a blocked event loop cannot prevent termination. Use Node's bundled SQLite instead of adding a second SQLite implementation to the dependency-free Go carrier. Qualify WAL/FULL on local filesystems before R1 claims durable acceptance.

Use bubblewrap for Linux namespace construction. Start with a copied private workspace, not a writable bind of arbitrary host files. A separate apply operation compares the original base, host current and private result; conflicting host changes require resolution. Completion distinguishes generated changes from applied changes. C1 adds restore UX to these same capture/apply primitives. Toolchains and immutable runtime are explicitly mounted read-only. Environment, descriptors, network and host IPC are denied unless assigned by policy. Strict launch never falls back to ordinary exec.

A worker receives a private home and a **per-owner transcript directory**, not the common history store. pi remains the sole logical writer. The supervisor maps a stable session ID, generation and logical project identity to host/guest paths and serves bounded history projections. A fork transitions ownership explicitly and journals its mapping; its transcript is published into a private destination before a new owner starts. Never authorize a host path from a transcript header. R0 hardens the writer independent of the later mapping layer.

Move the minimum provider transport slice from S2 into S1. It must stream a synthetic model response, classify an action, launch an approved child and cancel a request before S1 is considered functional. The supervisor creates distinct worker launch records and broker channels; an environment field, child-reported PID or project path is not a credential. Parent/child workers have separate PID and IPC boundaries while sharing only the selected workspace view. Cross-profile grants remain supervisor-owned and revocable. Provider parity and real-account qualification continue in S2.

Do not pass provider credentials into workers. A local broker accepts only bounded model operations bound to that worker's approved profiles. Model requests are an explicitly permitted data channel, not a generic authenticated HTTP relay. Remote MCP execution is outside the local kernel boundary and must be represented as such. Host GUI/browser opening, native clipboard, signing and OAuth are trusted user operations with narrow controls; untrusted hooks/extensions cannot call arbitrary host helpers.

## R0 writer contract

Cover every write in pi 1.5.2: migration/rewrite, first creation, append, ordinary branching and static fork. New files publish without clobbering; rewrites publish by atomic replacement. Sync contents and the parent directory before claiming the applicable durability boundary. A partial write or failed sync poisons the current writer generation: it cannot continue appending as if the outcome were known. Recovery must reopen and diagnose the preserved transcript.

Reading must not append a missing newline or silently discard corrupt records. A valid final record without newline may be read; appending must delimit it safely. Corruption is explicit and the original remains untouched. Salvage exports into a different private file, never edits the sole evidence in place. A process-crash test is distinct from a power-loss test.

The immutable pinned pi artifacts contain both an unbundled session manager and a shared bundled implementation consumed by CLI and RPC. Patch both reproducibly and refuse mismatched input hashes. Do not edit the machine's installed dependency tree. Verify the supported Sepia launcher and standalone payload consume the patch; strict mode refuses an unqualified system pi, even with the same version string. Authority and transcript content remain separate: a worker cannot mint grants by editing its JSONL.

## Execution surface inventory

| Producer / current path | Target boundary |
| --- | --- |
| `carrier/run.go` CLI exec and system-pi selection | Supervisor launch; strict mode only qualified runtime |
| `carrier/gui.go` GUI server | Trusted control, no project extension execution |
| `gui/child.ts` thread process | Confined worker and private transcript owner |
| `extensions/subagents/runner.ts`, `subagents/index.ts`, `subagents/grants.ts` | Supervisor-created child, scoped broker authority; no trusted env claims |
| pi `core/tools/{bash,read,write,edit,grep,find,ls}.ts` | Worker boundary, including command descendants and file syscalls |
| pi `core/extensions/`, codemode worker, resource/package loading | Untrusted extension execution inside worker; only packaged control modules outside |
| pi MCP client/server transport, local MCP and Playwright | Worker boundary; explicit remote endpoints; browser isolated from host profile |
| pi `core/bash-executor.ts`, Git hooks, shell expansion/package scripts | Worker boundary even when command originates outside the Bash tool |
| `permissions/classifier.ts`, provider streaming, subagent credential preparation | Scoped broker transport, no raw keys in worker |
| `desktop/internal/children`, `supervisor/`, `carrier/launch.go` | Trusted lifecycle and explicit user UI actions |
| `carrier/instance/reopen.go`, native clipboard and OAuth | Narrow user control surfaces; not available as arbitrary host execution to workers |
| GUI credential/config import and SQLite import worker | Trusted explicit import with existing bounded readers; not exposed to model tools |

This inventory is the initial source map, not a complete mechanically enforced registry yet. [The expanded inventory](../hardening-execution-inventory.md) names inherited pi execution sites and the policy projection required before a captured workspace is exposed. S1 must add a regression gate for each registered path before claiming whole-session coverage.

## Observed prototype evidence

The H0 prototype ran under the existing `confined.sh`, with an additional outer read-only filesystem, hidden home, private temporary directory and PID namespace. Node was v24.21.0. Nine assertions passed: minimal namespace mounts; copied hard-link independence; environment cleaning; no IPv4 route; missing-launcher failure; one explicitly mounted Unix-socket synthetic model transport; SIGKILL injection; SQLite committed/uncommitted recovery; bounded writer contention. The first fixture mount attempt failed before executing probes and was corrected without weakening confinement.

These are component feasibility results. They do **not** prove credential authority, CLI/GUI/child integration, seccomp, cgroups, complete network isolation, power-loss durability or distribution compatibility. The private-workspace example only proves copying one hard-linked file gives a separate inode; descriptor-safe traversal and publication remain implementation gates.

## Open H0 exit gates

1. Synthetic broker interaction through actual CLI, GUI, classifier and granted child, plus cancellation, while isolated.
2. Complete inherited execution inventory and supported distribution/capability matrix, including seccomp and process-lifetime tests.
3. Demonstrate private transcript path mapping through resume/fork and private-workspace publication conflicts. The internal [transcript lease](../session-transcript-binding.md) now has real-pi namespace resume evidence; fork identity, production owner integration and publication conflicts remain open.
4. Validate the reproducible pi patch on every supported entry point. R0 work can proceed against the selected contract; strict production launch remains disabled until its integration gates pass.

The source review's three high planning issues are addressed by these decisions and explicit gates, not represented as runtime fixes. R1 durable command identity, R2 recovery, C1 restoration and Q1 qualification remain required before the new release can claim the complete target.

## Internal lifecycle implementation, 2026-12-04

Use a trusted namespace PID 1 with a dedicated owner-liveness pipe and deadline.
Acquire its pidfd atomically, and retain transcript ownership until verified direct
init reap and synchronized marker removal. Go's Pdeathsig parent-PID check cannot
be used across this new PID namespace. Preallocate pipe and directory-sync handles
before reserving active state; known-no-child rollback retains a retryable handle
on uncertain cleanup. Controller death leaves a marker for explicit reconciliation.
The [lifecycle contract](../session-lifecycle.md) records the exact boundary.

Real CLI print and GUI RPC now exercise the native owner and synthetic model broker
in the test adapter. Classifier, granted child, interactive terminal, packaged
launcher and worker policy gates remain open. This decision does not activate R1
or equate broker revocation with provider settlement or kernel cleanup.
