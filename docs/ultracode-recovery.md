# Explicit delegate-context recovery

Ultracode retains bounded delegate observations in its existing branch-local run
journal. A managed delegation records its symbolic agent type, original brief and
canonical working directory. Retargeting a former directory alias does not retarget
the saved recipe. The parent records the last assistant text of an actually
settled turn, its outcome and a monotonically increasing turn number. This happens
before the foreground result is returned or the background notification is sent.
A stream fragment, stderr, an exception message or tool arguments are not a settled
checkpoint. Missing oversized records mark the retained text as incomplete.

The brief and result each fit 4,096 encoded JSON bytes. Truncation or escaping is
explicit; a truncated brief cannot be used for operator recovery. A truncated result
remains inspectable but does not prove complete effects. Agent types and absolute
working directories have separate bounds. This is the latest bounded observation,
not a transcript archive, a file snapshot or an exactly-once effect ledger.

## Inspect and share

`/ultracode context` lists saved delegate identifiers in CLI/GUI.
`/ultracode context <id>` shows the selected brief and checkpoint without starting
anything. `/ultracode status` retains its compact progress and budget display.

In an active managed workflow, `team_context` exposes the same data to the
coordinator, descendants and Codemode. With `offset`, it lists the append-only
registry in pages of four; with `agentId`, it retrieves one bounded context.
Pages are live observations, not a frozen multi-page snapshot. Replies fit 12 KiB;
ordinary team tool admission is charged once and its call identifier cannot be
reused. The tool is removed from ordinary sessions. The continuation prompt carries
only context identifiers and summary metadata; result bodies are read on demand.

## Recover explicitly

1. Stop the interrupted workflow and inspect current files and uncertain effects.
2. Read `/ultracode context <id>` for the failed, stopped or interrupted delegate.
3. Run `/ultracode recover <id>` and confirm the exact context and workflow budget.

The session must be interactive and idle, its original request must remain on the
current branch, the workflow must be resumable and a delegation slot must remain.
Recording or uncertain-shutdown failures block recovery. The confirmation and all
shutdown waits are followed by revalidation of the branch, incarnation, snapshot
and approved budget. The durable entry of the new attempt must remain on the
current branch through reservation, consent and startup. A changed context requires
a new decision.

Recovery starts a new foreground delegate through the normal agent launcher. Its
agent definition is discovered again under the current trust state; its model,
profile, permissions and grants are current. The original directory is checked by
the normal workspace restrictions. No old process, transcript session, mailbox
identity, lease, permission or task claim is reopened. The new registry record has
a new UUID and a historical `resumedFrom` reference. Repeated recovery keeps the
original brief rather than nesting generated recovery prompts.

Tool, delegation and elapsed-workflow budgets include earlier attempts. The new
reservation is charged even if startup or consent fails. No coordinator model turn
is required to start the approved delegate. Waiting and startup failure are tracked
so an unsuccessful start cannot leave a phantom running workflow. Ordinary stop,
branch transitions and current grant revocation still apply. The recovery launcher
owns positive completion of the attempt; a descendant exit or coordinator follow-up
cannot finish it before that verdict.

The new brief tells the delegate to inspect current effects and plan remaining work.
It includes bounded todo observations and explicitly labels the absence of a settled
turn; an interrupted stream is never presented as a completed result.
Completed labels and saved results are observations, not proof that all effects are
complete or safe to repeat. Interrupted shared tasks still require separate operator
`retry`/`accept` reconciliation and a new claim by the new actor. R1 and automatic
replay remain inactive. Restoring a saved session alone launches nothing.

The transcript's existing durability contract applies. `--no-session` is ephemeral.
There is no durable mailbox, automatic dispatcher, full result history, workspace
undo or provider-cost reservation in this lot; these remain in the parity backlog.
